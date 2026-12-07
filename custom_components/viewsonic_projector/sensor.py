import time
from datetime import timedelta

SCAN_INTERVAL = timedelta(seconds=5)
from homeassistant.components.sensor import SensorEntity, SensorDeviceClass, SensorStateClass
from homeassistant.helpers.entity import EntityCategory
from .const import DOMAIN
from .protocol import LEVELS,query,decode,DIAGNOSTICS,decode_diagnostic,diagnostic_payload

async def async_setup_entry(hass,entry,async_add_entities):
    if entry.options.get("model", entry.data.get("model")) == "px749-4k":
        p = hass.data[DOMAIN][entry.entry_id]["projector"]
        async_add_entities([ProjectorSensor(p,n,s) for n,s in LEVELS.items()] + [DiagnosticSensor(p,n,s) for n,s in DIAGNOSTICS.items()])

class ProjectorSensor(SensorEntity):
    _attr_entity_registry_enabled_default = True

    def __init__(self,p,name,spec):
        self.p,self.spec = p,spec
        self._attr_name = name
        self._attr_unique_id = f"{p.unique_id}_{name.lower().replace(' ','_')}_value"
        self._attr_device_info = p.device_info
        self._last_poll = None
        self.p._control_entities.append(self)
        self.p._level_entities[name] = self

    def confirm(self, value):
        self._attr_native_value = value
        self._attr_available = True
        self._attr_extra_state_attributes = {"stale": False}
        self._last_poll = time.monotonic()
        self.async_write_ha_state()

    def mark_stale(self):
        self._attr_extra_state_attributes = {"stale": True}
        self._last_poll = None
        self.async_write_ha_state()

    async def async_update(self):
        if self.p.state != "on" or self.p._state_change is not None:
            self._attr_available = False
            self._last_poll = None
            return
        now = time.monotonic()
        if self.p._adjusting or self.p._command_lock.locked() or (self._last_poll is not None and now - self._last_poll < (60 if self.p.dashboard_active else 120)):
            return
        self._last_poll = now
        g,c,size,signed = self.spec
        value = decode(await self.p._send_command(query(g,c)),size,signed)
        if value is not None:
            self._attr_native_value = value
            self._attr_available = True
        self._attr_extra_state_attributes = {"stale": value is None}

class DiagnosticSensor(SensorEntity):
    _attr_entity_registry_enabled_default = True
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, p, name, spec):
        self.p = p
        self.group, self.code, self.interval = spec
        self._attr_name = name
        self._attr_unique_id = f"{p.unique_id}_{name.lower().replace(' ','_')}"
        self._attr_device_info = p.device_info
        self._attr_native_value = None
        self._attr_available = False
        self._last_attempt = None
        if name == "Lamp usage":
            self._attr_native_unit_of_measurement = "h"
            self._attr_device_class = SensorDeviceClass.DURATION
            self._attr_state_class = SensorStateClass.TOTAL_INCREASING
        elif name == "Operating temperature":
            self._attr_native_unit_of_measurement = "°C"
            self._attr_device_class = SensorDeviceClass.TEMPERATURE
            self._attr_state_class = SensorStateClass.MEASUREMENT

    async def async_update(self):
        if self.p.state != "on" or self.p._state_change is not None:
            self._attr_available = False
            self._last_attempt = None
            return
        if self.p._adjusting or self.p._command_lock.locked():
            return
        now = time.monotonic()
        if self._last_attempt is not None and now - self._last_attempt < self.interval:
            return
        self._last_attempt = now
        response = await self.p._send_command(query(self.group, self.code))
        value = decode_diagnostic(self._attr_name, response)
        if self._attr_name == "Operating temperature":
            self._attr_extra_state_attributes = {"interpretation": "V1.5 note 1: first four bytes / 10"}
        elif self._attr_name == "Firmware version":
            payload = diagnostic_payload(response)
            self._attr_extra_state_attributes = {"raw_payload": payload.hex(" ") if payload else None,
                                                  "interpretation": "hardware-confirmed mapping" if value == "v1.01" else "raw or ASCII"}
        self._attr_native_value = value
        self._attr_available = value is not None
        if value is None:
            # Retry unsupported or unavailable reads at a bounded interval.
            self._last_attempt = now - self.interval + min(self.interval, 60)
