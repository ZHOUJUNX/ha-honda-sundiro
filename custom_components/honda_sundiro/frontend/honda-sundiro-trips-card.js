/**
 * Honda Sundiro Trip & Trajectory Card (新大洲本田行程卡片)
 * Modeled directly after Car 1 (leapmotor-trips):
 * - Header with summary + expand-all & refresh buttons
 * - Time window pills (7 天 / 30 天 / 90 天 + 选择月份)
 * - Collapsible day groups with 108x72 speed-colored Amap mini-map thumbnails
 * - Click any trip to inspect full 320px interactive trajectory map
 */

const TRIPS_CARD_TAG = "honda-sundiro-trips-card";
const DETAIL_MAP_HEIGHT = 320;
const THUMB_W = 108;
const THUMB_H = 72;
const MIN_ZOOM = 11;
const MAX_ZOOM = 17;
const DEFAULT_ZOOM = 15;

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

function formatDurationMinSec(startStr, endStr, fallbackMin) {
  if (startStr && endStr) {
    const s = Date.parse(startStr.replace(" ", "T"));
    const e = Date.parse(endStr.replace(" ", "T"));
    if (Number.isFinite(s) && Number.isFinite(e) && e >= s) {
      const totalSec = Math.round((e - s) / 1000);
      const m = Math.floor(totalSec / 60);
      const sec = totalSec % 60;
      return `${m}'${String(sec).padStart(2, "0")}"`;
    }
  }
  const m = numOrNull(fallbackMin);
  return m !== null ? `${Math.round(m)}'00"` : "--";
}

function speedColor(kmh) {
  if (kmh >= 40) return "#ef4444";
  if (kmh >= 25) return "#f97316";
  if (kmh >= 12) return "#eab308";
  return "#22c55e";
}

function worldX(lon, zoom) {
  return ((lon + 180) / 360) * 256 * (2 ** zoom);
}

function worldY(lat, zoom) {
  const latRad = (lat * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) *
    256 *
    (2 ** zoom)
  );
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

  return {
    n,
    centerTileX,
    centerTileY,
    targetX: 512 + fracX,
    targetY: 256 + fracY,
  };
}

function fitRouteBounds(points, mapW, mapH) {
  if (!points || points.length === 0) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const pt of points) {
    const lat = pt[0];
    const lon = pt[1];
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }
  const centerLat = (minLat + maxLat) / 2;
  const centerLon = (minLon + maxLon) / 2;
  let bestZoom = DEFAULT_ZOOM;
  if (points.length >= 2 && (maxLat !== minLat || maxLon !== minLon)) {
    bestZoom = MIN_ZOOM;
    for (let z = MAX_ZOOM; z >= MIN_ZOOM; z--) {
      const spanX = Math.abs(worldX(maxLon, z) - worldX(minLon, z));
      const spanY = Math.abs(worldY(minLat, z) - worldY(maxLat, z));
      if (spanX <= mapW * 0.74 && spanY <= mapH * 0.70) {
        bestZoom = z;
        break;
      }
    }
  }
  return { centerLat, centerLon, zoom: bestZoom };
}

function buildSpeedSegmentsSvg(points, centerLat, centerLon, zoom, w, h, strokeW, showEndpoints) {
  if (!points || points.length === 0) return "";
  const cx = worldX(centerLon, zoom);
  const cy = worldY(centerLat, zoom);
  const proj = points.map((pt) => [
    Number((w / 2 + (worldX(pt[1], zoom) - cx)).toFixed(1)),
    Number((h / 2 + (worldY(pt[0], zoom) - cy)).toFixed(1)),
    numOrNull(pt[2]) ?? 0,
  ]);

  let segs = "";
  if (proj.length === 1) {
    segs = `<circle cx="${proj[0][0]}" cy="${proj[0][1]}" r="4" fill="#22c55e" />`;
  } else {
    const allPts = proj.map((p) => `${p[0]},${p[1]}`).join(" ");
    segs += `<polyline points="${allPts}" fill="none" stroke="rgba(255,255,255,0.65)" stroke-width="${
      strokeW + 1.8
    }" stroke-linecap="round" stroke-linejoin="round" />`;
    for (let i = 0; i < proj.length - 1; i++) {
      const p1 = proj[i];
      const p2 = proj[i + 1];
      const avgSpd = (p1[2] + p2[2]) / 2;
      segs += `<line x1="${p1[0]}" y1="${p1[1]}" x2="${p2[0]}" y2="${p2[1]}" stroke="${speedColor(
        avgSpd
      )}" stroke-width="${strokeW}" stroke-linecap="round" />`;
    }
  }

  let endpoints = "";
  if (showEndpoints && proj.length >= 1) {
    const s = proj[0];
    const e = proj[proj.length - 1];
    endpoints = `
      <g transform="translate(${s[0]}, ${s[1]})">
        <circle r="6.5" fill="#ef4444" stroke="#ffffff" stroke-width="2" />
        <circle r="2" fill="#ffffff" />
      </g>
      <g transform="translate(${e[0]}, ${e[1]})">
        <circle r="7" fill="#111827" stroke="#ffffff" stroke-width="2" />
        <path d="M-2.8 -2.8h2.8v2.8h-2.8z M0 0h2.8v2.8h-2.8z" fill="#ffffff" />
        <path d="M0 -2.8h2.8v2.8h-2.8z M-2.8 0h2.8v2.8h-2.8z" fill="#94a3b8" />
      </g>
    `;
  }

  return `<svg class="route-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${segs}${endpoints}</svg>`;
}

