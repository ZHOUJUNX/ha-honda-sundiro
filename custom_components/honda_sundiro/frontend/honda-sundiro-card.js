/**
 * Honda Sundiro (新大洲本田) Custom Lovelace Card
 * Read-only dashboard card modeled after the official Sundiro Honda App UI.
 */

const CARD_TAG = "honda-sundiro-card";
const DEFAULT_ZOOM = 16;
const MIN_ZOOM = 14;
const MAX_ZOOM = 18;

const ESC_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function esc(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
}

function numOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function formatNum(value, decimals = 1, fallback = "--") {
  const num = numOrNull(value);
  if (num === null) return fallback;
  return Number.isInteger(num) && decimals === 0
    ? String(num)
    : Number(num.toFixed(decimals)).toString();
}

function formatShortTime(raw) {
  if (!raw) return "";
  const str = String(raw).trim();
  const match = str.match(/(\d{2}-\d{2}\s+\d{2}:\d{2})/);
  return match ? match[1] : str;
}

function computeMercatorGrid(lat, lon, zoom) {
  const n = 2 ** zoom;
  const xFloat = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yFloat =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const centerTileX = Math.floor(xFloat);
  const centerTileY = Math.floor(yFloat);
  const fracX = (xFloat - centerTileX) * 256;
  const fracY = (yFloat - centerTileY) * 256;

  // 5x3 grid of 256px tiles -> center tile is at (2, 1)
  const targetX = 512 + fracX;
  const targetY = 256 + fracY;

  const metersPerPixel = (156543.03392 * Math.cos(latRad)) / n;
  const candidates = [
    [50, "50m"],
    [100, "100m"],
    [200, "200m"],
    [500, "500m"],
    [1000, "1km"],
    [2000, "2km"],
  ];
  let scaleLabel = "200m";
  let scalePx = 56;
  for (const [meters, label] of candidates) {
    const px = meters / metersPerPixel;
    if (px >= 36 && px <= 92) {
      scaleLabel = label;
      scalePx = Math.round(px);
      break;
    }
  }

  return {
    n,
    centerTileX,
    centerTileY,
    targetX,
    targetY,
    scaleLabel,
    scalePx,
  };
}

class HondaSundiroCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = {};
    this._hass = null;
    this._zoom = DEFAULT_ZOOM;
    this._historyExpanded = false;
    this._historyPage = 1;
    this._historyPagesCache = {};
    this._historyTotalRows = null;
    this._historyTotalPages = null;
    this._historyLoading = false;
    this._historyError = "";
    this._lastSig = null;
  }

  static getStubConfig() {
    return {
      map_provider: "amap",
      map_zoom: DEFAULT_ZOOM,
      show_tires: true,
      show_map: true,
      show_stats: true,
      show_history: true,
      history_expanded: false,
      history_limit: 5,
    };
  }

  setConfig(config) {
    this._config = {
      map_provider: "amap",
      map_zoom: DEFAULT_ZOOM,
      show_tires: true,
      show_map: true,
      show_stats: true,
      show_history: true,
      history_expanded: false,
      history_limit: 5,
      ...(config || {}),
    };
    this._historyExpanded = Boolean(this._config.history_expanded);
    this._historyPage = 1;
    const cfgZoom = numOrNull(this._config.map_zoom);
    this._zoom =
      cfgZoom !== null
        ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(cfgZoom)))
        : DEFAULT_ZOOM;
    this._lastSig = null;
    if (this._hass) {
      this._render();
    }
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  getCardSize() {
    return 8;
  }

  _isDarkMode() {
    if (typeof this._hass?.themes?.darkMode === "boolean") {
      return this._hass.themes.darkMode;
    }
    return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
  }

  _findTrackerEntity() {
    if (!this._hass || !this._hass.states) return null;
    if (this._config.entity) {
      return this._hass.states[this._config.entity] || null;
    }
    const ids = Object.keys(this._hass.states);
    for (const id of ids) {
      if (!id.startsWith("device_tracker.")) continue;
      const stateObj = this._hass.states[id];
      if (stateObj?.attributes?.integration === "honda_sundiro") {
        return stateObj;
      }
    }
    return null;
  }

  _resolveImageSrc(trackerObj) {
    if (this._config.image_entity && this._hass?.states) {
      const imgObj = this._hass.states[this._config.image_entity];
      if (imgObj?.attributes?.entity_picture) {
        return imgObj.attributes.entity_picture;
      }
    }
    if (this._hass?.states && trackerObj) {
      const baseSlug = trackerObj.entity_id
        .replace(/^device_tracker\./, "")
        .replace(/_(che_liang_wei_zhi|vehicle_location|location)$/, "");
      const candidate = Object.keys(this._hass.states).find(
        (id) => id.startsWith(`image.${baseSlug}`) && this._hass.states[id]?.attributes?.entity_picture
      );
      if (candidate) {
        return this._hass.states[candidate].attributes.entity_picture;
      }
    }
    return trackerObj?.attributes?.vehicle_img || "";
  }

  _openMoreInfo(entityId) {
    if (!entityId) return;
    this.dispatchEvent(
      new CustomEvent("hass-more-info", {
        bubbles: true,
        composed: true,
        detail: { entityId },
      })
    );
  }

  async _fetchHistoryPage(tracker, pageNum) {
    const vehicleCode = tracker?.attributes?.vehicle_code;
    const pageSize = Math.min(
      20,
      Math.max(1, Math.round(numOrNull(this._config.history_limit) ?? 5))
    );
    if (!vehicleCode || !this._hass?.callWS) return;

    const cacheKey = `${vehicleCode}:${pageNum}:${pageSize}`;
    if (this._historyPagesCache[cacheKey]) {
      this._historyPage = pageNum;
      this._historyError = "";
      this._render();
      return;
    }

    this._historyLoading = true;
    this._historyError = "";
    this._historyPage = pageNum;
    this._render();

    try {
      const res = await this._hass.callWS({
        type: "honda_sundiro/get_travel_history",
        vehicle_code: vehicleCode,
        page_num: pageNum,
        page_size: pageSize,
        days: 90,
      });
      this._historyPagesCache[cacheKey] = Array.isArray(res?.rows) ? res.rows : [];
      if (numOrNull(res?.total_rows) !== null) {
        this._historyTotalRows = Number(res.total_rows);
      }
      if (numOrNull(res?.total_pages) !== null) {
        this._historyTotalPages = Number(res.total_pages);
      }
    } catch (err) {
      this._historyError = err?.message || "加载历史骑行失败，请稍后重试";
    } finally {
      this._historyLoading = false;
      this._render();
    }
  }

  _render() {
    if (!this.shadowRoot) return;
    const isDark = this._isDarkMode();
    const tracker = this._findTrackerEntity();

    if (!tracker) {
      const emptySig = `empty:${this._config.entity || ""}:${isDark}`;
      if (this._lastSig === emptySig) return;
      this._lastSig = emptySig;
      this.shadowRoot.innerHTML = `
        <style>
          ha-card {
            padding: 20px;
            border-radius: var(--ha-card-border-radius, 16px);
            background: var(--ha-card-background, var(--card-background-color, #ffffff));
            color: var(--primary-text-color);
            font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif;
          }
          .empty-title { font-weight: 700; font-size: 15px; margin-bottom: 6px; }
          .empty-desc { font-size: 13px; color: var(--secondary-text-color); line-height: 1.5; }
        </style>
        <ha-card>
          <div class="empty-title">SUNDIRO HONDA</div>
          <div class="empty-desc">
            ${
              this._config.entity
                ? `未找到实体：<code>${esc(this._config.entity)}</code>`
                : "未自动发现新大洲本田车辆追踪实体（device_tracker），请先完成集成配置或在卡片中指定 entity。"
            }
          </div>
        </ha-card>
      `;
      return;
    }

    const attrs = tracker.attributes || {};
    const imageSrc = this._resolveImageSrc(tracker);
    const sig = JSON.stringify([
      isDark,
      tracker.entity_id,
      tracker.state,
      tracker.last_updated,
      this._zoom,
      this._historyExpanded,
      this._historyPage,
      this._historyLoading,
      this._historyError,
      Object.keys(this._historyPagesCache).length,
      this._config.title,
      this._config.map_provider,
      this._config.show_tires,
      this._config.show_map,
      this._config.show_stats,
      this._config.show_history,
      this._config.history_limit,
      imageSrc,
    ]);
    if (this._lastSig === sig) return;
    this._lastSig = sig;

    const title =
      this._config.title ||
      attrs.model_name ||
      attrs.friendly_name ||
      "SUNDIRO HONDA";

    const fuelCap = numOrNull(attrs.fuel_cap);
    const fuelTotal = Math.max(1, Math.round(numOrNull(attrs.fuel_total_cap) ?? 6));
    const filledBars =
      fuelCap === null ? 0 : Math.min(fuelTotal, Math.max(0, Math.round(fuelCap)));

    const batteryNum = numOrNull(attrs.battery_voltage);
    const batteryV = batteryNum !== null ? batteryNum.toFixed(1) : "--";
    const gsmSignal = Math.min(5, Math.max(0, Math.round(numOrNull(attrs.gsm_signal) ?? 0)));
    const accOn = Boolean(attrs.acc);
    const starting = Boolean(attrs.starting);

    const frontBar = formatNum(attrs.front_tire_pressure, 2, "--");
    const rearBar = formatNum(attrs.rear_tire_pressure, 2, "--");
    const frontNum = numOrNull(attrs.front_tire_pressure);
    const rearNum = numOrNull(attrs.rear_tire_pressure);
    const frontWarn = frontNum !== null && (frontNum < 1.5 || frontNum > 2.8);
    const rearWarn = rearNum !== null && (rearNum < 1.5 || rearNum > 2.8);

    const useOsm = this._config.map_provider === "osm";
    const lat = useOsm
      ? numOrNull(attrs.latitude)
      : numOrNull(attrs.latitude_gcj) ?? numOrNull(attrs.latitude);
    const lon = useOsm
      ? numOrNull(attrs.longitude)
      : numOrNull(attrs.longitude_gcj) ?? numOrNull(attrs.longitude);
    const address = attrs.address || "暂无位置信息";

    const rideKm = formatNum(attrs.cycling_mileage, 1, "--");
    const rideMin = formatNum(attrs.duration_ride_min, 0, "--");
    const avgSpeed = formatNum(attrs.average_speed, 0, "--");
    const maxSpeed = formatNum(attrs.max_speed, 0, "");
    const rideTime = formatShortTime(attrs.last_ride_end_time);

    const historyLimit = Math.min(
      20,
      Math.max(1, Math.round(numOrNull(this._config.history_limit) ?? 5))
    );
    const vehicleCode = attrs.vehicle_code || "";
    const cacheKey = `${vehicleCode}:${this._historyPage}:${historyLimit}`;
    const cachedPage = this._historyPagesCache[cacheKey];
    const allTrips = Array.isArray(attrs.travel_history) ? attrs.travel_history : [];
    const visibleTrips = Array.isArray(cachedPage)
      ? cachedPage
      : this._historyPage === 1
        ? allTrips.slice(0, historyLimit)
        : [];
    const totalTrips =
      this._historyTotalRows ?? numOrNull(attrs.travel_total_rows) ?? allTrips.length;
    const totalPages =
      this._historyTotalPages ??
      (totalTrips > 0 ? Math.ceil(totalTrips / historyLimit) : 1);
    const canToggleHistory =
      this._config.show_history !== false && (totalTrips > 0 || visibleTrips.length > 0);

    let historyHtml = "";
    if (canToggleHistory && this._historyExpanded) {
      const itemsHtml = visibleTrips
        .map((trip) => {
          const km = numOrNull(trip.mileage);
          const distText =
            km === null
              ? "--"
              : km < 1
                ? `${Math.round(km * 1000)} m`
                : `${Number(km.toFixed(1))} km`;
          const maxSpdText =
            numOrNull(trip.max_speed) !== null
              ? `${Number(Number(trip.max_speed).toFixed(2))} km/h`
              : "--";
          const durText =
            numOrNull(trip.duration_min) !== null
              ? `${Math.round(Number(trip.duration_min))} min`
              : "--";
          const accelText = `${Math.round(numOrNull(trip.accelerate_times) ?? 0)}次`;
          return `
            <div class="trip-item">
              <div class="trip-route">
                <div class="trip-point">
                  <div class="trip-addr">${esc(trip.start_address || "未知起点")}</div>
                  <div class="trip-time">${esc(trip.start_time || "")}</div>
                </div>
                <div class="trip-arrow">-----</div>
                <div class="trip-point">
                  <div class="trip-addr">${esc(trip.end_address || "未知终点")}</div>
                  <div class="trip-time">${esc(trip.end_time || "")}</div>
                </div>
              </div>
              <div class="trip-metrics">
                <span>骑行里程：<b>${distText}</b></span>
                <span>最高速度：<b>${maxSpdText}</b></span>
                <span>骑行时长：<b>${durText}</b></span>
                <span>急加速：<b>${accelText}</b></span>
              </div>
            </div>
          `;
        })
        .join("");

      const bodyHtml = this._historyLoading
        ? `<div class="history-status">正在加载第 ${this._historyPage} 页...</div>`
        : this._historyError
          ? `<div class="history-status error">${esc(this._historyError)}</div>`
          : itemsHtml || `<div class="history-status">本页暂无记录</div>`;

      const pagerHtml =
        totalPages > 1
          ? `<div class="history-pager">
              <button class="pager-btn" data-action="history-prev" ${
                this._historyPage <= 1 || this._historyLoading ? "disabled" : ""
              }>‹ 上一页</button>
              <span class="pager-info">第 ${this._historyPage} / ${totalPages} 页</span>
              <button class="pager-btn" data-action="history-next" ${
                this._historyPage >= totalPages || this._historyLoading ? "disabled" : ""
              }>下一页 ›</button>
            </div>`
          : "";

      historyHtml = `
        <div class="history-list">
          <div class="history-head">最近历史骑行（近 90 天共 ${totalTrips} 条）</div>
          ${bodyHtml}
          ${pagerHtml}
        </div>
      `;
    }

    let fuelBarsHtml = "";
    for (let i = 0; i < fuelTotal; i++) {
      fuelBarsHtml += `<span class="fuel-seg ${i < filledBars ? "filled" : ""}"></span>`;
    }

    let signalBarsHtml = "";
    for (let i = 1; i <= 5; i++) {
      const h = 4 + i * 2.2;
      signalBarsHtml += `<span class="sig-bar ${i <= gsmSignal ? "active" : ""}" style="height:${h}px"></span>`;
    }

    let mapHtml = "";
    if (this._config.show_map !== false) {
      if (lat !== null && lon !== null) {
        const grid = computeMercatorGrid(lat, lon, this._zoom);
        let tilesHtml = "";
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const ty = grid.centerTileY + dy;
            if (ty < 0 || ty >= grid.n) continue;
            const tx = (((grid.centerTileX + dx) % grid.n) + grid.n) % grid.n;
            const url = useOsm
              ? `https://tile.openstreetmap.org/${this._zoom}/${tx}/${ty}.png`
              : `https://webrd0${((tx + ty) & 3) + 1}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x=${tx}&y=${ty}&z=${this._zoom}`;
            tilesHtml += `<img class="map-tile" src="${url}" alt="" loading="lazy" draggable="false" />`;
          }
        }
        const navUrl = useOsm
          ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${this._zoom}/${lat}/${lon}`
          : `https://uri.amap.com/marker?position=${lon},${lat}&name=${encodeURIComponent(title)}`;

        mapHtml = `
          <div class="map-card">
            <div class="map-tiles" style="left:calc(50% - ${grid.targetX}px);top:calc(50% - ${grid.targetY}px);">
              ${tilesHtml}
            </div>
            <div class="map-top-left">
              <svg viewBox="0 0 24 24" class="pin-outline"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" fill="currentColor"/></svg>
              <span>当前位置</span>
            </div>
            <div class="map-controls">
              <button class="map-btn" data-action="zoom-in" title="放大">+</button>
              <button class="map-btn" data-action="zoom-out" title="缩小">−</button>
              <a class="map-btn" href="${navUrl}" target="_blank" rel="noopener noreferrer" title="在地图中打开">↗</a>
            </div>
            <div class="map-marker" title="${esc(address)}">
              <svg viewBox="0 0 36 46" class="marker-svg">
                <path d="M18 1C8.6 1 1 8.6 1 18c0 12.2 15.3 25.8 16.2 26.6a1.2 1.2 0 0 0 1.6 0C19.7 43.8 35 30.2 35 18 35 8.6 27.4 1 18 1z" fill="#e53935" stroke="#ffffff" stroke-width="2"/>
                <circle cx="10.5" cy="21" r="3" fill="none" stroke="#fff" stroke-width="1.8"/>
                <circle cx="25.5" cy="21" r="3" fill="none" stroke="#fff" stroke-width="1.8"/>
                <path d="M10.5 21l4-5h5l3.5 5M18 16l-1.5-3.5H14M20.5 13h3" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </div>
            <div class="map-bottom-bar">
              <span class="scale-badge" style="width:${grid.scalePx}px">${grid.scaleLabel}</span>
              <span class="addr-pill" title="${esc(address)}">${esc(address)}</span>
            </div>
          </div>
        `;
      } else {
        mapHtml = `
          <div class="map-card map-empty">
            <span>当前位置：${esc(address)}（暂无 GPS 坐标）</span>
          </div>
        `;
      }
    }

    const statusLabel = starting ? "运行中" : accOn ? "ACC 通电" : "驻车休眠";
    const statusClass = starting ? "running" : accOn ? "acc" : "parked";

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          --hs-bg: var(--ha-card-background, var(--card-background-color, ${isDark ? "#1c1c1e" : "#ffffff"}));
          --hs-text: var(--primary-text-color, ${isDark ? "#f1f5f9" : "#182235"});
          --hs-text-strong: var(--primary-text-color, ${isDark ? "#f8fafc" : "#141e30"});
          --hs-muted: var(--secondary-text-color, ${isDark ? "#94a3b8" : "#64748b"});
          --hs-border: var(--divider-color, ${isDark ? "rgba(255, 255, 255, 0.10)" : "rgba(15, 23, 42, 0.08)"});
          --hs-panel: ${isDark ? "rgba(255, 255, 255, 0.05)" : "rgba(15, 23, 42, 0.04)"};
          --hs-pill: ${isDark ? "rgba(255, 255, 255, 0.07)" : "rgba(255, 255, 255, 0.85)"};
          --hs-trip-bg: ${isDark ? "rgba(255, 255, 255, 0.05)" : "rgba(255, 255, 255, 0.85)"};
          --hs-btn-bg: ${isDark ? "rgba(30, 41, 59, 0.90)" : "rgba(255, 255, 255, 0.92)"};
          --hs-btn-text: ${isDark ? "#f1f5f9" : "#1e293b"};
          --hs-sig-active: ${isDark ? "#f1f5f9" : "#1e293b"};
          --hs-sig-idle: ${isDark ? "rgba(148, 163, 184, 0.28)" : "rgba(100, 116, 139, 0.28)"};
          --hs-fuel-empty: ${isDark ? "rgba(148, 163, 184, 0.28)" : "rgba(148, 163, 184, 0.35)"};
          --hs-map-filter: ${isDark ? "brightness(0.84) contrast(1.06)" : "none"};
        }
        ha-card {
          position: relative;
          overflow: hidden;
          border-radius: var(--ha-card-border-radius, 16px);
          padding: 18px 16px 16px;
          background: var(--hs-bg);
          color: var(--hs-text);
          font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif;
          box-shadow: var(--ha-card-box-shadow, none);
          border: 1px solid var(--hs-border);
        }
        .header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
        }
        .brand {
          display: flex;
          flex-direction: column;
          cursor: pointer;
        }
        .brand-sub {
          font-size: 9px;
          font-weight: 800;
          letter-spacing: 2.2px;
          color: var(--hs-text);
          line-height: 1;
          margin-bottom: 2px;
        }
        .brand-main {
          font-size: 18px;
          font-weight: 900;
          letter-spacing: 1.5px;
          color: var(--hs-text-strong);
          line-height: 1;
          font-family: Georgia, "Times New Roman", serif;
        }
        .vehicle-model {
          margin-top: 5px;
          font-size: 12px;
          font-weight: 600;
          color: var(--hs-muted);
        }
        .header-right {
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .signal-bars {
          display: flex;
          align-items: flex-end;
          gap: 2px;
          height: 16px;
          padding: 2px 0;
        }
        .sig-bar {
          width: 3px;
          border-radius: 1.5px;
          background: var(--hs-sig-idle);
        }
        .sig-bar.active {
          background: var(--hs-sig-active);
        }
        .status-chip {
          font-size: 11px;
          font-weight: 600;
          padding: 3px 9px;
          border-radius: 999px;
          background: var(--hs-pill);
          color: var(--hs-muted);
          backdrop-filter: blur(8px);
        }
        .status-chip.acc {
          background: ${isDark ? "rgba(59, 130, 246, 0.24)" : "rgba(33, 100, 216, 0.16)"};
          color: ${isDark ? "#93c5fd" : "#1d4ed8"};
        }
        .status-chip.running {
          background: ${isDark ? "rgba(34, 197, 94, 0.24)" : "rgba(22, 163, 74, 0.18)"};
          color: ${isDark ? "#86efac" : "#15803d"};
        }

        .hero-metrics {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-top: 14px;
        }
        .fuel-box {
          display: flex;
          flex-direction: column;
          gap: 5px;
        }
        .fuel-bars {
          display: flex;
          gap: 4px;
          align-items: center;
        }
        .fuel-seg {
          width: 11px;
          height: 6px;
          border-radius: 2px;
          transform: skewX(-16deg);
          background: var(--hs-fuel-empty);
        }
        .fuel-seg.filled {
          background: ${isDark ? "#3b82f6" : "#2164d8"};
        }
        .metric-caption {
          font-size: 12px;
          color: var(--hs-muted);
          font-weight: 500;
        }
        .battery-box {
          text-align: right;
        }
        .battery-val {
          font-size: 20px;
          font-weight: 700;
          color: var(--hs-text-strong);
          line-height: 1.1;
        }
        .battery-val small {
          font-size: 12px;
          font-weight: 600;
          margin-left: 2px;
        }

        .hero-image-wrap {
          display: flex;
          justify-content: center;
          align-items: center;
          margin: 2px 0 -22px;
          position: relative;
          z-index: 2;
          cursor: pointer;
        }
        .hero-image {
          max-width: 240px;
          width: 72%;
          height: 165px;
          object-fit: contain;
          filter: drop-shadow(0 12px 14px rgba(10, 18, 36, ${isDark ? "0.55" : "0.24"}));
          user-select: none;
        }

        .glass-panel {
          position: relative;
          z-index: 1;
          background: var(--hs-panel);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          border: 1px solid var(--hs-border);
          border-radius: 16px;
          padding: 28px 14px 12px;
          margin-bottom: 12px;
        }
        .glass-panel.no-image {
          padding-top: 12px;
          margin-top: 12px;
        }
        .tire-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }
        .tire-pill {
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: var(--hs-pill);
          border-radius: 12px;
          padding: 9px 12px;
        }
        .tire-pill.warn {
          background: ${isDark ? "rgba(217, 119, 6, 0.25)" : "rgba(254, 243, 199, 0.85)"};
          border: 1px solid rgba(245, 158, 11, 0.50);
        }
        .tire-label {
          font-size: 12px;
          color: var(--hs-muted);
          font-weight: 500;
        }
        .tire-val {
          font-size: 15px;
          font-weight: 700;
          color: var(--hs-text-strong);
        }
        .tire-val small {
          font-size: 11px;
          font-weight: 500;
          color: var(--hs-muted);
          margin-left: 2px;
        }

        .map-card {
          position: relative;
          height: 320px;
          border-radius: 16px;
          overflow: hidden;
          margin-bottom: 12px;
          background: ${isDark ? "#1e293b" : "#e2e8f0"};
          border: 1px solid var(--hs-border);
        }
        .map-card.map-empty {
          height: auto;
          padding: 14px;
          font-size: 13px;
          color: var(--hs-muted);
          background: var(--hs-panel);
        }
        .map-tiles {
          position: absolute;
          width: 1280px;
          height: 768px;
          display: grid;
          grid-template-columns: repeat(5, 256px);
          grid-template-rows: repeat(3, 256px);
          pointer-events: none;
          filter: var(--hs-map-filter);
        }
        .map-tile {
          width: 256px;
          height: 256px;
          display: block;
          user-select: none;
        }
        .map-top-left {
          position: absolute;
          top: 10px;
          left: 10px;
          z-index: 3;
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 4px 9px;
          border-radius: 999px;
          background: var(--hs-btn-bg);
          backdrop-filter: blur(6px);
          font-size: 12px;
          font-weight: 600;
          color: var(--hs-btn-text);
          box-shadow: 0 2px 6px rgba(15, 23, 42, 0.16);
        }
        .pin-outline {
          width: 14px;
          height: 14px;
          color: var(--hs-btn-text);
        }
        .map-controls {
          position: absolute;
          top: 10px;
          right: 10px;
          z-index: 3;
          display: flex;
          gap: 5px;
        }
        .map-btn {
          width: 26px;
          height: 26px;
          border-radius: 8px;
          border: none;
          background: var(--hs-btn-bg);
          color: var(--hs-btn-text);
          font-size: 15px;
          font-weight: 700;
          line-height: 26px;
          text-align: center;
          text-decoration: none;
          cursor: pointer;
          box-shadow: 0 2px 6px rgba(15, 23, 42, 0.18);
          padding: 0;
        }
        .map-btn:hover {
          background: ${isDark ? "#334155" : "#ffffff"};
        }
        .map-marker {
          position: absolute;
          left: 50%;
          top: 50%;
          transform: translate(-50%, -95%);
          z-index: 2;
          pointer-events: none;
        }
        .marker-svg {
          width: 30px;
          height: 38px;
          filter: drop-shadow(0 3px 5px rgba(0, 0, 0, 0.28));
        }
        .map-bottom-bar {
          position: absolute;
          left: 8px;
          right: 8px;
          bottom: 8px;
          z-index: 3;
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 8px;
          pointer-events: none;
        }
        .scale-badge {
          flex-shrink: 0;
          text-align: center;
          font-size: 10px;
          font-weight: 700;
          color: var(--hs-btn-text);
          background: var(--hs-btn-bg);
          border-bottom: 2px solid var(--hs-btn-text);
          border-left: 1.5px solid var(--hs-btn-text);
          border-right: 1.5px solid var(--hs-btn-text);
          padding: 1px 4px;
          border-radius: 2px 2px 0 0;
        }
        .addr-pill {
          max-width: 74%;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          background: var(--hs-btn-bg);
          backdrop-filter: blur(6px);
          color: var(--hs-btn-text);
          font-size: 11px;
          font-weight: 500;
          padding: 3px 8px;
          border-radius: 8px;
          box-shadow: 0 2px 6px rgba(15, 23, 42, 0.16);
        }

        .stats-card {
          background: var(--hs-panel);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          border: 1px solid var(--hs-border);
          border-radius: 16px;
          padding: 13px 14px 14px;
        }
        .stats-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 12px;
        }
        .stats-title {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 14px;
          font-weight: 700;
          color: var(--hs-text);
        }
        .stats-icon {
          width: 18px;
          height: 18px;
          color: var(--hs-text);
        }
        .stats-time {
          font-size: 11px;
          color: var(--hs-muted);
        }
        .stats-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 8px;
        }
        .stat-item {
          display: flex;
          flex-direction: column;
        }
        .stat-val {
          font-size: 21px;
          font-weight: 700;
          color: var(--hs-text-strong);
          line-height: 1.15;
        }
        .stat-val small {
          font-size: 12px;
          font-weight: 500;
          color: var(--hs-muted);
          margin-left: 2px;
        }
        .stat-label {
          margin-top: 4px;
          font-size: 11px;
          color: var(--hs-muted);
        }
        .stats-header.clickable {
          cursor: pointer;
          user-select: none;
        }
        .stats-right {
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .history-chevron {
          font-size: 16px;
          font-weight: 700;
          color: var(--hs-muted);
          transition: transform 0.18s ease;
          display: inline-block;
        }
        .history-chevron.open {
          transform: rotate(90deg);
        }
        .history-list {
          margin-top: 12px;
          padding-top: 10px;
          border-top: 1px solid rgba(148, 163, 184, 0.24);
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .history-head {
          font-size: 11px;
          font-weight: 600;
          color: var(--hs-muted);
        }
        .trip-item {
          background: var(--hs-trip-bg);
          border-radius: 12px;
          padding: 10px 11px;
        }
        .trip-route {
          display: grid;
          grid-template-columns: 1fr auto 1fr;
          gap: 8px;
          align-items: start;
        }
        .trip-addr {
          font-size: 12px;
          font-weight: 600;
          color: var(--hs-text-strong);
          line-height: 1.35;
          word-break: break-all;
        }
        .trip-time {
          margin-top: 3px;
          font-size: 10px;
          color: var(--hs-muted);
        }
        .trip-arrow {
          font-size: 11px;
          color: var(--hs-muted);
          padding-top: 2px;
          letter-spacing: 1px;
        }
        .trip-metrics {
          margin-top: 8px;
          padding-top: 7px;
          border-top: 1px dashed rgba(148, 163, 184, 0.35);
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 4px 10px;
          font-size: 11px;
          color: var(--hs-muted);
        }
        .trip-metrics b {
          color: var(--hs-text-strong);
          font-weight: 600;
        }
        .history-status {
          text-align: center;
          padding: 16px 8px;
          font-size: 12px;
          color: var(--hs-muted);
        }
        .history-status.error {
          color: #ef4444;
        }
        .history-pager {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding-top: 4px;
        }
        .pager-btn {
          border: none;
          border-radius: 10px;
          padding: 6px 12px;
          font-size: 12px;
          font-weight: 600;
          color: var(--hs-btn-text);
          background: var(--hs-btn-bg);
          cursor: pointer;
          box-shadow: 0 1px 4px rgba(15, 23, 42, 0.12);
        }
        .pager-btn:hover:not(:disabled) {
          background: ${isDark ? "#334155" : "#ffffff"};
        }
        .pager-btn:disabled {
          opacity: 0.42;
          cursor: not-allowed;
        }
        .pager-info {
          font-size: 12px;
          font-weight: 600;
          color: var(--hs-muted);
        }
      </style>

      <ha-card>
        <div class="header">
          <div class="brand" data-action="more-info">
            <span class="brand-sub">SUNDIRO</span>
            <span class="brand-main">HONDA</span>
            <span class="vehicle-model">${esc(title)}</span>
          </div>
          <div class="header-right">
            <div class="signal-bars" title="4G 信号 ${gsmSignal}/5">
              ${signalBarsHtml}
            </div>
            <span class="status-chip ${statusClass}">${statusLabel}</span>
          </div>
        </div>

        <div class="hero-metrics">
          <div class="fuel-box">
            <div class="fuel-bars">${fuelBarsHtml}</div>
            <div class="metric-caption">
              剩余油量 ${fuelCap !== null ? formatNum(fuelCap, 0) : "--"}/${fuelTotal}
            </div>
          </div>
          <div class="battery-box">
            <div class="battery-val">${batteryV}<small>V</small></div>
            <div class="metric-caption">小电池电量</div>
          </div>
        </div>

        ${
          imageSrc
            ? `<div class="hero-image-wrap" data-action="more-info">
                <img class="hero-image" src="${esc(imageSrc)}" alt="${esc(title)}" referrerpolicy="no-referrer" />
              </div>`
            : ""
        }

        ${
          this._config.show_tires !== false
            ? `<div class="glass-panel ${imageSrc ? "" : "no-image"}">
                <div class="tire-grid">
                  <div class="tire-pill ${frontWarn ? "warn" : ""}">
                    <span class="tire-label">前轮胎压</span>
                    <span class="tire-val">${frontBar}<small>bar</small></span>
                  </div>
                  <div class="tire-pill ${rearWarn ? "warn" : ""}">
                    <span class="tire-label">后轮胎压</span>
                    <span class="tire-val">${rearBar}<small>bar</small></span>
                  </div>
                </div>
              </div>`
            : ""
        }

        ${mapHtml}

        ${
          this._config.show_stats !== false
            ? `<div class="stats-card">
                <div class="stats-header ${canToggleHistory ? "clickable" : ""}" ${
                  canToggleHistory ? 'data-action="toggle-history"' : ""
                }>
                  <span class="stats-title">
                    <svg viewBox="0 0 24 24" class="stats-icon">
                      <circle cx="6" cy="17" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/>
                      <circle cx="18" cy="17" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/>
                      <path d="M6 17l3.5-5h4.5l3.5 5M12.5 12l-1.5-3H8.5M14.5 9h3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                    </svg>
                    骑行统计
                  </span>
                  <span class="stats-right">
                    <span class="stats-time">${
                      rideTime
                        ? `${esc(rideTime)}${maxSpeed ? ` · 极速 ${maxSpeed} km/h` : ""}`
                        : ""
                    }</span>
                    ${
                      canToggleHistory
                        ? `<span class="history-chevron ${
                            this._historyExpanded ? "open" : ""
                          }" title="展开/收起历史骑行">›</span>`
                        : ""
                    }
                  </span>
                </div>
                <div class="stats-grid">
                  <div class="stat-item">
                    <div class="stat-val">${rideKm}<small>km</small></div>
                    <div class="stat-label">最近骑行里程</div>
                  </div>
                  <div class="stat-item">
                    <div class="stat-val">${rideMin}<small>min</small></div>
                    <div class="stat-label">最近骑行时长</div>
                  </div>
                  <div class="stat-item">
                    <div class="stat-val">${avgSpeed}<small>km/h</small></div>
                    <div class="stat-label">平均速度</div>
                  </div>
                </div>
                ${historyHtml}
              </div>`
            : ""
        }
      </ha-card>
    `;

    this.shadowRoot.querySelectorAll("[data-action]").forEach((el) => {
      el.addEventListener("click", (ev) => {
        const action = el.getAttribute("data-action");
        if (action === "zoom-in") {
          ev.stopPropagation();
          if (this._zoom < MAX_ZOOM) {
            this._zoom += 1;
            this._render();
          }
        } else if (action === "zoom-out") {
          ev.stopPropagation();
          if (this._zoom > MIN_ZOOM) {
            this._zoom -= 1;
            this._render();
          }
        } else if (action === "toggle-history") {
          ev.stopPropagation();
          this._historyExpanded = !this._historyExpanded;
          this._render();
        } else if (action === "history-prev") {
          ev.stopPropagation();
          if (this._historyPage > 1 && !this._historyLoading) {
            this._fetchHistoryPage(tracker, this._historyPage - 1);
          }
        } else if (action === "history-next") {
          ev.stopPropagation();
          if (this._historyPage < totalPages && !this._historyLoading) {
            this._fetchHistoryPage(tracker, this._historyPage + 1);
          }
        } else if (action === "more-info") {
          this._openMoreInfo(tracker.entity_id);
        }
      });
    });
  }
}

if (!customElements.get(CARD_TAG)) {
  customElements.define(CARD_TAG, HondaSundiroCard);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((card) => card.type === CARD_TAG)) {
  window.customCards.push({
    type: CARD_TAG,
    name: "新大洲本田车辆卡片",
    description: "仿官方 App 风格的新大洲本田状态、高德定位与骑行统计卡片（纯只读）",
    preview: true,
  });
}
