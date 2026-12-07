"""ViewSonic Projector Integration."""
import logging
import voluptuous as vol
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.service import async_register_admin_service
from homeassistant.helpers import config_validation as cv
from .protocol import LEVEL_RANGES
from homeassistant.config_entries import ConfigEntry # type: ignore
from homeassistant.core import HomeAssistant # type: ignore

from .const import DOMAIN
from .media_player import ViewSonicProjector
from .panel import async_refresh_panel

_LOGGER = logging.getLogger(__name__)
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

async def async_setup(hass, config):
    """Register admin-only dashboard actions once, not once per projector."""
    def projector(call):
        entry = hass.data.get(DOMAIN, {}).get(call.data["entry_id"])
        if not entry:
            raise HomeAssistantError("Projector entry is not loaded")
        return entry["projector"]

    async def dashboard_active(call):
        await projector(call).async_dashboard_active(call.data.get("refresh", False))

    async def apply(call):
        await projector(call).async_apply_image_adjustments(call.data["changes"])

    ranges = {vol.Optional(name): vol.All(int, vol.Range(min=low, max=high))
              for name, (low, high) in LEVEL_RANGES.items()}
    async_register_admin_service(hass, DOMAIN, "dashboard_active", dashboard_active,
                                 schema=vol.Schema({vol.Required("entry_id"): str,
                                                    vol.Optional("refresh", default=False): bool}))
    async_register_admin_service(hass, DOMAIN, "apply_image_adjustments", apply,
                                 schema=vol.Schema({vol.Required("entry_id"): str,
                                                    vol.Required("changes"): vol.All(dict, vol.Length(min=1), vol.Schema(ranges))}))
    return True

async def async_setup_entry(hass: HomeAssistant, config_entry: ConfigEntry) -> bool:
    """Set up ViewSonic Projector from a config entry."""
    
    def_data_dict = {
        "projector": ViewSonicProjector(hass, config_entry),
        "connection": None
    }
    _LOGGER.debug(f'Entry ID: {config_entry.entry_id}')
    hass.data.setdefault(DOMAIN, {})
    hass.data[DOMAIN].setdefault(config_entry.entry_id, def_data_dict)

    # Ensure async_forward_entry_setup is awaited
    try:
        await hass.config_entries.async_forward_entry_setups(config_entry, ["media_player", "binary_sensor", "select", "button", "sensor", "switch"])
    except Exception:
        hass.data[DOMAIN].pop(config_entry.entry_id, None)
        raise

    try:
        await async_refresh_panel(hass)
    except Exception:
        _LOGGER.exception('Unable to register ViewSonic control panel')
    config_entry.async_on_unload(config_entry.add_update_listener(async_reload_entry))
    return True

async def async_unload_entry(hass: HomeAssistant, config_entry: ConfigEntry) -> bool:
    """Unload a config entry."""
    
    unload_ok = await hass.config_entries.async_unload_platforms(config_entry, ["media_player", "binary_sensor", "select", "button", "sensor", "switch"])
    
    if unload_ok:
        hass.data[DOMAIN].pop(config_entry.entry_id, None)
        try:
            await async_refresh_panel(hass)
        except Exception:
            _LOGGER.exception('Unable to refresh ViewSonic control panel')

    return unload_ok

async def async_reload_entry(hass, entry):
    await hass.config_entries.async_reload(entry.entry_id)
