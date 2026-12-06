from homeassistant.components.switch import SwitchEntity
from .const import DOMAIN
from .protocol import query,write,decode

async def async_setup_entry(hass,entry,async_add_entities):
    if entry.data.get("model") == "px749-4k":
        async_add_entities([BlankSwitch(hass.data[DOMAIN][entry.entry_id]["projector"])])

class BlankSwitch(SwitchEntity):
    _attr_entity_registry_enabled_default = False
    _attr_name = "Screen blank"

    def __init__(self,p):
        self.p = p
        self._attr_unique_id = f"{p.unique_id}_blank"
        self._attr_device_info = p.device_info

    async def async_update(self):
        value = decode(await self.p._send_command(query(0x12,9)))
        self._attr_available = value in (0,1)
        self._attr_is_on = value == 1 if self._attr_available else None

    async def async_turn_on(self,**kwargs):
        await self.p._execute_command(write(0x12,9,1))
        await self.async_update()

    async def async_turn_off(self,**kwargs):
        await self.p._execute_command(write(0x12,9,0))
        await self.async_update()
