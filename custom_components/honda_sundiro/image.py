"""Image platform for Honda Sundiro vehicle appearance."""

from __future__ import annotations

from homeassistant.components.image import ImageEntity
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.util import dt as dt_util

from . import HondaSundiroConfigEntry
from .coordinator import HondaSundiroCoordinator
from .entity import HondaSundiroEntity


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HondaSundiroConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up Honda Sundiro vehicle image entities."""
    coordinator = entry.runtime_data
    async_add_entities(
        [HondaSundiroVehicleImage(hass, coordinator, code) for code in coordinator.data]
    )


class HondaSundiroVehicleImage(HondaSundiroEntity, ImageEntity):
    """Official vehicle appearance PNG fetched dynamically from vehicleImg."""

    _attr_translation_key = "vehicle_image"
    _attr_content_type = "image/png"

    def __init__(
        self,
        hass: HomeAssistant,
        coordinator: HondaSundiroCoordinator,
        vehicle_code: str,
    ) -> None:
        HondaSundiroEntity.__init__(self, coordinator, vehicle_code)
        ImageEntity.__init__(self, hass)
        self._attr_unique_id = f"{vehicle_code}_vehicle_image"
        self._attr_image_url = None
        self._sync_image_url()

    def _sync_image_url(self) -> None:
        url = self.vehicle_data.get("vehicleImg") or None
        if url != self._attr_image_url:
            self._attr_image_url = url
            self._attr_image_last_updated = dt_util.utcnow() if url else None

    @callback
    def _handle_coordinator_update(self) -> None:
        self._sync_image_url()
        super()._handle_coordinator_update()
