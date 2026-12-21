<script lang="ts">
  import type { DiscLabelContent, MochyTrack, PlayerCoverStyle } from "./types.ts";

  let {
    coverStyle = "EDGE_TO_EDGE",
    coverZoom = 1,
    discRotating = true,
    discRealistic = false,
    discLabelContent = "MUSIC_NAME",
    discName = "",
    track,
    playing = false,
    reducedMotion = false,
    size = "100%",
    class: className = "",
    radius = 0,
  }: {
    coverStyle?: PlayerCoverStyle;
    coverZoom?: number;
    discRotating?: boolean;
    discRealistic?: boolean;
    discLabelContent?: DiscLabelContent;
    discName?: string;
    track?: MochyTrack | null;
    playing?: boolean;
    reducedMotion?: boolean;
    size?: string;
    class?: string;
    radius?: number;
  } = $props();

  const isDisc = $derived(
    coverStyle.startsWith("DISC") || coverStyle === "TURNTABLE",
  );
  const isSmall = $derived(coverStyle.startsWith("DISC_SMALL"));
  const hasLabel = $derived(
    coverStyle.endsWith("_LABEL") ||
      coverStyle === "DISC_ALBUM" ||
      coverStyle === "TURNTABLE",
  );
  const isAlbumDisc = $derived(coverStyle === "DISC_ALBUM" || coverStyle === "TURNTABLE");
  const labelText = $derived.by(() => {
    if (discLabelContent === "NONE") return "";
    if (discLabelContent === "CUSTOM") return discName;
    const title = track?.title ?? "";
    const artist = track?.artist ?? "";
    const album = track?.album ?? "";
    if (discLabelContent === "MUSIC_NAME") return title;
    if (discLabelContent === "ARTIST_NAME") return artist;
    if (discLabelContent === "ALBUM_NAME") return album;
    return [title, artist].filter(Boolean).join(" · ");
  });
  const gradientSeed = $derived((track?.title ?? "mochy").length * 37);
  const fallbackBg = $derived(
    `linear-gradient(135deg, hsl(${gradientSeed % 360} 26% 34%), hsl(${(gradientSeed + 80) % 360} 22% 16%))`,
  );
</script>

<div
  class={`mochy-cover ${className}`}
  class:mochy-cover--disc={isDisc}
  class:mochy-cover--small={isSmall}
  class:mochy-cover--label={hasLabel}
  class:mochy-cover--realistic={discRealistic}
  class:mochy-cover--rotate={discRotating && playing && !reducedMotion}
  class:mochy-cover--album={isAlbumDisc}
  style:width={size}
  style:height={size}
  style:border-radius={isDisc ? "50%" : `${radius}px`}
  style:--mochy-cover-zoom={String(coverZoom)}
  style:--mochy-cover-fallback={fallbackBg}
>
  <div class="mochy-cover__art">
    {#if track?.artwork}
      <img src={track.artwork} alt="" draggable="false" />
    {:else}
      <div class="mochy-cover__placeholder" aria-hidden="true">
        <span>{track?.title?.slice(0, 1) ?? "♪"}</span>
      </div>
    {/if}
  </div>
  {#if isDisc}
    <div class="mochy-cover__grooves" aria-hidden="true"></div>
    {#if isAlbumDisc}
      <div class="mochy-cover__ring" aria-hidden="true"></div>
    {/if}
    {#if hasLabel}
      <div class="mochy-cover__label" class:mochy-cover__label--full={!isSmall && isAlbumDisc}>
        {#if discLabelContent === "CUSTOM" && discName}
          <span>{discName}</span>
        {:else if labelText}
          <span>{labelText}</span>
        {/if}
      </div>
    {/if}
    <div class="mochy-cover__spindle" aria-hidden="true"></div>
  {/if}
  {#if discRealistic && isDisc}
    <div class="mochy-cover__sheen" aria-hidden="true"></div>
  {/if}
</div>
