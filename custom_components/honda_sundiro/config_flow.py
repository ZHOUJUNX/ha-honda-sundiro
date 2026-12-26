"""Config flow for Honda Sundiro integration."""

from __future__ import annotations

import logging
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlow,
)
from homeassistant.core import callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import (
    HondaSundiroApi,
    HondaSundiroApiError,
    HondaSundiroAuthError,
)
from .const import (
    CONF_AREA_CODE,
    CONF_PHONE,
    CONF_SCAN_INTERVAL,
    CONF_TOKEN,
    CONF_USER_CODE,
    CONF_VEHICLE_CODE,
    CONF_VEHICLES,
    DEFAULT_AREA_CODE,
    DEFAULT_SCAN_INTERVAL,
    DOMAIN,
    MAX_SCAN_INTERVAL,
    MIN_SCAN_INTERVAL,
)

_LOGGER = logging.getLogger(__name__)


class HondaSundiroConfigFlow(ConfigFlow, domain=DOMAIN):
    """Handle a config flow for Honda Sundiro."""

    VERSION = 1

    def __init__(self) -> None:
        self._phone: str = ""
        self._area_code: str = DEFAULT_AREA_CODE
        self._token: str = ""
        self._user_code: str = ""
        self._reauth_entry: ConfigEntry | None = None

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return HondaSundiroOptionsFlow()

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Step 1: Enter phone number and trigger SMS code."""
        errors: dict[str, str] = {}
        if user_input is not None:
            self._area_code = str(user_input.get(CONF_AREA_CODE, DEFAULT_AREA_CODE)).strip()
            self._phone = str(user_input[CONF_PHONE]).strip()

            api = HondaSundiroApi(async_get_clientsession(self.hass))
            try:
                await api.send_sms_code(self._phone, self._area_code)
            except HondaSundiroApiError:
                errors["base"] = "sms_send_failed"
            except Exception:
                _LOGGER.exception("Unexpected error sending SMS code")
                errors["base"] = "unknown"
            else:
                return await self.async_step_sms_code()

        schema = vol.Schema(
            {
                vol.Required(CONF_AREA_CODE, default=DEFAULT_AREA_CODE): str,
                vol.Required(CONF_PHONE): str,
            }
        )
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    async def async_step_sms_code(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Step 2: Verify SMS OTP and discover vehicles."""
        errors: dict[str, str] = {}
        if user_input is not None:
            code = str(user_input["code"]).strip()
            manual_vehicle = str(user_input.get(CONF_VEHICLE_CODE, "")).strip()
            api = HondaSundiroApi(async_get_clientsession(self.hass))
            try:
                login_data = await api.login_by_phone(
                    self._phone, code, self._area_code
                )
                self._token = login_data["token"]
                user_info = login_data.get("user") or {}
                self._user_code = str(
                    user_info.get("userCode") or user_info.get("id") or self._phone
                )
                vehicles = await self._discover_vehicles(api, user_info, manual_vehicle)
            except HondaSundiroAuthError:
                errors["base"] = "invalid_auth"
            except HondaSundiroApiError:
                errors["base"] = "cannot_connect"
            except Exception:
                _LOGGER.exception("Unexpected error during SMS login")
                errors["base"] = "unknown"
            else:
                if not vehicles:
                    errors["base"] = "no_vehicles"
                else:
                    await self.async_set_unique_id(self._user_code)
                    self._abort_if_unique_id_configured()
                    return self.async_create_entry(
                        title=f"新大洲本田 ({self._phone[-4:]})",
                        data={
                            CONF_AREA_CODE: self._area_code,
                            CONF_PHONE: self._phone,
                            CONF_TOKEN: self._token,
                            CONF_USER_CODE: self._user_code,
                            CONF_VEHICLES: vehicles,
                        },
                    )

        schema = vol.Schema(
            {
                vol.Required("code"): str,
                vol.Optional(CONF_VEHICLE_CODE, default=""): str,
            }
        )
        return self.async_show_form(
            step_id="sms_code",
            data_schema=schema,
            errors=errors,
            description_placeholders={"phone": self._phone},
        )

    async def _discover_vehicles(
        self,
        api: HondaSundiroApi,
        user_info: dict[str, Any],
        manual_vehicle: str,
    ) -> list[dict[str, Any]]:
        """Discover bound or shared vehicles for the logged-in account."""
        vehicles = await api.get_garage()
        seen = {v["vehicleCode"] for v in vehicles if v.get("vehicleCode")}

        for extra_key in ("vehicleCode", "shareVehicleCode"):
            val = user_info.get(extra_key)
            if isinstance(val, str) and val.strip() and val.strip() not in seen:
                seen.add(val.strip())
                vehicles.append({"vehicleCode": val.strip()})

        if manual_vehicle and manual_vehicle not in seen:
            seen.add(manual_vehicle)
            vehicles.append({"vehicleCode": manual_vehicle})

        # Enrich metadata if garage returned bare codes
        enriched: list[dict[str, Any]] = []
        for veh in vehicles:
            v_code = veh["vehicleCode"]
            try:
                detail = await api.get_home_vehicle(v_code)
                enriched.append(
                    {
                        "vehicleCode": v_code,
                        "vehicleModelName": detail.get("vehicleModelName"),
                        "vehicleNick": detail.get("vehicleNick"),
                    }
                )
            except HondaSundiroApiError:
                enriched.append(veh)
        return enriched

    async def async_step_reauth(
        self, entry_data: dict[str, Any]
    ) -> ConfigFlowResult:
        """Handle re-authentication when token expires or is kicked."""
        self._reauth_entry = self.hass.config_entries.async_get_entry(
            self.context["entry_id"]
        )
        self._phone = str(entry_data.get(CONF_PHONE, ""))
        self._area_code = str(entry_data.get(CONF_AREA_CODE, DEFAULT_AREA_CODE))
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Send SMS to existing phone and verify OTP on reauth."""
        errors: dict[str, str] = {}
        if user_input is not None:
            code = str(user_input.get("code", "")).strip()
            api = HondaSundiroApi(async_get_clientsession(self.hass))
            if not code:
                try:
                    await api.send_sms_code(self._phone, self._area_code)
                except HondaSundiroApiError:
                    errors["base"] = "sms_send_failed"
            else:
                try:
                    login_data = await api.login_by_phone(
                        self._phone, code, self._area_code
                    )
                except HondaSundiroAuthError:
                    errors["base"] = "invalid_auth"
                except HondaSundiroApiError:
                    errors["base"] = "cannot_connect"
                else:
                    assert self._reauth_entry is not None
                    new_data = dict(self._reauth_entry.data)
                    new_data[CONF_TOKEN] = login_data["token"]
                    return self.async_update_reload_and_abort(
                        self._reauth_entry,
                        data=new_data,
                    )

        schema = vol.Schema({vol.Optional("code", default=""): str})
        return self.async_show_form(
            step_id="reauth_confirm",
            data_schema=schema,
            errors=errors,
            description_placeholders={"phone": self._phone},
        )


class HondaSundiroOptionsFlow(OptionsFlow):
    """Handle options for Honda Sundiro."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(title="", data=user_input)

        current = int(
            self.config_entry.options.get(
                CONF_SCAN_INTERVAL,
                self.config_entry.data.get(CONF_SCAN_INTERVAL, DEFAULT_SCAN_INTERVAL),
            )
        )
        schema = vol.Schema(
            {
                vol.Required(CONF_SCAN_INTERVAL, default=current): vol.All(
                    vol.Coerce(int),
                    vol.Range(min=MIN_SCAN_INTERVAL, max=MAX_SCAN_INTERVAL),
                )
            }
        )
        return self.async_show_form(step_id="init", data_schema=schema)
