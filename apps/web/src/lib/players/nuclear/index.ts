// Nuclear player surface definition and public exports.
// Source: https://github.com/nukeop/nuclear (local reference /home/vd/projects/nuclear)
// Ported from packages/ui PlayerBar/BottomBar, packages/player ConnectedPlayerBar + Lyrics views,
// packages/themes basic themes, and packages/tailwind-config global/utilities/theme CSS.

import type { Component } from 'svelte';
import NuclearPlayer from './NuclearPlayer.svelte';
import { NUCLEAR_BASIC_THEMES, NUCLEAR_DEFAULT_THEME_ID } from './themes';
import {
  NUCLEAR_CUSTOMIZATION_OPTIONS,
  NUCLEAR_DEFAULT_OPTIONS,
  type NuclearCustomizationOption,
  type NuclearOptions,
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
  customizations: NuclearCustomizationOption[];
  defaults: Partial<NuclearOptions>;
  component: Component<any>;
}

export const NUCLEAR_SURFACE: PlayerSurfaceDef = {
  id: 'nuclear',
  name: 'Nuclear',
  sourceRepo: 'https://github.com/nukeop/nuclear',
  sourcePath:
    'packages/ui/src/components/{PlayerBar,BottomBar,Button,Slider,Stepper,Toggle,Select,Tooltip,QueuePanel,QueueItem,Lyrics} + packages/player/src/components/ConnectedPlayerBar + packages/player/src/views/Lyrics + packages/themes/src/basic + packages/tailwind-config',
  attribution:
    'Nuclear desktop player (nukeop/nuclear, AGPL-3.0-only) — player bar, lyrics view, queue, themes and player settings ported 1:1.',
  license: 'AGPL-3.0-only',
  description:
    'Nuclear desktop app player surface: bottom player bar with full-width seek bar, elapsed/remaining tabular clock, 48px cover now-playing block, transport with shuffle/repeat/discovery/favorite, volume slider and settings; desktop stack plus mobile/portrait fallbacks; lyrics view with source picker, text-size stepper, auto-scroll toggle, offset stepper, plain/line-synced/word-synced lyrics, instrumental break dots and current-line pill; queue panel; 5 bundled basic themes with light/dark gradients, advanced JSON v2 themes and custom CSS variables.',
  supportedModes: ['desktop', 'landscape', 'portrait', 'mobile'],
  supportedThemes: [
    ...NUCLEAR_BASIC_THEMES.map((theme) => theme.id),
    'light',
    'dark',
    'advanced-json-v2',
  ],
  customizations: NUCLEAR_CUSTOMIZATION_OPTIONS,
  defaults: NUCLEAR_DEFAULT_OPTIONS,
  component: NuclearPlayer,
};

export { NuclearPlayer, NUCLEAR_DEFAULT_OPTIONS, NUCLEAR_DEFAULT_THEME_ID };
export default NUCLEAR_SURFACE;
