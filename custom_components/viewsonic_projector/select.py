import asyncio
import time
from datetime import timedelta
from homeassistant.exceptions import HomeAssistantError
from homeassistant.components.select import SelectEntity

SCAN_INTERVAL = timedelta(seconds=5)
from .const import DOMAIN
from .protocol import MODES, query, write, decode

async def async_setup_entry(hass, entry, async_add_entities):
    if entry.options.get("model", entry.data.get("model")) == "px749-4k":
        p = hass.data[DOMAIN][entry.entry_id]["projector"]
        async_add_entities([ProjectorSelect(p, name, spec) for name,spec in MODES.items()])

class ProjectorSelect(SelectEntity):
    _attr_entity_registry_enabled_default = True

    def __init__(self, p, name, spec):
        self.p = p
        self.group, self.code, self.mapping = spec
        self._attr_name = name
        self._attr_unique_id = f"{p.unique_id}_{name.lower().replace(' ','_')}"
        self._attr_options = list(self.mapping)
        self._attr_current_option = None
        self._last_poll = 0
        self._writing = False
        self._attr_device_info = p.device_info

    async def async_update(self):
        if self.p.state != "on" or self.p._state_change is not None:
            self._attr_available = False
            self._last_poll = 0
            return
        now = time.monotonic()
        if self._writing or now - self._last_poll < (5 if self._attr_name in ("Picture mode", "Lamp mode") else 15):
            return
        self._last_poll = now
        await self._read()

    async def _read(self):
        value = decode(await self.p._send_command(query(self.group,self.code)))
        if self._attr_name == "HDR" and value in (0,1):
            value = 1-value
        actual = next((k for k,v in self.mapping.items() if v==value),None)
        if value is None:
            self._attr_extra_state_attributes = {"stale": True, "raw_mode_code": None}
            return None
        self._attr_current_option = actual
        self._attr_available = actual is not None
        self._attr_extra_state_attributes = {"raw_mode_code": value, "stale": False}
        return actual

    async def async_select_option(self, option):
        self._writing = True
        try:
            await self.p._execute_command(write(self.group,self.code,self.mapping[option]))
            for delay in (0.5, 1, 2):
                await asyncio.sleep(delay)
                actual = await self._read()
                self.async_write_ha_state()
                if actual == option:
                    return
            raise HomeAssistantError(f"Requested {option}, projector reports {actual}")
        finally:
            self._writing = False
            self._last_poll = time.monotonic()
