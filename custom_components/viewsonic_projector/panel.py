"""Register a local, dependency-free control panel."""
from pathlib import Path
from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig

from .const import DOMAIN

PANEL_PATH = "viewsonic-control"
STATIC_URL = "/viewsonic_projector_static/panel.js"
STATIC_KEY = DOMAIN + "_panel_static"
PANEL_KEY = DOMAIN + "_panel_registered"

async def async_refresh_panel(hass):
    """Update the panel configuration from the actual entity registry."""
    entries = hass.data.get(DOMAIN, {})
    if not entries:
        if hass.data.pop(PANEL_KEY, False):
            frontend.async_remove_panel(hass, PANEL_PATH)
        return
    if not hass.data.get(STATIC_KEY):
        await hass.http.async_register_static_paths([
            StaticPathConfig(STATIC_URL, str(Path(__file__).parent / "panel.js"), False)
        ])
        hass.data[STATIC_KEY] = True
    # The frontend retrieves current registry entries on opening, so renamed
    # entities and changes to enabled status do not require a restart.
    if hass.data.get(PANEL_KEY):
        return
    await panel_custom.async_register_panel(
        hass, frontend_url_path=PANEL_PATH,
        webcomponent_name="viewsonic-control-panel",
        sidebar_title="ViewSonic", sidebar_icon="mdi:projector",
        module_url=STATIC_URL + "?v=1.1.0-beta.6",
        require_admin=True, config={"integration": DOMAIN},
    )
    hass.data[PANEL_KEY] = True