function getRecentMonths(count = 6) {
  const out = [];
  const now = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    const startMs = new Date(y, m - 1, 1, 0, 0, 0, 0).getTime();
    const endMs = new Date(y, m, 0, 23, 59, 59, 999).getTime();
    out.push({
      key: `${y}-${String(m).padStart(2, "0")}`,
      label: `${y} 年 ${m} 月`,
      startMs,
      endMs,
    });
  }
  return out;
}

class HondaSundiroTripsCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = {};
    this._hass = null;
    this._winMode = "days"; // "days" | "month"
    this._days = 90;
    this._month = null;
    this._monthOpen = false;
    this._page = 1;
    this._pagesCache = {};
    this._trackCache = {};
    this._trackPending = new Set();
    this._collapsedDays = {};
    this._detailCode = null;
    this._mapZoom = null;
    this._mapWidth = 360;
    this._loadingPage = false;
    this._error = "";
    this._lastSig = null;
    this._resizeObserver = null;
  }

  static getStubConfig() {
    return {
      map_provider: "amap",
      page_size: 5,
    };
  }

  setConfig(config) {
    this._config = {
      map_provider: "amap",
      page_size: 5,
      ...(config || {}),
    };
    this._lastSig = null;
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  getCardSize() {
    return 7;
  }

  connectedCallback() {
    if (!this._resizeObserver && typeof ResizeObserver !== "undefined") {
      this._resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.round(entry.contentRect.width);
          if (w > 100 && Math.abs(w - this._mapWidth) > 4) {
            this._mapWidth = w;
            this._lastSig = null;
            this._render();
          }
        }
      });
      this._resizeObserver.observe(this);
    }
  }

  disconnectedCallback() {
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
  }

  _isDarkMode() {
    if (typeof this._hass?.themes?.darkMode === "boolean") {
      return this._hass.themes.darkMode;
    }
    return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
  }

  _findTrackerEntity() {
    if (!this._hass?.states) return null;
    if (this._config.entity) {
      return this._hass.states[this._config.entity] || null;
    }
    for (const id of Object.keys(this._hass.states)) {
      if (!id.startsWith("device_tracker.")) continue;
      const obj = this._hass.states[id];
      if (obj?.attributes?.integration === "honda_sundiro") return obj;
    }
    return null;
  }

  _windowKey() {
    return this._winMode === "month" && this._month
      ? `m:${this._month.key}`
      : `d:${this._days}`;
  }

  async _fetchPage(tracker, pageNum, force = false) {
    const vehicleCode = tracker?.attributes?.vehicle_code;
    const pageSize = Math.min(
      20,
      Math.max(1, Math.round(numOrNull(this._config.page_size) ?? 5))
    );
    if (!vehicleCode || !this._hass?.callWS) return;

    const wKey = this._windowKey();
    const cacheKey = `${vehicleCode}:${wKey}:${pageNum}:${pageSize}`;
    if (!force && this._pagesCache[cacheKey]) {
      this._page = pageNum;
      this._error = "";
      this._prefetchTracks(tracker, this._pagesCache[cacheKey].rows);
      this._render();
      return;
    }

    this._loadingPage = true;
    this._error = "";
    this._page = pageNum;
    this._render();

    try {
      const payload = {
        type: "honda_sundiro/get_travel_history",
        vehicle_code: vehicleCode,
        page_num: pageNum,
        page_size: pageSize,
        days: this._days,
      };
      if (this._winMode === "month" && this._month) {
        payload.start_ms = this._month.startMs;
        payload.end_ms = this._month.endMs;
      }
      const res = await this._hass.callWS(payload);
      const rows = Array.isArray(res?.rows) ? res.rows : [];
      this._pagesCache[cacheKey] = {
        rows,
        totalRows: numOrNull(res?.total_rows) ?? rows.length,
        totalPages: numOrNull(res?.total_pages) ?? 1,
      };
      this._prefetchTracks(tracker, rows);
    } catch (err) {
      this._error = err?.message || "加载行程失败";
    } finally {
      this._loadingPage = false;
      this._render();
    }
  }

  _prefetchTracks(tracker, trips) {
    if (!Array.isArray(trips)) return;
    for (const t of trips) {
      if (t?.travel_code && !this._trackCache[t.travel_code]) {
        this._fetchTrack(tracker, t.travel_code);
      }
    }
  }

  async _fetchTrack(tracker, travelCode) {
    const vehicleCode = tracker?.attributes?.vehicle_code;
    if (!vehicleCode || !travelCode || !this._hass?.callWS) return;
    if (this._trackCache[travelCode] || this._trackPending.has(travelCode)) return;

    this._trackPending.add(travelCode);
    try {
      const res = await this._hass.callWS({
        type: "honda_sundiro/get_travel_gps",
        vehicle_code: vehicleCode,
        travel_code: travelCode,
      });
      this._trackCache[travelCode] = Array.isArray(res?.points) ? res.points : [];
    } catch {
      this._trackCache[travelCode] = [];
    } finally {
      this._trackPending.delete(travelCode);
      this._lastSig = null;
      this._render();
    }
  }

  _renderTileMap(lat, lon, zoom, points, w, h, strokeW, showEndpoints, useOsm) {
    const grid = computeMercatorGrid(lat, lon, zoom);
    let tilesHtml = "";
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const ty = grid.centerTileY + dy;
        if (ty < 0 || ty >= grid.n) continue;
        const tx = (((grid.centerTileX + dx) % grid.n) + grid.n) % grid.n;
        const url = useOsm
          ? `https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`
          : `https://webrd0${((tx + ty) & 3) + 1}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x=${tx}&y=${ty}&z=${zoom}`;
        tilesHtml += `<img class="map-tile" src="${url}" alt="" loading="lazy" draggable="false" />`;
      }
    }
    const svgOverlay = buildSpeedSegmentsSvg(
      points,
      lat,
      lon,
      zoom,
      w,
      h,
      strokeW,
      showEndpoints
    );
    return `
      <div class="map-tiles" style="left:calc(50% - ${grid.targetX}px);top:calc(50% - ${grid.targetY}px);">
        ${tilesHtml}
      </div>
      ${svgOverlay}
    `;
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
            padding: 18px;
            border-radius: var(--ha-card-border-radius, 16px);
            background: var(--ha-card-background, var(--card-background-color, #ffffff));
            color: var(--primary-text-color);
          }
        </style>
        <ha-card>未发现新大洲本田车辆追踪实体，请先完成集成配置。</ha-card>
      `;
      return;
    }

    const attrs = tracker.attributes || {};
    const vehicleCode = attrs.vehicle_code || "";
    const pageSize = Math.min(
      20,
      Math.max(1, Math.round(numOrNull(this._config.page_size) ?? 5))
    );
    const wKey = this._windowKey();
    const cacheKey = `${vehicleCode}:${wKey}:${this._page}:${pageSize}`;
    const cachedPage = this._pagesCache[cacheKey];

    const fallbackTrips =
      this._winMode === "days" && this._days === 90 && this._page === 1
        ? Array.isArray(attrs.travel_history)
          ? attrs.travel_history.slice(0, pageSize)
          : []
        : [];
    const trips = cachedPage ? cachedPage.rows : fallbackTrips;
    const totalTrips = cachedPage
      ? cachedPage.totalRows
      : this._winMode === "days" && this._days === 90
        ? numOrNull(attrs.travel_total_rows) ?? trips.length
        : trips.length;
    const totalPages = cachedPage
      ? Math.max(1, cachedPage.totalPages)
      : totalTrips > 0
        ? Math.ceil(totalTrips / pageSize)
        : 1;

    this._prefetchTracks(tracker, trips);

    const trackSig = trips
      .map((t) => `${t.travel_code}:${(this._trackCache[t.travel_code] || []).length}`)
      .join(",");
    const sig = JSON.stringify([
      isDark,
      this._mapWidth,
      tracker.entity_id,
      tracker.last_updated,
      wKey,
      this._monthOpen,
      this._page,
      pageSize,
      this._detailCode,
      this._mapZoom,
      this._loadingPage,
      this._error,
      trackSig,
      this._collapsedDays,
    ]);
    if (this._lastSig === sig) return;
    this._lastSig = sig;

    const useOsm = this._config.map_provider === "osm";
    const pageKm = trips.reduce((acc, t) => acc + (numOrNull(t.mileage) ?? 0), 0);
    const months = getRecentMonths(6);

    // Detail mode when user clicks a trip row
    const detailTrip = this._detailCode
      ? trips.find((t) => t.travel_code === this._detailCode) || null
      : null;

    let bodyHtml = "";
    if (detailTrip) {
      const pts = this._trackCache[detailTrip.travel_code] || [];
      const mapW = Math.max(240, this._mapWidth - 32);
      const fit = fitRouteBounds(pts, mapW, DETAIL_MAP_HEIGHT);
      const zoom = this._mapZoom ?? fit?.zoom ?? DEFAULT_ZOOM;
      const km = numOrNull(detailTrip.mileage);
      const distTxt =
        km === null ? "--" : km < 1 ? `${Math.round(km * 1000)} m` : `${Number(km.toFixed(1))} km`;
      const durTxt = formatDurationMinSec(
        detailTrip.start_time,
        detailTrip.end_time,
        detailTrip.duration_min
      );
      const maxSpd = numOrNull(detailTrip.max_speed);
      const avgSpd = numOrNull(detailTrip.avg_speed);
      const accel = Math.round(numOrNull(detailTrip.accelerate_times) ?? 0);

      bodyHtml = `
        <div class="detail-wrap">
          <div class="detail-map">
            ${
              fit
                ? this._renderTileMap(
                    fit.centerLat,
                    fit.centerLon,
                    zoom,
                    pts,
                    mapW,
                    DETAIL_MAP_HEIGHT,
                    4.2,
                    true,
                    useOsm
                  )
                : `<div class="map-empty">正在加载轨迹...</div>`
            }
            <button class="back-btn" data-action="close-detail">← 返回列表</button>
            <div class="map-controls">
              <button class="map-btn" data-action="fit" title="聚焦轨迹">◎</button>
              <button class="map-btn" data-action="zoom-in" title="放大">+</button>
              <button class="map-btn" data-action="zoom-out" title="缩小">−</button>
            </div>
          </div>
          <div class="detail-box">
            <div class="detail-pt">
              <span class="dot start"></span>
              <div>
                <div class="detail-addr">${esc(detailTrip.start_address || "未知起点")}</div>
                <div class="detail-time">${esc(detailTrip.start_time || "")}</div>
              </div>
            </div>
            <div class="detail-pt">
              <span class="dot end"></span>
              <div>
                <div class="detail-addr">${esc(detailTrip.end_address || "未知终点")}</div>
                <div class="detail-time">${esc(detailTrip.end_time || "")}</div>
              </div>
            </div>
            <div class="detail-stats">
              <div><span>里程</span><b>${distTxt}</b></div>
              <div><span>耗时</span><b>${durTxt}</b></div>
              <div><span>极速</span><b>${maxSpd !== null ? `${Number(maxSpd.toFixed(1))} km/h` : "--"}</b></div>
              <div><span>均速</span><b>${avgSpd !== null ? `${Number(avgSpd.toFixed(1))} km/h` : "--"}</b></div>
              <div><span>急加速</span><b>${accel} 次</b></div>
            </div>
          </div>
        </div>
      `;
    } else {
      const monthDropdown = this._monthOpen
        ? `<div class="month-pop">
            <div class="month-pop-title">选择月份</div>
            <div class="month-grid">
              ${months
                .map(
                  (m) => `<button class="month-opt ${
                    this._winMode === "month" && this._month?.key === m.key ? "active" : ""
                  }" data-month="${m.key}">${esc(m.label)}</button>`
                )
                .join("")}
            </div>
          </div>`
        : "";

      const groups = [];
      const groupMap = {};
      for (const trip of trips) {
        const day = (trip.start_time || "").slice(0, 10) || "未知日期";
        if (!groupMap[day]) {
          groupMap[day] = { day, items: [], totalKm: 0 };
          groups.push(groupMap[day]);
        }
        groupMap[day].items.push(trip);
        groupMap[day].totalKm += numOrNull(trip.mileage) ?? 0;
      }

      const listHtml = this._loadingPage
        ? `<div class="list-status">正在加载第 ${this._page} 页行程...</div>`
        : this._error
          ? `<div class="list-status error">${esc(this._error)}</div>`
          : groups.length === 0
            ? `<div class="list-status">当前时间范围内暂无骑行记录</div>`
            : groups
                .map((g) => {
                  const collapsed = Boolean(this._collapsedDays[g.day]);
                  return `
                  <div class="daycard ${collapsed ? "collapsed" : ""}">
                    <div class="day-head" data-day="${esc(g.day)}">
                      <span class="day-title">${esc(g.day)}</span>
                      <span class="day-meta">${g.items.length} 段 · ${Number(
                        g.totalKm.toFixed(1)
                      )} km <span class="chev">⌄</span></span>
                    </div>
                    <div class="day-rows">
                      ${g.items
                        .map((t) => {
                          const pts = this._trackCache[t.travel_code] || [];
                          const thumbFit = fitRouteBounds(pts, THUMB_W, THUMB_H);
                          const km = numOrNull(t.mileage);
                          const kmVal =
                            km === null ? "--" : Number(km.toFixed(1)).toString();
                          const sTime = (t.start_time || "").slice(11, 16);
                          const eTime = (t.end_time || "").slice(11, 16);
                          const durTxt = formatDurationMinSec(
                            t.start_time,
                            t.end_time,
                            t.duration_min
                          );
                          const avgSpd = numOrNull(t.avg_speed);
                          const maxSpd = numOrNull(t.max_speed);

                          return `
                          <div class="trip-card" data-travel-code="${esc(
                            t.travel_code || ""
                          )}">
                            <div class="thumb">
                              ${
                                thumbFit
                                  ? this._renderTileMap(
                                      thumbFit.centerLat,
                                      thumbFit.centerLon,
                                      thumbFit.zoom,
                                      pts,
                                      THUMB_W,
                                      THUMB_H,
                                      2.8,
                                      false,
                                      useOsm
                                    )
                                  : `<div class="thumb-loading">···</div>`
                              }
                            </div>
                            <div class="trip-info">
                              <div class="trip-top">
                                <span class="trip-km">${kmVal}<small>km</small></span>
                                <span class="trip-clock">${esc(sTime)} - ${esc(eTime)}</span>
                              </div>
                              <div class="trip-mid">
                                耗时 <b>${durTxt}</b> · 均速 <b>${
                            avgSpd !== null ? `${Number(avgSpd.toFixed(1))} km/h` : "--"
                          }</b> · 极速 <b>${
                            maxSpd !== null ? `${Number(maxSpd.toFixed(1))} km/h` : "--"
                          }</b>
                              </div>
                              <div class="trip-addr">${esc(
                                t.start_address || "未知起点"
                              )} → ${esc(t.end_address || "未知终点")}</div>
                            </div>
                          </div>
                        `;
                        })
                        .join("")}
                    </div>
                  </div>
                `;
                })
                .join("");

      const pagerHtml =
        totalPages > 1
          ? `<div class="pager">
              <button class="pager-btn" data-action="prev-page" ${
                this._page <= 1 || this._loadingPage ? "disabled" : ""
              }>‹ 上一页</button>
              <span class="pager-info">第 ${this._page} / ${totalPages} 页</span>
              <button class="pager-btn" data-action="next-page" ${
                this._page >= totalPages || this._loadingPage ? "disabled" : ""
              }>下一页 ›</button>
            </div>`
          : "";

      bodyHtml = `
        <div class="filter-bar">
          <div class="seg-group">
            <button class="seg-btn ${
              this._winMode === "days" && this._days === 7 ? "active" : ""
            }" data-days="7">7 天</button>
            <button class="seg-btn ${
              this._winMode === "days" && this._days === 30 ? "active" : ""
            }" data-days="30">30 天</button>
            <button class="seg-btn ${
              this._winMode === "days" && this._days === 90 ? "active" : ""
            }" data-days="90">90 天</button>
          </div>
          <button class="month-btn ${
            this._winMode === "month" ? "active" : ""
          }" data-action="toggle-month">
            ${this._winMode === "month" && this._month ? esc(this._month.label) : "选择月份"} ▾
          </button>
        </div>
        ${monthDropdown}
        ${listHtml}
        ${pagerHtml}
        <div class="usage-foot">共 ${totalTrips} 段 · 本页 ${trips.length} 段</div>
      `;
    }

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          --ht-bg: var(--ha-card-background, var(--card-background-color, ${isDark ? "#1c1c1e" : "#ffffff"}));
          --ht-text: var(--primary-text-color, ${isDark ? "#f8fafc" : "#0f172a"});
          --ht-muted: var(--secondary-text-color, ${isDark ? "#94a3b8" : "#64748b"});
          --ht-border: var(--divider-color, ${isDark ? "rgba(255, 255, 255, 0.10)" : "rgba(15, 23, 42, 0.08)"});
          --ht-panel: ${isDark ? "rgba(255, 255, 255, 0.04)" : "rgba(15, 23, 42, 0.035)"};
          --ht-chip-active-bg: ${isDark ? "rgba(56, 189, 248, 0.18)" : "rgba(37, 99, 235, 0.12)"};
          --ht-chip-active-text: ${isDark ? "#7dd3fc" : "#1d4ed8"};
          --ht-btn-bg: ${isDark ? "rgba(30, 41, 59, 0.90)" : "rgba(255, 255, 255, 0.92)"};
          --ht-btn-text: ${isDark ? "#f1f5f9" : "#1e293b"};
          --ht-thumb-filter: ${
            isDark
              ? "invert(0.92) hue-rotate(180deg) brightness(0.92) contrast(1.08)"
              : "none"
          };
        }
        ha-card {
          border-radius: var(--ha-card-border-radius, 16px);
          padding: 16px;
          background: var(--ht-bg);
          color: var(--ht-text);
          font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
          border: 1px solid var(--ht-border);
          box-shadow: var(--ha-card-box-shadow, none);
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding-bottom: 12px;
          border-bottom: 1px solid var(--ht-border);
          margin-bottom: 12px;
        }
        .head-left {
          display: flex;
          align-items: baseline;
          gap: 10px;
          min-width: 0;
        }
        .head-title { font-size: 17px; font-weight: 700; color: var(--ht-text); }
        .head-sum {
          font-size: 12.5px;
          color: var(--ht-muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .head-actions { display: flex; gap: 6px; flex-shrink: 0; }
        .icon-btn {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          border: 1px solid var(--ht-border);
          background: var(--ht-panel);
          color: var(--ht-text);
          font-size: 14px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0;
        }

        .filter-bar {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-bottom: 12px;
          flex-wrap: wrap;
        }
        .seg-group {
          display: inline-flex;
          border: 1px solid var(--ht-border);
          border-radius: 999px;
          overflow: hidden;
          background: var(--ht-panel);
        }
        .seg-btn {
          border: none;
          background: transparent;
          color: var(--ht-muted);
          font-size: 12.5px;
          font-weight: 600;
          padding: 6px 13px;
          cursor: pointer;
        }
        .seg-btn.active {
          background: var(--ht-chip-active-bg);
          color: var(--ht-chip-active-text);
        }
        .month-btn {
          border: 1px solid var(--ht-border);
          border-radius: 999px;
          background: var(--ht-panel);
          color: var(--ht-text);
          font-size: 12.5px;
          font-weight: 600;
          padding: 6px 14px;
          cursor: pointer;
        }
        .month-btn.active {
          background: var(--ht-chip-active-bg);
          color: var(--ht-chip-active-text);
          border-color: var(--ht-chip-active-text);
        }
        .month-pop {
          background: var(--ht-panel);
          border: 1px solid var(--ht-border);
          border-radius: 14px;
          padding: 10px 12px;
          margin-bottom: 12px;
        }
        .month-pop-title { font-size: 11.5px; color: var(--ht-muted); margin-bottom: 8px; }
        .month-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
        .month-opt {
          border: 1px solid var(--ht-border);
          border-radius: 10px;
          background: transparent;
          color: var(--ht-text);
          font-size: 12px;
          font-weight: 600;
          padding: 7px 6px;
          cursor: pointer;
        }
        .month-opt.active {
          background: var(--ht-chip-active-bg);
          color: var(--ht-chip-active-text);
          border-color: var(--ht-chip-active-text);
        }

        .daycard {
          border: 1px solid var(--ht-border);
          border-radius: 14px;
          background: var(--ht-panel);
          margin-bottom: 10px;
          overflow: hidden;
        }
        .day-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 10px 12px;
          cursor: pointer;
          user-select: none;
        }
        .day-title { font-size: 13.5px; font-weight: 700; color: var(--ht-text); }
        .day-meta { font-size: 12px; color: var(--ht-muted); }
        .chev { display: inline-block; transition: transform 0.16s ease; margin-left: 4px; }
        .daycard.collapsed .chev { transform: rotate(-90deg); }
        .daycard.collapsed .day-rows { display: none; }

        .day-rows {
          padding: 0 10px 10px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .trip-card {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 8px;
          border-radius: 12px;
          border: 1px solid var(--ht-border);
          background: var(--ht-bg);
          cursor: pointer;
          transition: border-color 0.15s ease;
        }
        .trip-card:hover { border-color: #3b82f6; }
        .thumb {
          position: relative;
          flex: 0 0 ${THUMB_W}px;
          width: ${THUMB_W}px;
          height: ${THUMB_H}px;
          border-radius: 10px;
          overflow: hidden;
          background: ${isDark ? "#111827" : "#e2e8f0"};
        }
        .thumb-loading {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          color: var(--ht-muted);
          font-size: 14px;
        }
        .map-tiles {
          position: absolute;
          width: 1280px;
          height: 768px;
          display: grid;
          grid-template-columns: repeat(5, 256px);
          grid-template-rows: repeat(3, 256px);
          pointer-events: none;
          filter: var(--ht-thumb-filter);
        }
        .map-tile { width: 256px; height: 256px; display: block; user-select: none; }
        .route-svg {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          z-index: 2;
          pointer-events: none;
        }
        .trip-info {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .trip-top { display: flex; align-items: baseline; gap: 8px; }
        .trip-km { font-size: 20px; font-weight: 800; color: var(--ht-text); line-height: 1; }
        .trip-km small { font-size: 12px; font-weight: 600; color: var(--ht-muted); margin-left: 2px; }
        .trip-clock { font-size: 12px; color: var(--ht-muted); }
        .trip-mid { font-size: 11.5px; color: var(--ht-muted); line-height: 1.35; }
        .trip-mid b { color: var(--ht-text); font-weight: 600; }
        .trip-addr {
          font-size: 11px;
          color: var(--ht-muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .detail-map {
          position: relative;
          height: ${DETAIL_MAP_HEIGHT}px;
          border-radius: 14px;
          overflow: hidden;
          background: ${isDark ? "#111827" : "#e2e8f0"};
          border: 1px solid var(--ht-border);
          margin-bottom: 12px;
        }
        .back-btn {
          position: absolute;
          top: 10px;
          left: 10px;
          z-index: 3;
          border: none;
          border-radius: 999px;
          padding: 6px 12px;
          font-size: 12px;
          font-weight: 600;
          background: var(--ht-btn-bg);
          color: var(--ht-btn-text);
          cursor: pointer;
          box-shadow: 0 2px 6px rgba(15, 23, 42, 0.2);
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
          width: 28px;
          height: 28px;
          border-radius: 8px;
          border: none;
          background: var(--ht-btn-bg);
          color: var(--ht-btn-text);
          font-size: 15px;
          font-weight: 700;
          cursor: pointer;
          box-shadow: 0 2px 6px rgba(15, 23, 42, 0.2);
          padding: 0;
        }
        .detail-box {
          background: var(--ht-panel);
          border: 1px solid var(--ht-border);
          border-radius: 12px;
          padding: 12px;
        }
        .detail-pt { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 8px; }
        .dot { width: 9px; height: 9px; border-radius: 50%; margin-top: 4px; flex-shrink: 0; }
        .dot.start { background: #ef4444; }
        .dot.end { background: #2563eb; }
        .detail-addr { font-size: 12.5px; font-weight: 600; color: var(--ht-text); line-height: 1.35; }
        .detail-time { font-size: 11px; color: var(--ht-muted); margin-top: 2px; }
        .detail-stats {
          margin-top: 8px;
          padding-top: 8px;
          border-top: 1px dashed var(--ht-border);
          display: grid;
          grid-template-columns: repeat(5, 1fr);
          gap: 6px;
          text-align: center;
        }
        .detail-stats span { display: block; font-size: 10.5px; color: var(--ht-muted); }
        .detail-stats b { display: block; font-size: 12.5px; color: var(--ht-text); margin-top: 2px; }

        .list-status {
          text-align: center;
          padding: 20px 8px;
          font-size: 12.5px;
          color: var(--ht-muted);
        }
        .list-status.error { color: #ef4444; }
        .pager {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-top: 6px;
        }
        .pager-btn {
          border: 1px solid var(--ht-border);
          border-radius: 8px;
          padding: 6px 12px;
          font-size: 12px;
          font-weight: 600;
          background: var(--ht-panel);
          color: var(--ht-text);
          cursor: pointer;
        }
        .pager-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        .pager-info { font-size: 12px; color: var(--ht-muted); }
        .usage-foot {
          margin-top: 8px;
          text-align: right;
          font-size: 11px;
          color: var(--ht-muted);
        }
      </style>

      <ha-card>
        <div class="header">
          <div class="head-left">
            <span class="head-title">行程</span>
            <span class="head-sum">${totalTrips} 段 · 本页 ${Number(pageKm.toFixed(1))} km</span>
          </div>
          <div class="head-actions">
            <button class="icon-btn" data-action="toggle-all" title="展开/收起全部">≡</button>
            <button class="icon-btn" data-action="refresh" title="刷新行程">↻</button>
          </div>
        </div>
        ${bodyHtml}
      </ha-card>
    `;

    this.shadowRoot.querySelectorAll("[data-days]").forEach((el) => {
      el.addEventListener("click", () => {
        const d = Number(el.getAttribute("data-days"));
        this._winMode = "days";
        this._days = d;
        this._monthOpen = false;
        this._detailCode = null;
        this._fetchPage(tracker, 1);
      });
    });

    this.shadowRoot.querySelectorAll("[data-month]").forEach((el) => {
      el.addEventListener("click", () => {
        const key = el.getAttribute("data-month");
        const found = months.find((m) => m.key === key);
        if (!found) return;
        this._winMode = "month";
        this._month = found;
        this._monthOpen = false;
        this._detailCode = null;
        this._fetchPage(tracker, 1);
      });
    });

    this.shadowRoot.querySelectorAll("[data-day]").forEach((el) => {
      el.addEventListener("click", () => {
        const day = el.getAttribute("data-day");
        this._collapsedDays = {
          ...this._collapsedDays,
          [day]: !this._collapsedDays[day],
        };
        this._render();
      });
    });

    this.shadowRoot.querySelectorAll("[data-travel-code]").forEach((el) => {
      el.addEventListener("click", () => {
        const code = el.getAttribute("data-travel-code");
        if (!code) return;
        this._detailCode = code;
        this._mapZoom = null;
        this._fetchTrack(tracker, code);
        this._render();
      });
    });

    this.shadowRoot.querySelectorAll("[data-action]").forEach((el) => {
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const act = el.getAttribute("data-action");
        if (act === "toggle-month") {
          this._monthOpen = !this._monthOpen;
          this._render();
        } else if (act === "refresh") {
          this._detailCode = null;
          this._fetchPage(tracker, this._page, true);
        } else if (act === "toggle-all") {
          const anyCollapsed = Object.values(this._collapsedDays).some(Boolean);
          if (anyCollapsed) {
            this._collapsedDays = {};
          } else {
            const next = {};
            for (const t of trips) {
              const d = (t.start_time || "").slice(0, 10);
              if (d) next[d] = true;
            }
            this._collapsedDays = next;
          }
          this._render();
        } else if (act === "close-detail") {
          this._detailCode = null;
          this._mapZoom = null;
          this._render();
        } else if (act === "fit") {
          this._mapZoom = null;
          this._render();
        } else if (act === "zoom-in") {
          const cur = this._mapZoom ?? DEFAULT_ZOOM;
          if (cur < MAX_ZOOM) {
            this._mapZoom = cur + 1;
            this._render();
          }
        } else if (act === "zoom-out") {
          const cur = this._mapZoom ?? DEFAULT_ZOOM;
          if (cur > MIN_ZOOM) {
            this._mapZoom = cur - 1;
            this._render();
          }
        } else if (act === "prev-page") {
          if (this._page > 1 && !this._loadingPage) {
            this._fetchPage(tracker, this._page - 1);
          }
        } else if (act === "next-page") {
          if (this._page < totalPages && !this._loadingPage) {
            this._fetchPage(tracker, this._page + 1);
          }
        }
      });
    });
  }
}

if (!customElements.get(TRIPS_CARD_TAG)) {
  customElements.define(TRIPS_CARD_TAG, HondaSundiroTripsCard);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === TRIPS_CARD_TAG)) {
  window.customCards.push({
    type: TRIPS_CARD_TAG,
    name: "新大洲本田行程轨迹卡片",
    description: "新大洲本田行程卡片（缩略图轨迹/按天分组/7-30-90天及月份筛选/点击回放）",
    preview: true,
  });
}
