"""ViewSonic Projector Integration."""
import logging
from homeassistant.config_entries import ConfigEntry # type: ignore
from homeassistant.core import HomeAssistant # type: ignore

from .const import DOMAIN
from .media_player import ViewSonicProjector
from .panel import async_refresh_panel

_LOGGER = logging.getLogger(__name__)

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
    await hass.config_entries.async_forward_entry_setups(config_entry, ["media_player", "binary_sensor", "select", "button", "sensor", "switch"])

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
