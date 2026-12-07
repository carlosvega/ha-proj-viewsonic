import asyncio
import time
from datetime import timedelta
from homeassistant.exceptions import HomeAssistantError
from homeassistant.components.select import SelectEntity

SCAN_INTERVAL = timedelta(seconds=5)
from .const import DOMAIN
from .protocol import MODES, query, write, decode, REJECTED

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
        self._last_poll = None
        self.p._control_entities.append(self)
        self._writing = False
        self._attr_device_info = p.device_info

    async def async_update(self):
        if self.p.state != "on" or self.p._state_change is not None:
            self._attr_available = False
            self._last_poll = None
            return
        now = time.monotonic()
        interval = 30 if self.p.dashboard_active else 120
        if self._writing or self.p._adjusting or self.p._command_lock.locked() or (self._last_poll is not None and now - self._last_poll < interval):
            return
        self._last_poll = now
        await self._read()

    async def _read(self):
        response = await self.p._send_command(query(self.group,self.code))
        raw_value = decode(response)
        value = raw_value
        if response == REJECTED:
            self._attr_available = False
            self._attr_extra_state_attributes = {"stale": True, "raw_mode_code": None, "unavailable_reason": "Disabled in current projector mode"}
            return None
        if self._attr_name == "HDR" and value in (0,1):
            value = 1-value
        actual = next((k for k,v in self.mapping.items() if v==value),None)
        if value is None:
            self._attr_extra_state_attributes = {"stale": True, "raw_mode_code": None}
            return None
        self._attr_current_option = actual
        self._attr_available = True
        self._attr_extra_state_attributes = {"raw_mode_code": raw_value, "stale": False}
        return actual

    async def async_select_option(self, option):
        self._writing = True
        try:
            if self.p.state != "on" or self.p._state_change:
                raise HomeAssistantError("Projector is not ready")
            if option not in self.mapping:
                raise HomeAssistantError("Unknown option")
            try:
                await self.p._execute_command(write(self.group,self.code,self.mapping[option]))
            except HomeAssistantError as exc:
                await self._read()
                self.async_write_ha_state()
                if self._attr_name == "Picture mode":
                    raise HomeAssistantError(f"{exc}. Check whether Color Mode is greyed out in the OSD; try SDR or another input.") from exc
                raise
            for delay in (0.5, 1, 2):
                await asyncio.sleep(delay)
                actual = await self._read()
                self.async_write_ha_state()
                if actual == option:
                    if self._attr_name in ("Picture mode", "HDR"):
                        self.p.invalidate_controls()
                    return
            raise HomeAssistantError(f"Requested {option}, projector reports {actual}")
        finally:
            self._writing = False
            self._last_poll = time.monotonic()
