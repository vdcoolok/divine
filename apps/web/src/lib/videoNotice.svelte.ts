export type VideoNoticeKind = "not-downloaded" | "audio-only";

export const videoNoticeState = $state<{
  visible: boolean;
  kind: VideoNoticeKind;
  playlistId: string | null;
}>({
  visible: false,
  kind: "not-downloaded",
  playlistId: null,
});

export function showVideoNotice(kind: VideoNoticeKind, playlistId: string | null): void {
  videoNoticeState.kind = kind;
  videoNoticeState.playlistId = playlistId;
  videoNoticeState.visible = true;
}

export function dismissVideoNotice(): void {
  videoNoticeState.visible = false;
}
