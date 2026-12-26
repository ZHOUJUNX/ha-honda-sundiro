"""Read-only binary sensor platform for Honda Sundiro."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from homeassistant.components.binary_sensor import (
    BinarySensorDeviceClass,
    BinarySensorEntity,
    BinarySensorEntityDescription,
)
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import HondaSundiroConfigEntry
from .coordinator import HondaSundiroCoordinator
from .entity import HondaSundiroEntity


@dataclass(frozen=True, kw_only=True)
class HondaSundiroBinaryDescription(BinarySensorEntityDescription):
    """Describe a Honda Sundiro binary sensor."""

    value_fn: Callable[[dict[str, Any]], bool | None]


BINARY_SENSORS: tuple[HondaSundiroBinaryDescription, ...] = (
    HondaSundiroBinaryDescription(
        key="acc",
        translation_key="acc",
        device_class=BinarySensorDeviceClass.POWER,
        icon="mdi:key-variant",
        value_fn=lambda d: None if d.get("acc") is None else bool(int(d["acc"]) == 1),
    ),
    HondaSundiroBinaryDescription(
        key="starting",
        translation_key="starting",
        device_class=BinarySensorDeviceClass.RUNNING,
        icon="mdi:engine",
        value_fn=lambda d: None if d.get("starting") is None else bool(d["starting"]),
    ),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HondaSundiroConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up Honda Sundiro binary sensors."""
    coordinator = entry.runtime_data
    entities: list[HondaSundiroBinarySensor] = [
        HondaSundiroBinarySensor(coordinator, vehicle_code, desc)
        for vehicle_code in coordinator.data
        for desc in BINARY_SENSORS
    ]
    async_add_entities(entities)


class HondaSundiroBinarySensor(HondaSundiroEntity, BinarySensorEntity):
    """Representation of a Honda Sundiro binary sensor."""

    entity_description: HondaSundiroBinaryDescription

    def __init__(
        self,
        coordinator: HondaSundiroCoordinator,
        vehicle_code: str,
        description: HondaSundiroBinaryDescription,
    ) -> None:
        super().__init__(coordinator, vehicle_code)
        self.entity_description = description
        self._attr_unique_id = f"{vehicle_code}_{description.key}"

    @property
    def is_on(self) -> bool | None:
        return self.entity_description.value_fn(self.vehicle_data)
