<script lang="ts">
  import MochyCover from "./MochyCover.svelte";
  import MochyIcon from "./MochyIcon.svelte";
  import { formatTime, ipodLook } from "./themes.ts";
  import type { MochyLyricsInput, MochyOptions, MochyTrack } from "./types.ts";

  let {
    track = null,
    queue = [],
    queueIndex = 0,
    playing = false,
    positionMs = 0,
    durationMs = 0,
    lyrics = null,
    options,
    reducedMotion = false,
    isLandscape = false,
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onSelectTrack,
    onClose,
  }: {
    track?: MochyTrack | null;
    queue?: MochyTrack[];
    queueIndex?: number;
    playing?: boolean;
    positionMs?: number;
    durationMs?: number;
    lyrics?: MochyLyricsInput | null;
    options: MochyOptions;
    reducedMotion?: boolean;
    isLandscape?: boolean;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
    onSelectTrack?: (index: number, track: MochyTrack) => void;
    onClose?: () => void;
  } = $props();

  type IpodPage = "now" | "menu" | "coverflow" | "lyrics" | "queue";
  let page = $state<IpodPage>("now");
  let menuIndex = $state(0);
  const look = $derived(ipodLook(options.ipodTheme, options.ipodWheelColor));
  const darkScreen = $derived(options.ipodTheme !== "SILVER");
  const duration = $derived(durationMs || track?.durationMs || 0);
  const progress = $derived(duration > 0 ? Math.min(1, Math.max(0, positionMs / duration)) : 0);
  const menuItems = $derived([
    { id: "coverflow", label: "Cover Flow", action: () => (page = "coverflow") },
    { id: "lyrics", label: "Lyrics", action: () => (page = "lyrics") },
    { id: "queue", label: "Music", action: () => (page = "queue") },
    { id: "now", label: "Now Playing", action: () => (page = "now") },
  ]);
  const activeLyric = $derived.by(() => {
    const lines = lyrics?.lines ?? [];
    let current = -1;
    for (let i = 0; i < lines.length; i += 1) {
      const t = lines[i].t;
      if (typeof t === "number" && t <= positionMs) current = i;
    }
    return current >= 0 ? lines[current] : null;
  });

  function centerPress() {
    if (page === "menu") {
      menuItems[menuIndex]?.action();
    } else if (page === "now" || page === "coverflow") {
      onPlayPause?.();
    } else {
      page = "now";
    }
  }

  function topPress() {
    if (page === "menu") page = "now";
    else page = "menu";
    menuIndex = 0;
  }

  function scrollMenu(delta: number) {
    if (page === "menu") {
      menuIndex = (menuIndex + delta + menuItems.length) % menuItems.length;
    } else if (page === "coverflow" || page === "queue") {
      const start = queueIndex;
      const next = (start + delta + queue.length) % Math.max(1, queue.length);
      const item = queue[next];
      if (item) onSelectTrack?.(next, item);
    } else if (page === "now") {
      if (duration > 0) onSeek?.(Math.max(0, Math.min(duration, positionMs + delta * 5000)));
    }
  }

  function wheelWheel(event: WheelEvent) {
    event.preventDefault();
    scrollMenu(event.deltaY > 0 ? 1 : -1);
  }
</script>

