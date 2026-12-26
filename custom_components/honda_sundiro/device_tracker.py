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
        return {
            "address": data.get("vehiclePosition") or data.get("realityEndAddress"),
            "device_time": data.get("deviceTime"),
            "satellites": data.get("satellites"),
        }
