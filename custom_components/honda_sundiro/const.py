"""Constants for the Honda Sundiro integration."""

from __future__ import annotations

DOMAIN = "honda_sundiro"
VERSION = "0.3.0"
FRONTEND_ASSET_VER = "0.3.0.1"
FRONTEND_URL_BASE = "/honda-sundiro-card"
BASE_URL = "https://crmlot-app.honda-sundiro.com"

DEFAULT_AREA_CODE = "86"
DEFAULT_SCAN_INTERVAL = 300
MIN_SCAN_INTERVAL = 60
MAX_SCAN_INTERVAL = 3600

CONF_PHONE = "phone"
CONF_AREA_CODE = "area_code"
CONF_TOKEN = "token"
CONF_USER_CODE = "user_code"
CONF_VEHICLES = "vehicles"
CONF_VEHICLE_CODE = "vehicle_code"
CONF_SCAN_INTERVAL = "scan_interval"

PLATFORMS = ["sensor", "binary_sensor", "device_tracker", "image"]

DEFAULT_HEADERS = {
    "user-agent": "Dart/3.5 (dart:io)",
    "language": "zh_CN",
    "apptype": "1",
    "content-type": "application/json",
}
