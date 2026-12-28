"""Async API client for Sundiro Honda cloud endpoints."""

from __future__ import annotations

import math
import time
from typing import Any
from urllib.parse import quote

import aiohttp

from .const import BASE_URL, DEFAULT_AREA_CODE, DEFAULT_HEADERS

_PI = math.pi
_A = 6378245.0
_EE = 0.00669342162296594323


class HondaSundiroError(Exception):
    """Base exception for Sundiro Honda API errors."""


class HondaSundiroAuthError(HondaSundiroError):
    """Raised when the token is invalid, expired, or kicked by another login."""


class HondaSundiroApiError(HondaSundiroError):
    """Raised when the API returns a non-200 error or malformed payload."""


def _out_of_china(lat: float, lon: float) -> bool:
    return not (72.004 <= lon <= 137.8347 and 0.8293 <= lat <= 55.8271)


def _transform_lat(x: float, y: float) -> float:
    ret = (
        -100.0
        + 2.0 * x
        + 3.0 * y
        + 0.2 * y * y
        + 0.1 * x * y
        + 0.2 * math.sqrt(abs(x))
    )
    ret += (20.0 * math.sin(6.0 * x * _PI) + 20.0 * math.sin(2.0 * x * _PI)) * 2.0 / 3.0
    ret += (20.0 * math.sin(y * _PI) + 40.0 * math.sin(y / 3.0 * _PI)) * 2.0 / 3.0
    ret += (160.0 * math.sin(y / 12.0 * _PI) + 320 * math.sin(y * _PI / 30.0)) * 2.0 / 3.0
    return ret


def _transform_lon(x: float, y: float) -> float:
    ret = (
        300.0
        + x
        + 2.0 * y
        + 0.1 * x * x
        + 0.1 * x * y
        + 0.1 * math.sqrt(abs(x))
    )
    ret += (20.0 * math.sin(6.0 * x * _PI) + 20.0 * math.sin(2.0 * x * _PI)) * 2.0 / 3.0
    ret += (20.0 * math.sin(x * _PI) + 40.0 * math.sin(x / 3.0 * _PI)) * 2.0 / 3.0
    ret += (150.0 * math.sin(x / 12.0 * _PI) + 300.0 * math.sin(x / 30.0 * _PI)) * 2.0 / 3.0
    return ret


def gcj02_to_wgs84(lat: float, lon: float) -> tuple[float, float]:
    """Convert GCJ-02 coordinates (Amap) to WGS-84 coordinates (Home Assistant)."""
    if _out_of_china(lat, lon):
        return lat, lon
    d_lat = _transform_lat(lon - 105.0, lat - 35.0)
    d_lon = _transform_lon(lon - 105.0, lat - 35.0)
    rad_lat = lat / 180.0 * _PI
    magic = math.sin(rad_lat)
    magic = 1 - _EE * magic * magic
    sqrt_magic = math.sqrt(magic)
    d_lat = (d_lat * 180.0) / ((_A * (1 - _EE)) / (magic * sqrt_magic) * _PI)
    d_lon = (d_lon * 180.0) / (_A / sqrt_magic * math.cos(rad_lat) * _PI)
    mg_lat = lat + d_lat
    mg_lon = lon + d_lon
    return round(lat * 2 - mg_lat, 6), round(lon * 2 - mg_lon, 6)


