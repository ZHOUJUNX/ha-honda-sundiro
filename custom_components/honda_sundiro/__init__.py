"""The Honda Sundiro integration."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import HondaSundiroApi, HondaSundiroAuthError, HondaSundiroError
from .const import (
    CONF_TOKEN,
    DOMAIN,
    FRONTEND_ASSET_VER,
    FRONTEND_URL_BASE,
    PLATFORMS,
)
from .coordinator import HondaSundiroCoordinator

HondaSundiroConfigEntry = ConfigEntry[HondaSundiroCoordinator]


@websocket_api.websocket_command(
    {
        vol.Required("type"): "honda_sundiro/get_travel_history",
        vol.Required("vehicle_code"): str,
        vol.Optional("page_num", default=1): vol.All(
            vol.Coerce(int), vol.Range(min=1, max=200)
        ),
        vol.Optional("page_size", default=10): vol.All(
            vol.Coerce(int), vol.Range(min=1, max=20)
        ),
        vol.Optional("days", default=90): vol.All(
            vol.Coerce(int), vol.Range(min=1, max=365)
        ),
        vol.Optional("start_ms"): vol.Coerce(int),
        vol.Optional("end_ms"): vol.Coerce(int),
    }
)
@websocket_api.async_response
async def _ws_get_travel_history(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Fetch a page of riding trip history on demand for the Lovelace card."""
    vehicle_code: str = msg["vehicle_code"]
    page_num: int = msg["page_num"]
    page_size: int = msg["page_size"]
    days: int = msg["days"]
    start_ms: int | None = msg.get("start_ms")
    end_ms: int | None = msg.get("end_ms")

    coordinators: dict[str, HondaSundiroCoordinator] = hass.data.get(
        DOMAIN, {}
    ).get("coordinators", {})
    target: HondaSundiroCoordinator | None = None
    for coord in coordinators.values():
        if coord.data and vehicle_code in coord.data:
            target = coord
            break

    if target is None:
        connection.send_error(msg["id"], "not_found", "Vehicle not found")
        return

    try:
        data = await target.api.get_travel_history(
            vehicle_code,
            page_num=page_num,
            page_size=page_size,
            days=days,
            start_ms=start_ms,
            end_ms=end_ms,
        )
    except HondaSundiroAuthError as err:
        target.entry.async_start_reauth(hass)
        connection.send_error(msg["id"], "auth_failed", str(err))
        return
    except HondaSundiroError as err:
        connection.send_error(msg["id"], "api_error", str(err))
        return

    rows = target._normalize_travel_rows(data.get("rows"), limit=page_size)
    try:
        total_rows = int(data.get("totalRows") or 0)
    except (TypeError, ValueError):
        total_rows = len(rows)
    try:
        total_pages = int(data.get("totalPages") or 0)
    except (TypeError, ValueError):
        total_pages = 0
    if total_pages <= 0 and total_rows > 0:
        total_pages = (total_rows + page_size - 1) // page_size

    connection.send_result(
        msg["id"],
        {
            "total_rows": total_rows,
            "page_num": page_num,
            "page_size": page_size,
            "total_pages": total_pages,
            "rows": rows,
        },
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): "honda_sundiro/get_travel_gps",
        vol.Required("vehicle_code"): str,
        vol.Required("travel_code"): str,
    }
)
@websocket_api.async_response
async def _ws_get_travel_gps(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Fetch GPS trajectory points for a specific trip."""
    vehicle_code: str = msg["vehicle_code"]
    travel_code: str = msg["travel_code"]

    coordinators: dict[str, HondaSundiroCoordinator] = hass.data.get(
        DOMAIN, {}
    ).get("coordinators", {})
    target: HondaSundiroCoordinator | None = None
    for coord in coordinators.values():
        if coord.data and vehicle_code in coord.data:
            target = coord
            break

    if target is None:
        connection.send_error(msg["id"], "not_found", "Vehicle not found")
        return

    try:
        data = await target.api.get_travel_gps(travel_code)
    except HondaSundiroAuthError as err:
        target.entry.async_start_reauth(hass)
        connection.send_error(msg["id"], "auth_failed", str(err))
        return
    except HondaSundiroError as err:
        connection.send_error(msg["id"], "api_error", str(err))
        return

    raw_points = data.get("points") if isinstance(data, dict) else []
    points: list[list[float]] = []
    if isinstance(raw_points, list):
        for pt in raw_points:
            if not isinstance(pt, dict):
                continue
            lat = pt.get("latitude")
            lon = pt.get("longitude")
            if lat is None or lon is None:
                continue
            try:
                lat_f = float(lat)
                lon_f = float(lon)
                spd_kmh = round(float(pt.get("speed") or 0.0) * 3.6, 1)
            except (TypeError, ValueError):
                continue
            points.append([lat_f, lon_f, spd_kmh])

    connection.send_result(
        msg["id"],
        {
            "travel_code": travel_code,
            "point_count": len(points),
            "points": points,
        },
    )


async def _async_register_frontend(hass: HomeAssistant) -> None:
    """Register the bundled Lovelace card static path and JS module once."""
    domain_data = hass.data.setdefault(DOMAIN, {})
    if not domain_data.get("ws_registered"):
        websocket_api.async_register_command(hass, _ws_get_travel_history)
        websocket_api.async_register_command(hass, _ws_get_travel_gps)
        domain_data["ws_registered"] = True

    if domain_data.get("frontend_registered"):
        return

    frontend_dir = Path(__file__).parent / "frontend"
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(
                FRONTEND_URL_BASE,
                str(frontend_dir),
                cache_headers=False,
            )
        ]
    )
    add_extra_js_url(
        hass, f"{FRONTEND_URL_BASE}/honda-sundiro-card.js?v={FRONTEND_ASSET_VER}"
    )
    add_extra_js_url(
        hass, f"{FRONTEND_URL_BASE}/honda-sundiro-trips-card.js?v={FRONTEND_ASSET_VER}"
    )
    add_extra_js_url(
        hass, f"{FRONTEND_URL_BASE}/honda-sundiro-stats-card.js?v={FRONTEND_ASSET_VER}"
    )
    domain_data["frontend_registered"] = True


async def async_setup_entry(
    hass: HomeAssistant, entry: HondaSundiroConfigEntry
) -> bool:
    """Set up Honda Sundiro from a config entry."""
    await _async_register_frontend(hass)

    session = async_get_clientsession(hass)
    api = HondaSundiroApi(session, token=entry.data.get(CONF_TOKEN))
    coordinator = HondaSundiroCoordinator(hass, entry, api)
    await coordinator.async_config_entry_first_refresh()

    hass.data.setdefault(DOMAIN, {}).setdefault("coordinators", {})[
        entry.entry_id
    ] = coordinator
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_async_update_listener))
    return True


async def _async_update_listener(
    hass: HomeAssistant, entry: HondaSundiroConfigEntry
) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(
    hass: HomeAssistant, entry: HondaSundiroConfigEntry
) -> bool:
    """Unload a config entry."""
    unloaded = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unloaded:
        hass.data.get(DOMAIN, {}).get("coordinators", {}).pop(entry.entry_id, None)
    return unloaded
