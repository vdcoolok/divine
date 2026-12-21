export type ExtrasPanel = "profiles" | "lyrics" | "watch" | null;

export const extrasState = $state({
  open: null as ExtrasPanel,
  lyricsRevision: 0,
  watchSceneId: "kinetic-ice",
  watchAspect: "9:16",
  watchQuality: "1080p",
});

export function openExtras(panel: Exclude<ExtrasPanel, null>): void {
  extrasState.open = panel;
}

export function closeExtras(): void {
  extrasState.open = null;
}

export function bumpLyricsRevision(): void {
  extrasState.lyricsRevision += 1;
}
