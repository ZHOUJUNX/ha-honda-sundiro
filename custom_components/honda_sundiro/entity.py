"""Base entity for Honda Sundiro."""

from __future__ import annotations

from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import HondaSundiroCoordinator


class HondaSundiroEntity(CoordinatorEntity[HondaSundiroCoordinator]):
    """Shared base entity linking all sensors/trackers to the vehicle device."""

    _attr_has_entity_name = True

    def __init__(
        self,
        coordinator: HondaSundiroCoordinator,
        vehicle_code: str,
    ) -> None:
        super().__init__(coordinator)
        self._vehicle_code = vehicle_code

    @property
    def vehicle_data(self) -> dict:
        """Return latest coordinator payload for this vehicle."""
        return (self.coordinator.data or {}).get(self._vehicle_code, {})

    @property
    def device_info(self) -> DeviceInfo:
        """Return device metadata shown in Home Assistant device registry."""
        data = self.vehicle_data
        model = data.get("vehicleModelName") or "Honda Sundiro"
        nick = data.get("vehicleNick")
        plate = data.get("vehicleNumber")
        if nick and nick not in (".", ""):
            name = nick
        elif plate:
            name = f"{model} ({plate})"
        else:
            name = f"{model} {self._vehicle_code[:6]}"

        return DeviceInfo(
            identifiers={(DOMAIN, self._vehicle_code)},
            manufacturer="新大洲本田 (Sundiro Honda)",
            model=model,
            name=name,
        )
