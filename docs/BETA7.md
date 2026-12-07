# Beta 7 hardware validation

- Grouped image adjustments: change brightness 48 to 55 and contrast by 2, press Apply once, compare with OSD and confirm partial failures remain editable. Restore original values.
- Test one step of sharpness (YUV only) and each keystone; range is documented, hardware writes are not yet verified.
- Picture mode: generic V1.5 direct write bytes match the logged rejected frames. Test with SDR and a second input, check OSD restrictions. No speculative mode mapping or blind cycling.
- Firmware: exact payload 01 00 07 39 is hardware-confirmed as v1.01; other encodings are preserved.
- Polls: compare dashboard open/closed and apply in progress. Dashboard lease expires after 45 seconds. Background controls poll at 60 seconds, active modes 10 seconds, image levels 15 seconds, temperature 60 seconds, power 5 active/30 idle. Actual polling is limited by HA scheduler and TCP response time.
- Test reload, two devices, turn on/off, remote queue, lamp mode, HDR, and previous usage charts. Existing histories are unchanged. Power history is sampled and temperature conversion remains provisional.
- No claim of live hardware validation for beta 7.
