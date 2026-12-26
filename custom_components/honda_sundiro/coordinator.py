"""DataUpdateCoordinator for Honda Sundiro vehicles."""

from __future__ import annotations

from datetime import timedelta
import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import (
    HondaSundiroApi,
    HondaSundiroApiError,
    HondaSundiroAuthError,
)
from .const import CONF_SCAN_INTERVAL, CONF_VEHICLES, DEFAULT_SCAN_INTERVAL, DOMAIN

_LOGGER = logging.getLogger(__name__)


class HondaSundiroCoordinator(DataUpdateCoordinator[dict[str, dict[str, Any]]]):
    """Coordinator that polls read-only vehicle telemetry."""

    def __init__(
        self,
        hass: HomeAssistant,
        entry: ConfigEntry,
        api: HondaSundiroApi,
    ) -> None:
        self.api = api
        self.entry = entry
        scan_seconds = int(
            entry.options.get(
                CONF_SCAN_INTERVAL,
                entry.data.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL),
            )
        )
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=DOMAIN,
            update_interval=timedelta(seconds=scan_seconds),
        )

    async def _async_update_data(self) -> dict[str, dict[str, Any]]:
        vehicles = self.entry.data.get(CONF_VEHICLES, [])
        result: dict[str, dict[str, Any]] = {}

        for veh in vehicles:
            code = veh.get("vehicleCode") if isinstance(veh, dict) else str(veh)
            if not code:
                continue
            try:
                home_data = await self.api.get_home_vehicle(code)
                gps_data = await self.api.get_last_gps(code)
            except HondaSundiroAuthError as err:
                raise ConfigEntryAuthFailed(str(err)) from err
            except HondaSundiroApiError as err:
                raise UpdateFailed(str(err)) from err

            merged = dict(home_data)
            if gps_data:
                for key in (
                    "vehicleLongitude",
                    "vehicleLatitude",
                    "vehiclePosition",
                    "deviceTime",
                ):
                    if gps_data.get(key) not in (None, ""):
                        merged[key] = gps_data[key]
            result[code] = merged

        return result
