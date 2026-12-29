/**
 * Honda Sundiro Stats Card (新大洲本田 车辆数据 / 行驶数据 卡片)
 * Styled identically to custom:honda-sundiro-trips-card:
 * - Native Light/Dark HA theme support
 * - Header with title + summary
 * - Rounded 2-column grid cells, click any cell to open HA more-info history
 */

const STATS_CARD_TAG = "honda-sundiro-stats-card";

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

function formatUtcEpoch(raw) {
  if (raw === null || raw === undefined || raw === "") return "--";
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return String(raw);
  const ms = n > 1e11 ? n : n * 1000;
  const d = new Date(ms);
  const pad = (x) => String(x).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(
    d.getUTCHours()
  )}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function formatHoursCn(hours) {
  const h = numOrNull(hours);
  if (h === null) return "--";
  const totalMin = Math.round(h * 60);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return hh > 0 ? `${hh}小时${mm}分钟` : `${mm}分钟`;
}

function formatMinutesCn(mins) {
  const m = numOrNull(mins);
  if (m === null) return "--";
  const totalSec = Math.round(m * 60);
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return mm > 0 ? `${mm}分${ss}秒` : `${ss}秒`;
}

class HondaSundiroStatsCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = { mode: "vehicle" };
    this._hass = null;
    this._lastSig = null;
  }

  static getStubConfig() {
    return {
      mode: "vehicle",
    };
  }

  setConfig(config) {
    const mode = config?.mode === "riding" ? "riding" : "vehicle";
    this._config = {
      mode,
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
    return 5;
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

  _deriveEntityId(tracker, domain, suffix) {
    const tid = tracker?.entity_id || "";
    if (!tid.startsWith("device_tracker.")) return tid;
    const base = tid.slice("device_tracker.".length).replace(/_vehicle_location$/, "");
    const candidate = `${domain}.${base}_${suffix}`;
    if (this._hass?.states?.[candidate]) return candidate;
    return tid;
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

  _render() {
    if (!this.shadowRoot) return;
    const isDark = this._isDarkMode();
    const tracker = this._findTrackerEntity();

    if (!tracker) {
      const emptySig = `empty:${this._config.mode}:${isDark}`;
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
    const mode = this._config.mode === "riding" ? "riding" : "vehicle";
    const sig = JSON.stringify([
      isDark,
      mode,
      this._config.title || "",
      tracker.entity_id,
      tracker.last_updated,
      attrs.fuel_cap,
      attrs.battery_voltage,
      attrs.gsm_signal,
      attrs.front_tire_pressure,
      attrs.rear_tire_pressure,
      attrs.acc,
      attrs.starting,
      attrs.satellites,
      attrs.device_time,
      attrs.address,
      attrs.total_mileage,
      attrs.month_mileage,
      attrs.month_duration_hours,
      attrs.travel_total_rows,
      attrs.cycling_mileage,
      attrs.duration_ride_min,
      attrs.average_speed,
      attrs.max_speed,
      attrs.last_ride_end_time,
    ]);
    if (this._lastSig === sig) return;
    this._lastSig = sig;

    let title = this._config.title || (mode === "riding" ? "行驶数据" : "车辆数据");
    let summary = "";
    let items = [];

    if (mode === "vehicle") {
      const fuelCap = numOrNull(attrs.fuel_cap);
      const fuelTot = numOrNull(attrs.fuel_total_cap);
      const fuelPct =
        fuelCap !== null && fuelTot ? Math.round((fuelCap / fuelTot) * 100) : null;
      const volt = numOrNull(attrs.battery_voltage);
      const frontBar = numOrNull(attrs.front_tire_pressure);
      const rearBar = numOrNull(attrs.rear_tire_pressure);
      const gsm = numOrNull(attrs.gsm_signal);
      const sats = numOrNull(attrs.satellites);

      summary = `${fuelPct !== null ? `油量 ${fuelPct}%` : "油量 --"} · ${
        volt !== null ? `${volt.toFixed(1)} V` : "-- V"
      }`;

      items = [
        {
          label: "剩余油量",
          value: fuelPct !== null ? `${fuelPct}%` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "fuel_level"),
        },
        {
          label: "油量格数",
          value: fuelCap !== null ? `${Math.round(fuelCap)} 格` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "fuel_bars"),
        },
        {
          label: "电瓶电压",
          value: volt !== null ? `${volt.toFixed(1)} V` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "battery_voltage"),
        },
        {
          label: "4G 信号",
          value: gsm !== null ? `${Math.round(gsm)} 格` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "4g_signal"),
        },
        {
          label: "前轮胎压",
          value: frontBar !== null ? `${frontBar.toFixed(2)} bar` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "front_tire_pressure"),
        },
        {
          label: "后轮胎压",
          value: rearBar !== null ? `${rearBar.toFixed(2)} bar` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "rear_tire_pressure"),
        },
        {
          label: "ACC 通电",
          value: attrs.acc ? "开启" : "关闭",
          accent: attrs.acc ? "ok" : "",
          entity: this._deriveEntityId(tracker, "binary_sensor", "acc_power"),
        },
        {
          label: "启动状态",
          value: attrs.starting ? "运行中" : "未在运行",
          accent: attrs.starting ? "ok" : "",
          entity: this._deriveEntityId(tracker, "binary_sensor", "engine_running"),
        },
        {
          label: "GPS 卫星数",
          value: sats !== null ? `${Math.round(sats)} 颗` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "gps_satellites"),
        },
        {
          label: "最后定位时间",
          value: formatUtcEpoch(attrs.device_time),
          entity: this._deriveEntityId(tracker, "sensor", "last_report_time"),
        },
        {
          label: "停放位置",
          value: attrs.address || "--",
          full: true,
          small: true,
          entity: this._deriveEntityId(tracker, "sensor", "parked_address"),
        },
      ];
    } else {
      const totalKm = numOrNull(attrs.total_mileage);
      const monthKm = numOrNull(attrs.month_mileage);
      const tripCnt = numOrNull(attrs.travel_total_rows);
      const lastKm = numOrNull(attrs.cycling_mileage);
      const avgSpd = numOrNull(attrs.average_speed);
      const maxSpd = numOrNull(attrs.max_speed);

      summary = `${totalKm !== null ? `总里程 ${totalKm.toFixed(1)} km` : "总里程 --"} · ${
        tripCnt !== null ? `近 90 天 ${Math.round(tripCnt)} 次` : ""
      }`;

      items = [
        {
          label: "总里程",
          value: totalKm !== null ? `${totalKm.toFixed(1)} km` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "total_mileage"),
        },
        {
          label: "近 30 天里程",
          value: monthKm !== null ? `${monthKm.toFixed(1)} km` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "30_day_mileage"),
        },
        {
          label: "近 30 天骑行时长",
          value: formatHoursCn(attrs.month_duration_hours),
          entity: this._deriveEntityId(tracker, "sensor", "30_day_ride_duration"),
        },
        {
          label: "近 90 天骑行次数",
          value: tripCnt !== null ? `${Math.round(tripCnt)} 次` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "90_day_trip_count"),
        },
        {
          label: "最近骑行里程",
          value: lastKm !== null ? `${lastKm.toFixed(1)} km` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "last_ride_distance"),
        },
        {
          label: "最近骑行时长",
          value: formatMinutesCn(attrs.duration_ride_min),
          entity: this._deriveEntityId(tracker, "sensor", "last_ride_duration"),
        },
        {
          label: "最近骑行均速",
          value: avgSpd !== null ? `${avgSpd.toFixed(1)} km/h` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "last_ride_avg_speed"),
        },
        {
          label: "最近骑行极速",
          value: maxSpd !== null ? `${maxSpd.toFixed(1)} km/h` : "--",
          entity: this._deriveEntityId(tracker, "sensor", "last_ride_max_speed"),
        },
        {
          label: "最后骑行时间",
          value: attrs.last_ride_end_time || "--",
          full: true,
          entity: this._deriveEntityId(tracker, "sensor", "last_ride_time"),
        },
      ];
    }

    const cellsHtml = items
      .map(
        (it, idx) => `
        <div class="stat-cell ${it.full ? "full" : ""}" data-idx="${idx}">
          <div class="stat-label">${esc(it.label)}</div>
          <div class="stat-val ${it.small ? "small" : ""} ${it.accent || ""}">${esc(
            it.value
          )}</div>
        </div>
      `
      )
      .join("");

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          --hs-bg: var(--ha-card-background, var(--card-background-color, ${
            isDark ? "#1c1c1e" : "#ffffff"
          }));
          --hs-text: var(--primary-text-color, ${isDark ? "#f8fafc" : "#0f172a"});
          --hs-muted: var(--secondary-text-color, ${isDark ? "#94a3b8" : "#64748b"});
          --hs-border: var(--divider-color, ${
            isDark ? "rgba(255, 255, 255, 0.10)" : "rgba(15, 23, 42, 0.08)"
          });
          --hs-panel: ${
            isDark ? "rgba(255, 255, 255, 0.04)" : "rgba(15, 23, 42, 0.035)"
          };
        }
        ha-card {
          border-radius: var(--ha-card-border-radius, 16px);
          padding: 16px;
          background: var(--hs-bg);
          color: var(--hs-text);
          font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
          border: 1px solid var(--hs-border);
          box-shadow: var(--ha-card-box-shadow, none);
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding-bottom: 12px;
          border-bottom: 1px solid var(--hs-border);
          margin-bottom: 12px;
        }
        .head-left {
          display: flex;
          align-items: baseline;
          gap: 10px;
          min-width: 0;
        }
        .head-title { font-size: 17px; font-weight: 700; color: var(--hs-text); }
        .head-sum {
          font-size: 12.5px;
          color: var(--hs-muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .stat-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
        }
        .stat-cell {
          border: 1px solid var(--hs-border);
          border-radius: 12px;
          background: var(--hs-panel);
          padding: 10px 12px;
          cursor: pointer;
          transition: border-color 0.15s ease;
          min-width: 0;
        }
        .stat-cell:hover { border-color: #3b82f6; }
        .stat-cell.full { grid-column: 1 / -1; }
        .stat-label {
          font-size: 11.5px;
          color: var(--hs-muted);
          margin-bottom: 4px;
        }
        .stat-val {
          font-size: 15px;
          font-weight: 700;
          color: var(--hs-text);
          line-height: 1.3;
          word-break: break-word;
        }
        .stat-val.small {
          font-size: 12.5px;
          font-weight: 600;
          line-height: 1.45;
        }
        .stat-val.ok {
          color: ${isDark ? "#86efac" : "#15803d"};
        }
      </style>

      <ha-card>
        <div class="header">
          <div class="head-left">
            <span class="head-title">${esc(title)}</span>
            <span class="head-sum">${esc(summary)}</span>
          </div>
        </div>
        <div class="stat-grid">
          ${cellsHtml}
        </div>
      </ha-card>
    `;

    this.shadowRoot.querySelectorAll("[data-idx]").forEach((el) => {
      el.addEventListener("click", () => {
        const idx = Number(el.getAttribute("data-idx"));
        const target = items[idx];
        if (target?.entity) {
          this._openMoreInfo(target.entity);
        }
      });
    });
  }
}

if (!customElements.get(STATS_CARD_TAG)) {
  customElements.define(STATS_CARD_TAG, HondaSundiroStatsCard);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === STATS_CARD_TAG)) {
  window.customCards.push({
    type: STATS_CARD_TAG,
    name: "新大洲本田数据卡片（车辆/行驶）",
    description: "与行程卡片同风格的车辆数据 / 行驶数据分组卡片",
    preview: true,
  });
}