class HondaSundiroApi:
    """Read-only async client for crmlot-app.honda-sundiro.com."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        token: str | None = None,
    ) -> None:
        self._session = session
        self._token = token

    def set_token(self, token: str | None) -> None:
        """Update bearer token for subsequent authenticated requests."""
        self._token = token

    async def _request(
        self,
        method: str,
        path: str,
        *,
        json_body: dict[str, Any] | None = None,
        authenticated: bool = True,
    ) -> Any:
        url = f"{BASE_URL}{path}"
        headers = dict(DEFAULT_HEADERS)
        if authenticated:
            if not self._token:
                raise HondaSundiroAuthError("Missing bearer token")
            headers["authorization"] = f"Bearer {self._token}"

        try:
            async with self._session.request(
                method,
                url,
                headers=headers,
                json=json_body,
                timeout=aiohttp.ClientTimeout(total=15),
            ) as resp:
                if resp.status == 401:
                    raise HondaSundiroAuthError("HTTP 401 Unauthorized")
                resp.raise_for_status()
                payload = await resp.json(content_type=None)
        except HondaSundiroError:
            raise
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            raise HondaSundiroApiError(f"Request failed for {path}: {err}") from err

        if not isinstance(payload, dict):
            raise HondaSundiroApiError(f"Unexpected response type for {path}")

        code = payload.get("code")
        if code == 401:
            raise HondaSundiroAuthError(payload.get("msg") or "Session expired")
        if code != 200:
            raise HondaSundiroApiError(payload.get("msg") or f"API error code {code}")

        return payload.get("data")

    async def send_sms_code(
        self, phone: str, area_code: str = DEFAULT_AREA_CODE
    ) -> Any:
        """Trigger SMS verification code to the user's phone."""
        return await self._request(
            "POST",
            "/app/smsRegisterCode",
            json_body={"areaCode": area_code, "phone": phone, "type": 1},
            authenticated=False,
        )

    async def login_by_phone(
        self, phone: str, code: str, area_code: str = DEFAULT_AREA_CODE
    ) -> dict[str, Any]:
        """Log in with phone number and SMS OTP, returning token and user info."""
        data = await self._request(
            "POST",
            "/app/loginByPhone",
            json_body={"areaCode": area_code, "phoneNumber": phone, "code": code},
            authenticated=False,
        )
        if not isinstance(data, dict) or not data.get("token"):
            raise HondaSundiroApiError("Login response missing token")
        self._token = data["token"]
        return data

    async def get_garage(self) -> list[dict[str, Any]]:
        """Return list of vehicle dicts bound or shared to the account."""
        data = await self._request("GET", "/app/api/vehicle/v1/garage")
        if not isinstance(data, list):
            return []
        vehicles: list[dict[str, Any]] = []
        for item in data:
            if isinstance(item, dict) and item.get("vehicleCode"):
                vehicles.append(item)
            elif isinstance(item, str) and item.strip():
                vehicles.append({"vehicleCode": item.strip()})
        return vehicles

    async def get_home_vehicle(self, vehicle_code: str) -> dict[str, Any]:
        """Fetch vehicle summary, battery, fuel, tire pressure, and latest trip."""
        data = await self._request(
            "GET", f"/app/api/vehicle/v1/homeVehicle/{vehicle_code}"
        )
        if not isinstance(data, dict):
            raise HondaSundiroApiError("homeVehicle response is not a JSON object")
        return data

    async def get_last_gps(self, vehicle_code: str) -> dict[str, Any]:
        """Fetch latest GPS coordinates and resolved address."""
        data = await self._request(
            "GET", f"/app/api/vehicle/v1/userVehicleLastGps/{vehicle_code}"
        )
        if not isinstance(data, dict):
            return {}
        return data

    async def get_travel_gps(self, travel_code: str) -> dict[str, Any]:
        """Fetch GPS trajectory points for a specific trip."""
        encoded = quote(travel_code, safe="")
        data = await self._request(
            "GET", f"/app/api/travel/v1/search/gps?travelCode={encoded}"
        )
        if not isinstance(data, dict):
            return {}
        return data

    async def get_riding_info(
        self, vehicle_code: str, *, days: int = 30
    ) -> dict[str, Any]:
        """Fetch odometer and riding summary over a time window."""
        end_ms = int(time.time() * 1000)
        start_ms = end_ms - days * 86400 * 1000
        encoded_code = quote(vehicle_code, safe="")
        data = await self._request(
            "GET",
            f"/app/api/travel/v1/ridingInfo?startTime={start_ms}&endTime={end_ms}&vehicleCode={encoded_code}",
        )
        if not isinstance(data, dict):
            return {}
        return data

    async def get_travel_history(
        self,
        vehicle_code: str,
        *,
        page_num: int = 1,
        page_size: int = 10,
        days: int = 90,
        start_ms: int | None = None,
        end_ms: int | None = None,
    ) -> dict[str, Any]:
        """Fetch paginated riding trip history for the given vehicle."""
        resolved_end = end_ms if end_ms is not None else int(time.time() * 1000)
        resolved_start = (
            start_ms
            if start_ms is not None
            else resolved_end - days * 86400 * 1000
        )
        data = await self._request(
            "POST",
            "/app/api/travel/v1/page",
            json_body={
                "pageNum": page_num,
                "pageSize": page_size,
                "startTime": resolved_start,
                "endTime": resolved_end,
                "vehicleCode": vehicle_code,
            },
        )
        if not isinstance(data, dict):
            return {}
        return data

    async def get_travel_gps(self, travel_code: str) -> dict[str, Any]:
        """Fetch GPS trajectory points for a specific trip."""
        encoded = quote(travel_code, safe="")
        data = await self._request(
            "GET", f"/app/api/travel/v1/search/gps?travelCode={encoded}"
        )
        if not isinstance(data, dict):
            return {}
        return data

    async def get_riding_info(
        self, vehicle_code: str, *, days: int = 30
    ) -> dict[str, Any]:
        """Fetch odometer and riding summary over a time window."""
        end_ms = int(time.time() * 1000)
        start_ms = end_ms - days * 86400 * 1000
        encoded_code = quote(vehicle_code, safe="")
        data = await self._request(
            "GET",
            f"/app/api/travel/v1/ridingInfo?startTime={start_ms}&endTime={end_ms}&vehicleCode={encoded_code}",
        )
        if not isinstance(data, dict):
            return {}
        return data
