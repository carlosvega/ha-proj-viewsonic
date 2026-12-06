from homeassistant.components.sensor import SensorEntity
from .const import DOMAIN
from .protocol import LEVELS,query,decode

async def async_setup_entry(hass,entry,async_add_entities):
    if entry.data.get("model") == "px749-4k":
        p = hass.data[DOMAIN][entry.entry_id]["projector"]
        async_add_entities([ProjectorSensor(p,n,s) for n,s in LEVELS.items()])

class ProjectorSensor(SensorEntity):
    _attr_entity_registry_enabled_default = False

    def __init__(self,p,name,spec):
        self.p,self.spec = p,spec
        self._attr_name = name
        self._attr_unique_id = f"{p.unique_id}_{name.lower().replace(' ','_')}_value"
        self._attr_device_info = p.device_info

    async def async_update(self):
        g,c,size,signed = self.spec
        self._attr_native_value = decode(await self.p._send_command(query(g,c)),size,signed)
        self._attr_available = self._attr_native_value is not None
