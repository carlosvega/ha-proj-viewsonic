# PX749-4K hardware validation

Experimental branch; back up /config/custom_components/viewsonic_projector first. Do not remove the working PJLink integration or its template switch. Replace the custom integration directory with the corresponding directory from this branch ZIP, then restart HA. Do not mix files from different versions.

## Enable logging
Developer tools > Actions, YAML mode:
```yaml
action: logger.set_level
data:
  custom_components.viewsonic_projector: debug
```
Alternatively enable debug logging from the integration menu. Logs contain hex TX/RX and latency; redact local addresses before sharing. Disable debug logging afterwards (set level to warning).

## Test sequence
1. With projector in standby, check the media player and connection sensor. Turn it on once; allow normal warm-up. Check power state and logs.
2. With a stable HDMI signal, test source selection, mute/unmute and volume at 25%, 50%, 75%; restore original values.
3. In Settings > Devices & services > Entities, filter by ViewSonic integration and include disabled entities. From beta.4, new entities are enabled by default. Existing disabled entities can be enabled using bulk selection. Disable individual polling entities if network load or timeouts occur.
4. Read picture, lamp, aspect, color temperature and HDR modes; note the original values and the actual OSD values. Change one option and restore it. HDR may depend on input.
5. Read brightness, contrast, sharpness and keystone; press the corresponding up button once, wait for the next sensor update, then down once to restore. Do not test at limits. Report if step size or signed values differ.
6. Test blank on/off; confirm physical picture returns. Test menu, arrows, enter, exit buttons without changing other settings.
7. Reload the integration; check no duplicate entities or persistent errors. Turn off once and allow normal cooling. Do not power-cycle rapidly.

For each test record: model, firmware, HA version, commit SHA, input/HDR mode, initial OSD value, requested action, final OSD value, HA value, PASS/FAIL/UNSUPPORTED, relevant TX/RX log lines. Send the log excerpt and table back for analysis. ACK alone is not proof of the physical effect.

## Known limitations
Protocol commands are based on the public V1.5 specification; applicability is not guaranteed. From beta.4, experimental entities are enabled by default for new registrations; existing entity registry settings are preserved. They are only provided for PX749-4K. Lamp hours, firmware and temperature are experimental read-only sensors; model support and firmware payload interpretation require hardware validation. TCP framing and full HA lifecycle tests remain to be verified. No factory reset or lamp counter reset commands are exposed.

## Offline tests
From repository root: `python -m unittest discover -s tests -v` and `python -m compileall -q custom_components tests`. These validate protocol vectors and syntax, not the physical device.

## Diagnostic sensors (beta.3)
Check Lamp usage, Operating temperature and Firmware version; enable them if they were previously disabled. Compare lamp hours and firmware against the projector information menu. Record temperature after warm-up; if the OSD does not expose it, report the raw RX response rather than marking it verified. Firmware may show hex bytes until the encoding is confirmed. Lamp hours are polled every 15 minutes, temperature every 60 seconds, firmware hourly, with failed queries retried after 60 seconds (subject to HA polling). These sensors never send writes.

## Sidebar control panel (beta.5)
After installing beta.5 and restarting, open ViewSonic in the sidebar as an administrator. No YAML or additional frontend resource is required. Select your projector if several are registered. Verify live state, refresh, mobile menu, each control, unavailable and disabled entities, error handling and diagnostic snapshot. The snapshot reports states, not raw TX/RX logs; collect debug logs separately. If the panel is missing, check logs for 'Unable to register ViewSonic control panel'. Existing disabled entities remain disabled; enable them through HA's entity registry. The sidebar entry can be hidden using HA's sidebar personalization. The panel is removed when the last integration entry is unloaded. No existing Lovelace dashboard is changed.
