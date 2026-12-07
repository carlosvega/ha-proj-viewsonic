import socket
import logging
import asyncio
import time
from homeassistant.exceptions import HomeAssistantError
from datetime import timedelta
from homeassistant.components.media_player import MediaPlayerEntity # type: ignore
from homeassistant.components.media_player.const import MediaPlayerEntityFeature, MediaPlayerState # type: ignore
from homeassistant.helpers.entity import DeviceInfo # type: ignore
from .protocol import decode, adjust_level, LEVEL_RANGES, REJECTED
from .const import DOMAIN, CMD_LIST, STATUS_LIST, CONF_HOST, CONF_NAME, SOURCE_STATES, PROJECTOR_MODELS, INTERVALS

_LOGGER = logging.getLogger(__name__)
SCAN_INTERVAL = timedelta(seconds=INTERVALS['update'])

async def async_setup_entry(hass, config_entry, async_add_entities):
    projector = hass.data[DOMAIN][config_entry.entry_id]["projector"]
    async_add_entities([projector], True)

class ViewSonicProjector(MediaPlayerEntity):
    def __init__(self, hass, config_entry):
        self.hass = hass
        self._entry_id = config_entry.entry_id
        settings = {**config_entry.data, **config_entry.options}
        self._host = settings[CONF_HOST]
        self._name = config_entry.data.get(CONF_NAME, "ViewSonic Projector")
        self._model = settings.get("model", "unknown")
        self._attr_unique_id = f"viewsonic_{config_entry.data[CONF_HOST].replace('.', '_')}"
        self._attr_state = MediaPlayerState.OFF
        self._attr_volume_level = None
        self._attr_is_volume_muted = None
        self._attr_source = None
        self._attr_source_list = PROJECTOR_MODELS.get(self._model, PROJECTOR_MODELS["unknown"])
    
        self._max_vol = 20
        self._connection_est = None

        self._state_change = None
        self._state_change_start = None

        self._reduce_traffic = settings.get("reduce traffic", False)
        self._sock = None
        self._command_lock = asyncio.Lock()
        self._round_robin = 0
        self._last_poll = None
        self._dashboard_until = 0
        self._adjusting = False
        self._adjustment_results = {}
        self._control_entities = []
        self._level_entities = {}
        self._unloading = False
        self._power_stale = True

    @property
    def dashboard_active(self):
        return time.monotonic() < self._dashboard_until

    @property
    def extra_state_attributes(self):
        return {"image_adjustments_busy": self._adjusting,
                "image_adjustment_results": self._adjustment_results,
                "power_stale": self._power_stale,
                "power_transition": self._state_change}

    def invalidate_controls(self):
        for entity in self._control_entities:
            entity._last_poll = None

    async def async_dashboard_active(self, refresh=False):
        first = not self.dashboard_active
        if self._unloading:
            return
        self._dashboard_until = time.monotonic() + 45
        if (first or refresh) and not self._adjusting:
            self._last_poll = None
            for entity in self._control_entities:
                entity._last_poll = None
            if refresh:
                await self.async_update_power()
                if self.state == "on" and not self._state_change:
                    await self.async_update_source()
                    await self.async_update_volume()
                    await self.async_update_mute()
                self._last_poll = time.monotonic()
                self.async_write_ha_state()
                for entity in self._control_entities:
                    if entity.hass is not None and not self._adjusting:
                        await entity.async_update_ha_state(force_refresh=True)

    async def async_apply_image_adjustments(self, changes):
        if self._unloading or self._model != "px749-4k" or self.state != "on" or self._state_change or self._power_stale:
            raise HomeAssistantError("Image adjustments require a ready PX749-4K")
        if self._adjusting:
            raise HomeAssistantError("Image adjustments are already running")
        for name, target in changes.items():
            low, high = LEVEL_RANGES[name]
            if type(target) is not int or not low <= target <= high:
                raise HomeAssistantError(f"Invalid target for {name}")
        self._adjusting = True
        self._adjustment_results = {name: {"target": target, "status": "queued"} for name, target in changes.items()}
        self.async_write_ha_state()
        try:
            async with self._command_lock:
                async def send(packet):
                    if self._unloading:
                        raise ValueError("Integration is unloading")
                    return await self.hass.async_add_executor_job(self._send_command_sync, packet)
                for name, target in changes.items():
                    if self._unloading:
                        break
                    result = {"target": target, "status": "applying"}
                    self._adjustment_results = {**self._adjustment_results, name: result}
                    self.async_write_ha_state()
                    def progress(value):
                        nonlocal result
                        result = {**result, "actual": value}
                        self._adjustment_results = {**self._adjustment_results, name: result}
                        entity = self._level_entities.get(name)
                        if entity is not None and entity.hass is not None:
                            entity.confirm(value)
                        self.async_write_ha_state()
                    try:
                        actual = await adjust_level(name, target, send, progress, asyncio.sleep)
                        result = {**result, "actual": actual, "status": "applied"}
                    except (ValueError, OSError) as exc:
                        result = {**result, "status": "failed", "error": str(exc)}
                        entity = self._level_entities.get(name)
                        if entity is not None and entity.hass is not None:
                            entity.mark_stale()
                    self._adjustment_results = {**self._adjustment_results, name: result}
                    self.async_write_ha_state()
        finally:
            self._adjusting = False
            if not self._unloading:
                self.async_write_ha_state()

    @property
    def name(self):
        return self._name

    @property
    def unique_id(self):
        return self._attr_unique_id

    @property
    def supported_features(self):
        return (
            MediaPlayerEntityFeature.TURN_ON |
            MediaPlayerEntityFeature.TURN_OFF |
            MediaPlayerEntityFeature.VOLUME_SET |
            MediaPlayerEntityFeature.SELECT_SOURCE |
            MediaPlayerEntityFeature.VOLUME_MUTE
        )

    @property
    def device_info(self):
        return DeviceInfo(
            identifiers={(DOMAIN, self._attr_unique_id)},
            name=self._name,
            manufacturer="ViewSonic",
            model=self._model,  # Uses the selected model from config_flow
            connections={(DOMAIN, self._host)},
        )
    
    @property
    def icon(self):
        """Return a custom icon based on power state."""
        if self._attr_state == MediaPlayerState.ON and self._state_change is None:
            return "mdi:projector"  # Custom icon when ON
        return "mdi:projector-off"  # Custom icon when OFF
    
    @property
    def is_connected(self):
        """Returns true if socket connection is active"""
        return self._sock is not None and self._connection_est is not None

    @property
    def round_robin(self) -> int:
        _max = 2

        rtn = self._round_robin

        self._round_robin += 1
        if self._round_robin > _max:
            self._round_robin = 0

        return rtn

    async def async_turn_on(self):
        await self._execute_command(CMD_LIST['pwr_on'])
        self._state_change = 'on'
        self._state_change_start = time.time()
        self._last_poll = None
        self.async_write_ha_state()
    
    async def async_turn_off(self):
        await self._execute_command(CMD_LIST['pwr_off'])
        self._state_change = 'off'
        self._state_change_start = time.time()
        self._last_poll = None
        self.async_write_ha_state()
    
    async def async_set_volume_level(self, volume: float):
        """Volume level of the media player (0..1)."""
        # convert volume to command level
        cmd_vol = round(max(0.0, min(1.0, volume)) * self._max_vol)
        cmd_string = CMD_LIST['vol_set'] + bytes([cmd_vol, cmd_vol + 137])
        await self._execute_command(cmd_string)
        await self.async_update_volume()
        self.async_write_ha_state()

    async def async_mute_volume(self, mute: bool):
        await self._execute_command(CMD_LIST['mute_on' if mute else 'mute_off'])
        await self.async_update_mute()
        self.async_write_ha_state()
    
    async def async_select_source(self, source: str):
        if source not in self._attr_source_list or f'src_{source}' not in CMD_LIST:
            raise HomeAssistantError(f'Unsupported input: {source}')
        await self._execute_command(CMD_LIST[f'src_{source}'])
        await self.async_update_source()
        self.invalidate_controls()
        self.async_write_ha_state()
    
    async def async_update(self, now=None):
        """Poll the projector for updates."""

        now = time.monotonic()
        interval = 5 if self._state_change else 15 if self.dashboard_active else INTERVALS["slow_update"]
        if self._adjusting or self._command_lock.locked() or (self._last_poll is not None and now - self._last_poll < interval):
            return
        self._last_poll = now

        # Get the power state
        await self.async_update_power()

        # if the projector is on, wait 2 seconds then do one of three state checks
        if self._attr_state == MediaPlayerState.ON and not self._state_change and not self._adjusting:
            # Routine polls rotate through secondary states. User actions
            # already read back the specific setting immediately.
            await asyncio.sleep(INTERVALS['command'])
            if not self._adjusting and not self._command_lock.locked():
                match self.round_robin:
                    case 0:
                        await self.async_update_volume()
                    case 1:
                        await self.async_update_mute()
                    case 2:
                        await self.async_update_source()
        
        # update connection binary sensor
        if self.hass and self.hass.data.get(DOMAIN, {}).get(self._entry_id, {}).get("connection") is not None:
            connection = self.hass.data[DOMAIN][self._entry_id]["connection"]
            await connection.async_update()
            if connection.hass is not None:
                connection.async_write_ha_state()

    async def async_update_source(self):
        source_status = await self._send_command(CMD_LIST['src?'])  # Query projector source status
        if source_status:
            try:
                value = decode(source_status)
                if value is not None:
                    self._attr_source = SOURCE_STATES[value]
            except IndexError:
                if self._process_response(source_status):
                    self._attr_source = None
                else:
                    _LOGGER.warning(f'Source status not found in response. Response: {self._bytes_to_readable_string(source_status)}')
            except KeyError:
                _LOGGER.warning(f'Source status not matched. Status: {self._bytes_to_readable_string(source_status)}')

    async def async_update_mute(self):
        mute_status = await self._send_command(CMD_LIST['mute?'])  # Query projector mute status
        if mute_status:
            mute_output = self._process_response(mute_status)
            if mute_output:
                match mute_output:
                    case 'off':
                        self._attr_is_volume_muted = False
                    case 'on':
                        self._attr_is_volume_muted = True
            else:
                _LOGGER.warning(f'Unknown mute status. Response: {self._bytes_to_readable_string(mute_status)}')

    async def async_update_volume(self):
        vol_status = await self._send_command(CMD_LIST['volume?'])  # Query projector volume status
        if vol_status:
            try:
                value = decode(vol_status)
                if value is not None and 0 <= value <= self._max_vol:
                    self._attr_volume_level = value / self._max_vol
            except IndexError:
                if self._process_response(vol_status):
                    self._attr_volume_level = None
                else:
                    _LOGGER.warning(f'Volume status not found in response. Response: {self._bytes_to_readable_string(vol_status)}')

    async def async_update_power(self):
        pwr_status = await self._send_command(CMD_LIST['pwr?'])  # Query projector power status
        pwr_output = self._process_response(pwr_status)
        self._power_stale = pwr_output not in ("on", "off", "pwr_warming", "pwr_cooling")
        if pwr_status:
            if pwr_output:
                match pwr_output:
                    case 'off':
                        if not (self._state_change == 'on' and (time.time() - self._state_change_start) < 60.0):
                            self._attr_state = MediaPlayerState.OFF
                            self._state_change = None
                            self._state_change_start = None
                    case 'pwr_warming':
                        self._state_change = 'on'
                        self._state_change_start = self._state_change_start or time.time()
                    case 'pwr_cooling':
                        self._state_change = 'off'
                        self._state_change_start = self._state_change_start or time.time()
                    case 'on':
                        if not (self._state_change == 'off' and (time.time() - self._state_change_start) < 60.0):
                            self._attr_state = MediaPlayerState.ON
                            self._state_change = None
                            self._state_change_start = None

    def _connect(self):
        """Ensure a persistent connection to the projector."""
        if not hasattr(self, "_sock") or self._sock is None:
            try:
                self._sock = socket.create_connection((self._host, 4661), timeout=INTERVALS["timeout"])
                self._connection_est = time.time()
            except Exception as e:
                _LOGGER.error(f'Failed to connect to projector: {e}')
                self._sock = None
                self._connection_est = None
    
    def _send_command_sync(self, command):
        """Send a command using the persistent connection."""
        self._connect()  # Ensure the connection exists
        if not self._sock:
            return None

        try:
            started = time.monotonic()
            _LOGGER.debug('TX %s', command.hex(' '))
            self._sock.sendall(command)
            response = self._recv_frame()
            _LOGGER.debug('RX %s elapsed_ms=%.1f', response.hex(' '), (time.monotonic()-started)*1000)
            if not response:
                self._close_socket()
                return None
            return response
        except OSError as err:
            _LOGGER.warning('Projector command failed: %s', err)
            self._close_socket()
            return None

    def _recv_frame(self):
        """Read one complete response even if TCP splits it."""
        def exact(count):
            data = bytearray()
            while len(data) < count:
                chunk = self._sock.recv(count - len(data))
                if not chunk:
                    raise OSError("Projector closed the connection")
                data.extend(chunk)
            return bytes(data)
        header = exact(4)
        if header[1:3] != bytes([0x14, 0]) or header[0] not in (0, 3, 5):
            raise OSError("Unexpected projector frame header")
        response = header + exact(header[3] + 2)
        if sum(response[1:-1]) % 256 != response[-1]:
            raise OSError("Invalid projector checksum")
        return response

    async def _execute_command(self, command):
        if self._adjusting or self._unloading:
            raise HomeAssistantError("Projector busy with image adjustments or unloading")
        response = await self._send_command(command)
        if response == REJECTED:
            raise HomeAssistantError('Projector reports command unavailable in current mode/input')
        if self._process_response(response) != 'cmd_ack':
            raw = response.hex(' ') if response else 'no response'
            raise HomeAssistantError(f'Projector rejected or did not acknowledge command: {raw}')

    async def _send_command(self, command):
        async with self._command_lock:
            if self._unloading:
                return None
            return await self.hass.async_add_executor_job(self._send_command_sync, command)

    def _close_socket(self):
        if self._sock is not None:
            self._sock.close()
            self._sock = None
        self._connection_est = None

    def _process_response(self, response):
        return STATUS_LIST.get(response, False)
    
    def _bytes_to_readable_string(self, bytes):
        if bytes is not None:
            return ' '.join([ format(d, '#04x') for d in bytes ])
        else:
            return ''

    async def async_will_remove_from_hass(self):
        """Close the persistent connection when removing the entity."""
        self._unloading = True
        async with self._command_lock:
            await self.hass.async_add_executor_job(self._close_socket)
