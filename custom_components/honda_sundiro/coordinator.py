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
                    "satellites",
                ):
                    if gps_data.get(key) not in (None, ""):
                        merged[key] = gps_data[key]

            travel_data: dict[str, Any] = {}
            try:
                travel_data = await self.api.get_travel_history(
                    code, page_num=1, page_size=10, days=90
                )
            except HondaSundiroAuthError as err:
                raise ConfigEntryAuthFailed(str(err)) from err
            except HondaSundiroApiError as err:
                _LOGGER.warning(
                    "Failed to fetch travel history for %s: %s", code, err
                )

            merged["travel_history"] = self._normalize_travel_rows(
                travel_data.get("rows")
            )
            total_rows = travel_data.get("totalRows")
            try:
                merged["travel_total_rows"] = (
                    int(total_rows) if total_rows is not None else None
                )
            except (TypeError, ValueError):
                merged["travel_total_rows"] = None

            riding_info: dict[str, Any] = {}
            try:
                riding_info = await self.api.get_riding_info(code, days=30)
            except HondaSundiroAuthError as err:
                raise ConfigEntryAuthFailed(str(err)) from err
            except HondaSundiroApiError as err:
                _LOGGER.warning(
                    "Failed to fetch riding info for %s: %s", code, err
                )

            if riding_info:
                merged["totalMileage"] = riding_info.get("totalMileage")
                merged["monthMileage"] = riding_info.get("accumulatedMileage")
                merged["monthDurationHours"] = riding_info.get("cumulativeDuration")

            result[code] = merged

        return result

    @staticmethod
    def _normalize_travel_rows(rows: Any, limit: int = 10) -> list[dict[str, Any]]:
        """Normalize raw /app/api/travel/v1/page rows into compact dicts."""
        if not isinstance(rows, list):
            return []
        trips: list[dict[str, Any]] = []
        for row in rows[:limit]:
            if not isinstance(row, dict):
                continue
            driver_hours = row.get("driverTime")
            duration_min: float | None = None
            if driver_hours is not None:
                try:
                    duration_min = round(float(driver_hours) * 60.0, 0)
                except (TypeError, ValueError):
                    duration_min = None
            accel_raw = row.get("accelerateTimes")
            try:
                accel_times = int(accel_raw) if accel_raw is not None else 0
            except (TypeError, ValueError):
                accel_times = 0
            trips.append(
                {
                    "travel_code": row.get("travelCode"),
                    "start_time": row.get("startTime"),
                    "end_time": row.get("realityEndTime") or row.get("endTime"),
                    "start_address": row.get("startAddress"),
                    "end_address": row.get("realityEndAddress")
                    or row.get("endAddress"),
                    "mileage": row.get("mileage"),
                    "duration_min": duration_min,
                    "avg_speed": row.get("avgSpeed"),
                    "max_speed": row.get("maxSpeed"),
                    "accelerate_times": accel_times,
                }
            )
        return trips
