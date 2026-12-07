# Home Assistant Custom Integration - ViewSonic Projector

![HACS Badge](https://img.shields.io/badge/HACS-Custom-orange.svg?style=flat-square) 
![GitHub Issues or Pull Requests](https://img.shields.io/github/issues/carlosvega/ha-proj-viewsonic)
![GitHub License](https://img.shields.io/github/license/carlosvega/ha-proj-viewsonic)

![GitHub Release](https://img.shields.io/github/v/release/carlosvega/ha-proj-viewsonic?sort=semver&display_name=tag)
![GitHub Actions Workflow Status](https://img.shields.io/github/actions/workflow/status/carlosvega/ha-proj-viewsonic/hacs.yaml?branch=main&label=HACS%20Validate)
![GitHub Actions Workflow Status](https://img.shields.io/github/actions/workflow/status/carlosvega/ha-proj-viewsonic/hassfest.yaml?branch=main&label=hassfest%20Validate)


## Overview
This is a custom integration for Home Assistant that adds support for control of networked ViewSonic Projectors using RS-232/LAN Control Protocol Specification V1.5. It allows you to control your network connected ViewSonic project - powering it on/off, changing source, and adjusting volume. This integration provides a Home Assistant `media_player` device and entity.

## What's new in this fork

This project extends [nfeuerhelm/ha-proj-viewsonic](https://github.com/nfeuerhelm/ha-proj-viewsonic). The original integration provides power, input selection, volume, mute and connection status. This fork retains those capabilities and adds the following features on the [development/projector-plus](https://github.com/carlosvega/ha-proj-viewsonic/tree/development/projector-plus) branch.

> **Availability:** The extended features are under beta development, primarily for the PX749-4K. Install a corresponding beta from this fork's [releases](https://github.com/carlosvega/ha-proj-viewsonic/releases). The default `main` branch currently contains the basic integration with a Home Assistant compatibility fix, not the full extended implementation. Beta 7 features listed below require a beta 7 build or later.

### Projector controls

- **Picture and lamp settings:** select picture mode, lamp mode (Normal, Eco, Dynamic Eco and SuperEco), aspect ratio, color temperature and HDR mode.
- **Image adjustments:** read and adjust brightness, contrast, sharpness, and horizontal and vertical keystone. Individual increase/decrease buttons remain available as Home Assistant entities.
- **Grouped image adjustments (beta 7):** edit target values for several image settings and apply them with one button. The integration performs bounded incremental commands, verifies readback and reports per-setting progress or failures; this is not an instantaneous absolute-value protocol command.
- **Screen blanking:** hide or restore the projected image without switching off the projector.
- **Virtual remote:** menu, exit, directional navigation, enter, source, auto and return buttons.

### Dedicated Home Assistant dashboard

- Automatically registered **ViewSonic** sidebar panel for administrators, with no Lovelace YAML or additional custom cards required.
- Responsive layout, automatic entity discovery and support for selecting between multiple registered projectors.
- Power, input, audio, image settings, virtual remote and diagnostics in one place.
- Live state updates, command feedback, queued remote presses, manual refresh and diagnostic snapshot with a manual-copy fallback.

### Monitoring and usage analytics

- Read-only sensors for lamp usage (hours), operating temperature (°C) and firmware version.
- Temperature history, total recorded operating time, usage grouped by hour of day, and temperature versus elapsed time since switch-on.
- Selectable 1-, 7- and 30-day history periods using Home Assistant Recorder data, without a separate database or cloud service.
- Firmware decoding for the observed PX749-4K v1.01 payload (beta 7); ambiguous payloads are preserved rather than assigned a guessed version.

### Reliability and integration improvements

- Compatibility fix for removal of the legacy Home Assistant standby media-player state.
- Corrected volume scaling and non-blocking network I/O using an executor, with serialized projector commands.
- Adaptive polling (beta 7): slower background polling, more frequent updates while the dashboard is active, and readback after supported control changes.
- Command acknowledgement validation, stale-state indicators, and improved connection and error handling.
- Additional controls registered as native Home Assistant entities for automations and scripts; newly registered entities are enabled by default.
- Configuration option reloads, protocol unit tests, automated syntax checks and detailed hexadecimal TX/RX debug logging.

### Compatibility and validation

The PX749-4K is the primary hardware test target. The original basic controls remain available for the other listed models, but the extended entities are currently restricted to the PX749-4K. Some commands depend on the input signal, picture mode and firmware. Picture-mode reads have been observed to work, but direct writes were rejected in hardware testing; grouped image adjustments, additional level writes and beta 7 polling changes still require hardware validation. Existing disabled entities may need to be enabled manually. Usage analytics are estimates based on recorded state history and may be affected by recorder retention or connection loss.

See the [hardware validation guide](https://github.com/carlosvega/ha-proj-viewsonic/blob/development/projector-plus/docs/HARDWARE_TEST.md) and [beta 7 validation checklist](https://github.com/carlosvega/ha-proj-viewsonic/blob/development/projector-plus/docs/BETA7.md).

## Prerequisites
- A working version of [Home Assistant](https://www.home-assistant.io/)
- A supported ViewSonic Projector
    - One of: ls510w, ls510wh, ls560w, ls560wh, ls610hdh, ls610wh, ls832wu, pa504w, pa700s, pa700w, pa700x, ps502w, ps502x, px701-4ke, px704hd, px728-4k, px748-4k, px749-4k
    - Use 'unknown' for other ViewSonic projectors supporting the RS-232/LAN Control Protocol Specification V1.5
    - Projectors supporting older versions of the RS-232/LAN Control Protocol Specification may work using 'unknown' but your mileage may vary
    - **Pro9 series projectors are not supported**
    - _Let me know with [an issue](https://github.com/carlosvega/ha-proj-viewsonic/issues/new) if you confirm this works with your projector model_
- A working network connection between Home Assistant and your supported projector

_Note: For full functionality, make sure to enable `Standby LAN Control` found in `ADVANCED` → `LAN Control Settings` or similar menu location._

## Home Assistant Device Features
- `media_player` entity
  - Actions: 
    - power control (`media_player.turn_on`, `media_player.turn_off`)
    - volume control (`media_player.volume_set`, `media_player.volume_up`, `media_player.volume_down`)
    - mute control (`media_player.volume_mute`)
    - source set (`media_player.select_source`)
  - State: power status
  - Attributes:
    - volume level (`volume_level`)
    - mute state (`is_volume_muted`)
    - source selection (`source`)
    - source list (`source_list`)
- `binary_sensor` entity
  - State: connection status

## Installation
### Manual Installation
1. Download the latest release from the [Releases](https://github.com/carlosvega/ha-proj-viewsonic/releases) page.
2. Extract the contents and copy the `viewsonic_projector` directory into the `/config/custom_components/` directory on your Home Assistant instance.
3. Restart Home Assistant.

### HACS Installation
1. Add this repository as a custom repository in HACS. \
  [![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=carlosvega&repository=ha-proj-viewsonic&category=integration)
2. Search for "ViewSonic Projector" and install it.
3. Restart Home Assistant.

## Configuration
[![Open your Home Assistant instance and start setting up a new integration.](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=viewsonic_projector)
1. Go to `Settings` → `Devices & Services` → `Add Integration`.
2. Search for "ViewSonic Projector" and select it. 
3. Follow the on-screen instructions to set up the integration.

The original/basic branch also documents manual configuration below. The extended beta branch uses config entries only; use the integration UI for beta installations.
```yaml
viewsonic_projector:
  - host: "192.168.x.x"
    name: "My Projector" # Optional; default: "Viewsonic Projector"
    model: "px749-4k" # Optional; default: "Unknown"
    reduce_traffic: False # Optional; default: False
```

_For the extended beta branch, change options through the integration UI._

## Contributing
Contributions are welcome! Please submit issues and pull requests via [GitHub](https://github.com/carlosvega/ha-proj-viewsonic).

## License
This project is licensed under the [MIT License](LICENSE).

## Credits
Original integration developed by [@nfeuerhelm](https://github.com/nfeuerhelm); extended in this fork by [@carlosvega](https://github.com/carlosvega). The integration is based on [ViewSonic Standards](./RS-232%20LAN%20Control%20Protocol%20Specification%20V1.5.pdf).

## Trademark Legal Notices
All product names, trademarks and registered trademarks in this repository, are property of their respective owners. All product information in this repository is used by the project for identification purposes only.

The use of these names, trademarks and brands appearing in this repository, do not imply endorsement.
