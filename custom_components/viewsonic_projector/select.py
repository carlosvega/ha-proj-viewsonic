from homeassistant.components.select import SelectEntity
from .const import DOMAIN
from .protocol import MODES, query, write, decode

async def async_setup_entry(hass, entry, async_add_entities):
    if entry.data.get("model") == "px749-4k":
        p = hass.data[DOMAIN][entry.entry_id]["projector"]
        async_add_entities([ProjectorSelect(p, name, spec) for name,spec in MODES.items()])

class ProjectorSelect(SelectEntity):
    _attr_entity_registry_enabled_default = False

    def __init__(self, p, name, spec):
        self.p = p
        self.group, self.code, self.mapping = spec
        self._attr_name = name
        self._attr_unique_id = f"{p.unique_id}_{name.lower().replace(' ','_')}"
        self._attr_options = list(self.mapping)
        self._attr_current_option = None
        self._attr_device_info = p.device_info

    async def async_update(self):
        value = decode(await self.p._send_command(query(self.group,self.code)))
        if self._attr_name == "HDR" and value in (0,1):
            value = 1-value
        self._attr_current_option = next((k for k,v in self.mapping.items() if v==value),None)
        self._attr_available = self._attr_current_option is not None

    async def async_select_option(self, option):
        await self.p._execute_command(write(self.group,self.code,self.mapping[option]))
        await self.async_update()
