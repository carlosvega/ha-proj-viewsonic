from homeassistant.components.button import ButtonEntity
from .const import DOMAIN
from .protocol import LEVELS, KEYS, write

async def async_setup_entry(hass, entry, async_add_entities):
    if entry.options.get("model", entry.data.get("model")) == "px749-4k":
        p = hass.data[DOMAIN][entry.entry_id]["projector"]
        buttons = [ProjectorButton(p, f"{name} {direction}", write(g,c,v))
                   for name,(g,c,_,_) in LEVELS.items()
                   for direction,v in (("down",0),("up",1))]
        buttons += [ProjectorButton(p, f"Remote {key}",write(2,4,value)) for key,value in KEYS.items()]
        async_add_entities(buttons)

class ProjectorButton(ButtonEntity):
    _attr_entity_registry_enabled_default = True

    def __init__(self,p,name,packet):
        self.p,self.packet = p,packet
        self._attr_name = name
        self._attr_unique_id = f"{p.unique_id}_{name.lower().replace(' ','_')}"
        self._attr_device_info = p.device_info

    async def async_press(self):
        await self.p._execute_command(self.packet)
