"""Read-only sensor platform for Honda Sundiro."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
    SensorStateClass,
)
from homeassistant.const import (
    PERCENTAGE,
    UnitOfElectricPotential,
    UnitOfLength,
    UnitOfPressure,
    UnitOfSpeed,
    UnitOfTime,
)
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from . import HondaSundiroConfigEntry
from .coordinator import HondaSundiroCoordinator
from .entity import HondaSundiroEntity


def _fuel_percent(data: dict[str, Any]) -> float | None:
    cap = data.get("fuelCap")
    total = data.get("fuelTotalCap")
    if cap is None or not total:
        return None
    try:
        return round(float(cap) / float(total) * 100, 0)
    except (TypeError, ValueError, ZeroDivisionError):
        return None


def _tire_bar(data: dict[str, Any], key: str) -> float | None:
    val = data.get(key)
    if val is None:
        return None
    try:
        num = float(val)
    except (TypeError, ValueError):
        return None
    if num <= 0:
        return None
    return round(num / 100.0, 2)


def _ride_minutes(data: dict[str, Any]) -> float | None:
    val = data.get("durationRide")
    if val is None:
        return None
    try:
        return round(float(val) * 60.0, 1)
    except (TypeError, ValueError):
        return None


@dataclass(frozen=True, kw_only=True)
class HondaSundiroSensorDescription(SensorEntityDescription):
    """Describe a Honda Sundiro sensor."""

    value_fn: Callable[[dict[str, Any]], Any]


SENSORS: tuple[HondaSundiroSensorDescription, ...] = (
    HondaSundiroSensorDescription(
        key="battery_voltage",
        translation_key="battery_voltage",
        device_class=SensorDeviceClass.VOLTAGE,
        native_unit_of_measurement=UnitOfElectricPotential.VOLT,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=1,
        icon="mdi:car-battery",
        value_fn=lambda d: d.get("smallBatteryVoltage"),
    ),
    HondaSundiroSensorDescription(
        key="fuel_percent",
        translation_key="fuel_percent",
        native_unit_of_measurement=PERCENTAGE,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=0,
        icon="mdi:gas-station",
        value_fn=_fuel_percent,
    ),
    HondaSundiroSensorDescription(
        key="fuel_bars",
        translation_key="fuel_bars",
        native_unit_of_measurement="格",
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=0,
        icon="mdi:fuel",
        value_fn=lambda d: d.get("fuelCap"),
    ),
    HondaSundiroSensorDescription(
        key="front_tire_pressure",
        translation_key="front_tire_pressure",
        device_class=SensorDeviceClass.PRESSURE,
        native_unit_of_measurement=UnitOfPressure.BAR,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=2,
        icon="mdi:car-tire-alert",
        value_fn=lambda d: _tire_bar(d, "frontTirePressure"),
    ),
    HondaSundiroSensorDescription(
        key="rear_tire_pressure",
        translation_key="rear_tire_pressure",
        device_class=SensorDeviceClass.PRESSURE,
        native_unit_of_measurement=UnitOfPressure.BAR,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=2,
        icon="mdi:car-tire-alert",
        value_fn=lambda d: _tire_bar(d, "rearTirePressure"),
    ),
    HondaSundiroSensorDescription(
        key="gsm_signal",
        translation_key="gsm_signal",
        native_unit_of_measurement="格",
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=0,
        icon="mdi:signal-cellular-3",
        value_fn=lambda d: d.get("gsmSignal"),
    ),
    HondaSundiroSensorDescription(
        key="last_ride_distance",
        translation_key="last_ride_distance",
        device_class=SensorDeviceClass.DISTANCE,
        native_unit_of_measurement=UnitOfLength.KILOMETERS,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=1,
        icon="mdi:map-marker-distance",
        value_fn=lambda d: d.get("cyclingMileage"),
    ),
    HondaSundiroSensorDescription(
        key="last_ride_avg_speed",
        translation_key="last_ride_avg_speed",
        device_class=SensorDeviceClass.SPEED,
        native_unit_of_measurement=UnitOfSpeed.KILOMETERS_PER_HOUR,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=1,
        icon="mdi:speedometer-medium",
        value_fn=lambda d: d.get("averageSpeed"),
    ),
    HondaSundiroSensorDescription(
        key="last_ride_max_speed",
        translation_key="last_ride_max_speed",
        device_class=SensorDeviceClass.SPEED,
        native_unit_of_measurement=UnitOfSpeed.KILOMETERS_PER_HOUR,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=1,
        icon="mdi:speedometer",
        value_fn=lambda d: d.get("maxSpeed"),
    ),
    HondaSundiroSensorDescription(
        key="last_ride_duration",
        translation_key="last_ride_duration",
        device_class=SensorDeviceClass.DURATION,
        native_unit_of_measurement=UnitOfTime.MINUTES,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=1,
        icon="mdi:timer-outline",
        value_fn=_ride_minutes,
    ),
    HondaSundiroSensorDescription(
        key="parked_address",
        translation_key="parked_address",
        icon="mdi:map-marker",
        value_fn=lambda d: (
            d.get("vehiclePosition")
            or d.get("realityEndAddress")
            or d.get("endAddress")
        ),
    ),
    HondaSundiroSensorDescription(
        key="last_ride_end_time",
        translation_key="last_ride_end_time",
        icon="mdi:clock-outline",
        value_fn=lambda d: d.get("realityEndTime") or d.get("endTime"),
    ),
    HondaSundiroSensorDescription(
        key="total_mileage",
        translation_key="total_mileage",
        device_class=SensorDeviceClass.DISTANCE,
        native_unit_of_measurement=UnitOfLength.KILOMETERS,
        state_class=SensorStateClass.TOTAL_INCREASING,
        suggested_display_precision=1,
        icon="mdi:counter",
        value_fn=lambda d: d.get("totalMileage"),
    ),
    HondaSundiroSensorDescription(
        key="month_mileage",
        translation_key="month_mileage",
        device_class=SensorDeviceClass.DISTANCE,
        native_unit_of_measurement=UnitOfLength.KILOMETERS,
        state_class=SensorStateClass.MEASUREMENT,
        suggested_display_precision=1,
        icon="mdi:map-marker-path",
        value_fn=lambda d: (
            round(float(d["monthMileage"]), 1)
            if d.get("monthMileage") is not None
            else None
        ),
    ),
)


async def async_setup_entry(
    hass: HomeAssistant,
    entry: HondaSundiroConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up Honda Sundiro sensors."""
    coordinator = entry.runtime_data
    entities: list[HondaSundiroSensor] = [
        HondaSundiroSensor(coordinator, vehicle_code, desc)
        for vehicle_code in coordinator.data
        for desc in SENSORS
    ]
    async_add_entities(entities)


class HondaSundiroSensor(HondaSundiroEntity, SensorEntity):
    """Representation of a Honda Sundiro read-only sensor."""

    entity_description: HondaSundiroSensorDescription

    def __init__(
        self,
        coordinator: HondaSundiroCoordinator,
        vehicle_code: str,
        description: HondaSundiroSensorDescription,
    ) -> None:
        super().__init__(coordinator, vehicle_code)
        self.entity_description = description
        self._attr_unique_id = f"{vehicle_code}_{description.key}"

    @property
    def native_value(self) -> Any:
        return self.entity_description.value_fn(self.vehicle_data)