<div class="mochy-ipod" class:mochy-ipod--landscape={isLandscape} class:mochy-ipod--tall={options.ipodTallScreen} class:mochy-ipod--shadow={options.ipodShadow}>
  <div class="mochy-ipod__shade" aria-hidden="true"></div>
  <div
    class="mochy-ipod__body"
    style:--ipod-top={look.bodyTop}
    style:--ipod-bottom={look.bodyBottom}
    style:--ipod-bezel={look.bezel}
    style:--ipod-chevron={look.chevron}
    style:--ipod-clicker={look.clicker}
    style:--wheel-face={look.wheelFace}
    style:--wheel-center={look.wheelCenter}
    style:--wheel-glyph={look.wheelGlyph}
    style:--wheel-press={look.wheelPress}
    style:--screen-bg={darkScreen ? look.screenDarkBg : look.screenLightBg}
    style:--screen-ink={darkScreen ? look.screenDarkInk : look.screenLightInk}
    style:--screen-soft={darkScreen ? look.screenDarkSoft : look.screenLightSoft}
  >
    <div class="mochy-ipod__screen" aria-live="off">
      {#if page === "now"}
        <div class="mochy-ipod__screen-inner mochy-ipod__now">
          <div class="mochy-ipod__cover">
            <MochyCover coverStyle="SQUARED" {track} size="100%" radius={4} />
          </div>
          <div class="mochy-ipod__now-meta">
            <strong>{track?.title ?? "Nothing playing"}</strong>
            <span>{track?.artist ?? "Unknown artist"}</span>
            <span>{track?.album ?? "Mochy Music"}</span>
          </div>
          <div class="mochy-ipod__now-bottom">
            <div class="mochy-ipod__progress" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax={duration} aria-valuenow={Math.round(positionMs)} onclick={(event) => {
              const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
              onSeek?.(Math.max(0, Math.min(duration, ((event.clientX - rect.left) / Math.max(1, rect.width)) * duration)));
            }}>
              <div class="mochy-ipod__progress-fill" style:width={`${progress * 100}%`}></div>
            </div>
            <div class="mochy-ipod__times">
              <span>{formatTime(positionMs)}</span>
              <span>{playing ? "▶" : "❚❚"}</span>
              <span>-{formatTime(Math.max(0, duration - positionMs))}</span>
            </div>
          </div>
        </div>
      {:else if page === "menu"}
        <div class="mochy-ipod__screen-inner mochy-ipod__menu">
          <header>iPod</header>
          <ul>
            {#each menuItems as item, index (item.id)}
              <li>
                <button
                  type="button"
                  class:mochy-ipod__menu-active={index === menuIndex}
                  onclick={() => { menuIndex = index; item.action(); }}
                >
                  <span>{item.label}</span>
                  <MochyIcon name="chevronRight" size={13} />
                </button>
              </li>
            {/each}
          </ul>
        </div>
      {:else if page === "coverflow"}
        <div class="mochy-ipod__screen-inner mochy-ipod__flow">
          <div class="mochy-ipod__flow-stack">
            {#each queue.slice(Math.max(0, queueIndex - 1), queueIndex + 2) as item, index (item.id ?? `${item.title}:${index}`)}
              {@const offset = index - Math.min(1, queueIndex)}
              <div
                class="mochy-ipod__flow-card"
                style:transform={`translateX(${offset * 46}%) scale(${offset === 0 ? 1 : 0.72}) rotateY(${offset * -38}deg)`}
                style:z-index={offset === 0 ? 2 : 1}
                style:opacity={offset === 0 ? 1 : 0.55}
              >
                <MochyCover coverStyle="SQUARED" track={item} size="100%" radius={4} />
              </div>
            {/each}
          </div>
          <p class="mochy-ipod__flow-title">{track?.title ?? "No track"}</p>
        </div>
      {:else if page === "lyrics"}
        <div class="mochy-ipod__screen-inner mochy-ipod__lyrics">
          <strong>{track?.title ?? "Lyrics"}</strong>
          <p>{activeLyric?.text ?? (lyrics?.lines?.length ? lyrics.lines[0]?.text : "No lyrics for this song")}</p>
          <span>{track?.artist ?? ""}</span>
        </div>
      {:else}
        <div class="mochy-ipod__screen-inner mochy-ipod__list">
          <header>Songs · {queue.length}</header>
          <ul>
            {#each queue as item, index (item.id ?? `${item.title}:${index}`)}
              <li>
                <button class:mochy-ipod__menu-active={index === queueIndex} onclick={() => { onSelectTrack?.(index, item); page = "now"; }}>
                  <span>{item.title}</span>
                  <em>{item.artist ?? ""}</em>
                </button>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
      {#if options.statusBar}
        <div class="mochy-ipod__status" aria-hidden="true">
          <span>{playing ? "Playing" : "Paused"}</span>
          <span>▮▮▮</span>
        </div>
      {/if}
    </div>

    <div class="mochy-ipod__wheel" onwheel={wheelWheel} role="group" aria-label="Click wheel">
      <button type="button" class="mochy-ipod__wheel-btn mochy-ipod__wheel-top" aria-label="Menu" onclick={topPress}>MENU</button>
      <button type="button" class="mochy-ipod__wheel-btn mochy-ipod__wheel-right" aria-label="Next" onclick={() => scrollMenu(1)}>
        <MochyIcon name="next" size={15} />
      </button>
      <button type="button" class="mochy-ipod__wheel-btn mochy-ipod__wheel-bottom" aria-label={playing ? "Pause" : "Play"} onclick={onPlayPause}>
        <MochyIcon name={playing ? "pause" : "play"} size={15} />
      </button>
      <button type="button" class="mochy-ipod__wheel-btn mochy-ipod__wheel-left" aria-label="Previous" onclick={() => scrollMenu(-1)}>
        <MochyIcon name="prev" size={15} />
      </button>
      <button type="button" class="mochy-ipod__wheel-center" aria-label="Select" onclick={centerPress}></button>
    </div>

    {#if onClose}
      <button type="button" class="mochy-ipod__close" aria-label="Close" onclick={onClose}>
        <MochyIcon name="close" size={14} />
      </button>
    {/if}
  </div>
</div>
