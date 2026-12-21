# LINER player surface

Ported from `/home/vd/projects/desktop` (https://github.com/tryliner/desktop, source-available).

## Covered
- FullscreenPlayer composition: Kawarp backdrop (engine constants matched), blurred cover fallback, black/40 scrim, six-band frame glass with 18px clipped bottom corners, inset content, top glass notch with sync/search/offset controls, close and settings notches, notch enter/exit motion.
- PlayerUiElements responsive column/horizontal layout with scale math from fullscreenScale.ts, cover art crossfade, track info with scrollable title and like pop, timeline slider with scrubbing display, transport controls with loading spinner and play/pause morph, volume picker with squared gain curve.
- Canvas lyrics renderer + fog edges from the existing ported canvasEngine; click-to-seek, wheel scrub, RTL support via lyrics normalization.
- Overlay player: compact 48px blurred card, progress fill, double-click to open main, wheel scrubbing with 220ms settle, lyrics tray with line/word gradient sweep, optional pixel mascot frames.
- Mini player bar (default/rounded), settings panel with appearance, accent colors, sidebar prefs, locale, lyrics toggles/offset and overlay settings including shortcut recording.
- Responsive mobile/portrait layout stacking the stage over lyrics; desktop/landscape keeps the 1:1 desktop split.

## Attribution
LINER (tryliner/desktop), source-available license. Surface picker metadata includes source repository, source path, license and attribution.
