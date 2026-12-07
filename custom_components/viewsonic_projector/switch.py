import time
from datetime import timedelta
from homeassistant.components.switch import SwitchEntity
SCAN_INTERVAL = timedelta(seconds=5)
from .const import DOMAIN
from .protocol import query,write,decode

async def async_setup_entry(hass,entry,async_add_entities):
    if entry.options.get("model", entry.data.get("model")) == "px749-4k":
        async_add_entities([BlankSwitch(hass.data[DOMAIN][entry.entry_id]["projector"])])

class BlankSwitch(SwitchEntity):
    _attr_entity_registry_enabled_default = True
    _attr_name = "Screen blank"

    def __init__(self,p):
        self.p = p
        self._attr_unique_id = f"{p.unique_id}_blank"
        self._attr_device_info = p.device_info
        self._last_poll = None
        self.p._control_entities.append(self)

    async def async_update(self):
        if self.p.state != "on" or self.p._state_change:
            self._attr_available = False
            self._last_poll = None
            return
        now = time.monotonic()
        if self.p._adjusting or (self._last_poll is not None and now - self._last_poll < (30 if self.p.dashboard_active else 120)):
            return
        self._last_poll = now
        value = decode(await self.p._send_command(query(0x12,9)))
        self._attr_available = value in (0,1)
        self._attr_is_on = value == 1 if self._attr_available else None

    async def async_turn_on(self,**kwargs):
        if self.p.state != "on" or self.p._state_change:
            from homeassistant.exceptions import HomeAssistantError
            raise HomeAssistantError("Projector is not ready")
        await self.p._execute_command(write(0x12,9,1))
        self._last_poll = None
        await self.async_update()
        self.async_write_ha_state()

    async def async_turn_off(self,**kwargs):
        if self.p.state != "on" or self.p._state_change:
            from homeassistant.exceptions import HomeAssistantError
            raise HomeAssistantError("Projector is not ready")
        await self.p._execute_command(write(0x12,9,0))
        self._last_poll = None
        await self.async_update()
        self.async_write_ha_state()
