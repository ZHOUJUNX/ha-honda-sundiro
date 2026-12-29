"""Device tracker platform for Honda Sundiro."""

from __future__ import annotations

from typing import Any

from homeassistant.components.device_tracker import SourceType, TrackerEntity
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import HondaSundiroConfigEntry
from .api import gcj02_to_wgs84
from .coordinator import HondaSundiroCoordinator
from .entity import HondaSundiroEntity


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HondaSundiroConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up Honda Sundiro device trackers."""
    coordinator = entry.runtime_data
    async_add_entities(
        [HondaSundiroTracker(coordinator, code) for code in coordinator.data]
    )


class HondaSundiroTracker(HondaSundiroEntity, TrackerEntity):
    """GPS location tracker for a Sundiro Honda vehicle."""

    _attr_translation_key = "vehicle_location"
    _attr_icon = "mdi:motorbike"

    def __init__(
        self,
        coordinator: HondaSundiroCoordinator,
        vehicle_code: str,
    ) -> None:
        super().__init__(coordinator, vehicle_code)
        self._attr_unique_id = f"{vehicle_code}_location"

    @property
    def source_type(self) -> SourceType:
        return SourceType.GPS

    def _wgs84(self) -> tuple[float | None, float | None]:
        data = self.vehicle_data
        lat = data.get("vehicleLatitude")
        lon = data.get("vehicleLongitude")
        if lat is None or lon is None:
            return None, None
        try:
            return gcj02_to_wgs84(float(lat), float(lon))
        except (TypeError, ValueError):
            return None, None

    @property
    def latitude(self) -> float | None:
        return self._wgs84()[0]

    @property
    def longitude(self) -> float | None:
        return self._wgs84()[1]

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        data = self.vehicle_data

        def _float_or_none(val: Any) -> float | None:
            if val is None:
                return None
            try:
                return float(val)
            except (TypeError, ValueError):
                return None

        def _tire_bar(val: Any) -> float | None:
            num = _float_or_none(val)
            if num is None or num <= 0:
                return None
            return round(num / 100.0, 2)

        def _ride_minutes(val: Any) -> float | None:
            num = _float_or_none(val)
            if num is None:
                return None
            return round(num * 60.0, 1)

        return {
            "address": (
                data.get("vehiclePosition")
                or data.get("realityEndAddress")
                or data.get("endAddress")
            ),
            "device_time": data.get("deviceTime"),
            "satellites": data.get("satellites"),
            "latitude_gcj": _float_or_none(data.get("vehicleLatitude")),
            "longitude_gcj": _float_or_none(data.get("vehicleLongitude")),
            "vehicle_img": data.get("vehicleImg"),
            "model_name": data.get("vehicleModelName"),
            "fuel_cap": _float_or_none(data.get("fuelCap")),
            "fuel_total_cap": _float_or_none(data.get("fuelTotalCap")),
            "battery_voltage": _float_or_none(data.get("smallBatteryVoltage")),
            "front_tire_pressure": _tire_bar(data.get("frontTirePressure")),
            "rear_tire_pressure": _tire_bar(data.get("rearTirePressure")),
            "gsm_signal": data.get("gsmSignal"),
            "acc": bool(data.get("acc")),
            "starting": bool(data.get("starting")),
            "cycling_mileage": _float_or_none(data.get("cyclingMileage")),
            "duration_ride_min": _ride_minutes(data.get("durationRide")),
            "average_speed": _float_or_none(data.get("averageSpeed")),
            "max_speed": _float_or_none(data.get("maxSpeed")),
            "last_ride_end_time": data.get("realityEndTime") or data.get("endTime"),
            "total_mileage": _float_or_none(data.get("totalMileage")),
            "month_mileage": _float_or_none(data.get("monthMileage")),
            "month_duration_hours": _float_or_none(data.get("monthDurationHours")),
            "travel_total_rows": data.get("travel_total_rows"),
            "travel_history": data.get("travel_history", []),
            "vehicle_code": self._vehicle_code,
            "integration": "honda_sundiro",
        }
