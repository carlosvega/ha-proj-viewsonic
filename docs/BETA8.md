# Beta 8: dashboard responsiveness

Beta 7's custom panel rebuilt its controls on entity-state object changes and refreshed recorder analytics automatically. Beta 8 filters changes to displayed values, coalesces redraws, preserves the header, protects pointer and focus interactions, and loads charts only on demand. Analytics no longer refreshes automatically. Chart points are sampled for display (not for totals). Ordinary actions track pending commands per entity; power and grouped adjustments remain exclusive. Image sliders edit local targets and the single Apply action still verifies bounded incremental commands.

Routine polling targets: power every 15 s with dashboard active, 30 s idle, 5 s during power transitions; rotate one audio/input read per routine power poll; mode/blank reads every 30 s active or 120 s idle; image level reads every 60 s active or 120 s idle; temperature interval unchanged at 60 s. Polls may be deferred when the command lock is busy. Manual Refresh requests a full read; native actions retain targeted readback. Remote presses no longer invalidate every control. Commands are still serialized because TCP responses have no independent request identifiers.

## Hardware checks (iOS HA app)

1. Open ViewSonic control; scroll and tap controls repeatedly for at least 30 seconds. Sidebar/header must remain responsive.
2. Drag brightness 50 to 55, then contrast by 2. Verify local targets update immediately; there should be no projector writes until pressing Apply once. Compare final OSD values and restore originals.
3. Test volume, lamp mode and virtual remote while background polling is occurring. A pending action should not freeze navigation or unrelated local edits. Power/Apply retain exclusive guards.
4. Open Usage analytics explicitly; verify 1/7/30-day charts and manual history refresh. Return to controls and confirm gestures still work.
5. Exit panel; after the dashboard lease expires, check reduced background traffic. Check native entities still work. Record any timeouts separately from UI freezes.

The regression tests simulate state changes, touch scheduling, focus protection and pending commands; physical iOS and projector testing is still required. If the panel remains unusable, revert to beta 6.1 and use native entities while reporting which screen/gesture hangs.
