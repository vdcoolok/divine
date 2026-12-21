// Sonora player surface definition and public exports.
// Source: https://github.com/sonorahq/sonora (local reference /home/vd/projects/sonora)
// Ported from crates/views player bar, mini player, fullscreen shell, aside panel,
// crates/ui theme/metrics/motion/layout and assets/themes JSON palettes.

import type { Component } from 'svelte';
import SonoraPlayer from './SonoraPlayer.svelte';
import {
  SONORA_BUNDLED_THEMES,
  SONORA_DEFAULT_THEME_ID,
} from './themes';
import {
  SONORA_CUSTOMIZATION_OPTIONS,
  SONORA_DEFAULT_OPTIONS,
  type SonoraCustomizationOption,
  type SonoraOptions,
} from './types';

export * from './types';
export * from './themes';

export interface PlayerSurfaceDef {
  id: string;
  name: string;
  sourceRepo: string;
  sourcePath: string;
  attribution: string;
  license: string;
  description: string;
  supportedModes: string[];
  supportedThemes: string[];
  customizations: SonoraCustomizationOption[];
  defaults: Partial<SonoraOptions>;
  component: Component<any>;
}

export const SONORA_SURFACE: PlayerSurfaceDef = {
  id: 'sonora',
  name: 'Sonora',
  sourceRepo: 'https://github.com/sonorahq/sonora',
  sourcePath:
    'crates/views/src/chrome/player_bar.rs + crates/views/src/mini_player.rs + crates/views/src/shells/fullscreen.rs + crates/views/src/chrome/aside/* + crates/ui/src/{theme,metrics,motion,layout,view,visualizer}.rs + crates/state/src/settings.rs + assets/themes/**/*.json',
  attribution:
    'Sonora desktop player (sonorahq/sonora, GPL-3.0-or-later) — player bar layouts, island mode, mini player, Now playing fullscreen shell, lyrics sheet, queue sheet, visualizer, settings and bundled themes ported 1:1.',
  license: 'GPL-3.0-or-later',
  description:
    'Sonora player surface: four player-bar layouts (classic, centered, compact, minimal) with floating island modes, slim seek bar, time-left toggle and rising volume; responsive stacking at Sonora’s breakpoints; mini player with 2s idle rest, 16px sink and 6px doze blur; Now playing fullscreen shell with cover geometry, veil + blur backdrop, autohiding dock, transport pill, lyrics aside and queue sheet; workspace shell with right-side aside tabs; 4-corner rounding, row sizing, interface scale, adaptive cover tinting, ambient backdrops and visualizer styles; bundled dark/light palettes plus the 15 Sonora theme JSONs.',
  supportedModes: ['desktop', 'landscape', 'portrait', 'mobile', 'mini', 'fullscreen', 'workspace'],
  supportedThemes: [
    'dark',
    'light',
    ...SONORA_BUNDLED_THEMES.map((theme) => theme.id),
  ],
  customizations: SONORA_CUSTOMIZATION_OPTIONS,
  defaults: SONORA_DEFAULT_OPTIONS,
  component: SonoraPlayer,
};

export { SonoraPlayer, SONORA_DEFAULT_OPTIONS, SONORA_DEFAULT_THEME_ID };
export default SONORA_SURFACE;
