<script lang="ts">
  import ReactIsland from "../../components/ReactIsland.svelte";
  import FluidVideoNoticeToastBridge from "../../components/FluidVideoNoticeToastBridge.tsx";
  import { videoNoticeState, dismissVideoNotice } from "../videoNotice.svelte.ts";
  import { setRoute } from "../state.ts";

  const title = $derived(
    videoNoticeState.kind === "audio-only"
      ? "This playlist was downloaded as audio only"
      : "Download a youtube playlist to view music videos",
  );
  const description = $derived(
    videoNoticeState.kind === "audio-only"
      ? "Turn on Include music videos and re-download it to watch music videos."
      : "Open the playlist download manager to save the music video.",
  );

  function openDownloads() {
    const playlistId = videoNoticeState.playlistId;
    dismissVideoNotice();
    setRoute(playlistId ? `/downloads/${encodeURIComponent(playlistId)}` : "/library");
  }
</script>

<ReactIsland
  component={FluidVideoNoticeToastBridge}
  props={{
    visible: videoNoticeState.visible,
    kind: videoNoticeState.kind,
    title,
    description,
    actionLabel: "Open downloads",
    onOpen: openDownloads,
    onDismiss: dismissVideoNotice,
  }}
/>

<style>
  :global(.dl-video-notice-icon) {
    display: inline-flex;
    width: 34px;
    height: 34px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    background: color-mix(in srgb, currentColor 12%, transparent);
    color: currentColor;
    opacity: 0.9;
  }

  :global(.dl-video-notice-copy) {
    display: flex;
    min-width: 0;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 2px;
    padding: 1px 0;
  }

  :global(.dl-video-notice-title) {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: -0.01em;
    line-height: 1.25;
  }

  :global(.dl-video-notice-desc) {
    font-size: 11.5px;
    line-height: 1.35;
    opacity: 0.72;
  }

  :global(.dl-video-notice-action) {
    height: 30px;
    padding: 0 12px;
    font-size: 12px;
  }

  :global(.divine-video-notice-toaster) {
    top: calc(env(safe-area-inset-top, 0px) + 20px) !important;
  }
</style>
