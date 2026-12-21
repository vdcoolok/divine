<script lang="ts">
  import MochyCover from "./MochyCover.svelte";
  import MochyIcon from "./MochyIcon.svelte";
  import MochyLyrics from "./MochyLyrics.svelte";
  import MochyProgress from "./MochyProgress.svelte";
  import MochyTransport from "./MochyTransport.svelte";
  import {
    bedsideInk,
    coverInlineStyle,
    formatTime,
    rememberStyleTones,
    stringHue,
  } from "./themes.ts";
  import type {
    MochyLyricsInput,
    MochyOptions,
    MochyTrack,
    PlayerEndTimestamp,
  } from "./types.ts";

  let {
    track = null,
    queue = [],
    queueIndex = 0,
    playing = false,
    positionMs = 0,
    durationMs = 0,
    volume = 1,
    lyrics = null,
    options,
    reducedMotion = false,
    isLandscape = false,
    liked = false,
    shuffle = false,
    repeat = "off",
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onSelectTrack,
    onVolumeChange,
    onLike,
    onShuffle,
    onRepeat,
    onClose,
  }: {
    track?: MochyTrack | null;
    queue?: MochyTrack[];
    queueIndex?: number;
    playing?: boolean;
    positionMs?: number;
    durationMs?: number;
    volume?: number;
    lyrics?: MochyLyricsInput | null;
    options: MochyOptions;
    reducedMotion?: boolean;
    isLandscape?: boolean;
    liked?: boolean;
    shuffle?: boolean;
    repeat?: "off" | "all" | "one";
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
    onSelectTrack?: (index: number, track: MochyTrack) => void;
    onVolumeChange?: (volume: number) => void;
    onLike?: () => void;
    onShuffle?: () => void;
    onRepeat?: () => void;
    onClose?: () => void;
  } = $props();

  let queueOpen = $state(false);
  let menuOpen = $state(false);
  let lyricsOpen = $state(options.playerStyle === "LYRICS" || !options.showLyrics ? false : false);
  let sideOpen = $state(false);
  let scrubbing = $state(false);

  const isTurntable = $derived(options.playerStyle === "TURNTABLE");
  const seed = $derived(`${track?.title ?? ""}:${track?.artist ?? ""}`);
  const fallbackAccent = $derived(`#${((stringHue(seed) * 0x45d9f3) & 0xffffff).toString(16).padStart(6, "0")}`);
  const tones = $derived(rememberStyleTones(seed, track?.artwork ? null : null));
  const accent = $derived(tones.accent);
  const metaText = $derived.by(() => {
    const title = track?.title ?? "Nothing playing";
    const artist = track?.artist ?? "Unknown artist";
    const album = track?.album ?? "";
    if (options.textContent === "ALBUM_NAME") return { title: album || title, subtitle: artist };
    if (options.textContent === "ARTIST_NAME") return { title: artist, subtitle: album || title };
    if (options.textContent === "COMBINED") {
      return { title: title, subtitle: [artist, album].filter(Boolean).join(" · ") };
    }
    return { title, subtitle: artist };
  });
  const effectiveDuration = $derived(durationMs || track?.durationMs || 0);
  const endTimestamp = $derived<PlayerEndTimestamp>(options.endTimestamp);
  const coverClass = $derived(
    options.coverStyle === "EDGE_TO_EDGE"
      ? "edge"
      : options.coverStyle === "SQUARED"
        ? "squared"
        : options.coverStyle.startsWith("DISC_SMALL")
          ? "disc-small"
          : options.coverStyle.startsWith("DISC_BIG")
            ? "disc-big"
            : options.coverStyle === "DISC_ALBUM"
              ? "disc-album"
              : "turntable",
  );

  const menuActions = $derived([
    { id: "like", label: liked ? "Remove from Liked" : "Add to Liked", icon: "heart", run: () => onLike?.() },
    { id: "queue", label: "Play queue", icon: "queue", run: () => { queueOpen = true; menuOpen = false; } },
    { id: "lyrics", label: lyricsOpen ? "Hide lyrics" : "Show lyrics", icon: "lyrics", run: () => { lyricsOpen = !lyricsOpen; menuOpen = false; } },
    { id: "volume", label: "Volume", icon: "volume", run: () => { sideOpen = true; menuOpen = false; } },
    { id: "shuffle", label: shuffle ? "Shuffle on" : "Shuffle", icon: "shuffle", run: () => onShuffle?.() },
    { id: "repeat", label: `Repeat: ${repeat}`, icon: repeat === "one" ? "repeatOne" : "repeat", run: () => onRepeat?.() },
  ].slice(0, Math.max(1, options.menuSlots)));
  const visibleMenu = $derived(
    options.sideButton === "QUEUE"
      ? menuActions
      : options.sideButton === "LYRICS"
        ? menuActions.filter((a) => a.id === "lyrics")
        : options.sideButton === "VOLUME"
          ? menuActions.filter((a) => a.id === "volume")
          : menuActions,
  );
</script>

<div
  class={`mochy-flagship mochy-flagship--${options.backgroundStyle.toLowerCase()} mochy-flagship--cover-${coverClass}`}
  class:mochy-flagship--turntable={isTurntable}
  class:mochy-flagship--landscape={isLandscape}
  class:mochy-flagship--moving={playing && !reducedMotion}
  class:mochy-flagship--lyrics-open={lyricsOpen}
  style:--mochy-accent={accent}
  style:--mochy-ink={tones.ink}
  style:--mochy-ink-soft={tones.inkSoft}
  style:--mochy-chip={tones.chip}
  style:--mochy-played={tones.played}
  style:--mochy-remaining={tones.remaining}
  style:--mochy-controls-shift={`${options.controlsShift}px`}
  style:--mochy-card-growth={`${options.cardGrowth}px`}
>
  <div class="mochy-flagship__backdrop" aria-hidden="true">
    {#if options.backgroundStyle === "COVER_GRADIENT" || options.backgroundStyle === "AMBIENT"}
      {#if track?.artwork}
        <img class="mochy-flagship__backdrop-art" src={track.artwork} alt="" draggable="false" />
      {/if}
      <div class="mochy-flagship__backdrop-wash"></div>
      {#if options.backgroundStyle === "AMBIENT"}
        <div class="mochy-flagship__ambient"></div>
      {/if}
    {:else if options.backgroundStyle === "APPLE_MUSIC"}
      <div class="mochy-flagship__mesh"></div>
    {:else if options.backgroundStyle === "DARK_GRADIENT"}
      <div class="mochy-flagship__dark"></div>
    {:else}
      <div class="mochy-flagship__solid"></div>
    {/if}
  </div>

  <header class="mochy-flagship__top">
    <div class="mochy-flagship__top-slot">
      {#if options.titleSlot === "TOP"}
        <span class="mochy-flagship__top-title">{metaText.title}</span>
        <span class="mochy-flagship__top-sub">{metaText.subtitle}</span>
      {/if}
    </div>
    <div class="mochy-flagship__top-actions">
      <button type="button" class="mochy-circle mochy-flagship__glass-btn" aria-label="More" onclick={() => (menuOpen = !menuOpen)}>
        <MochyIcon name="more" size={20} />
      </button>
      {#if onClose}
        <button type="button" class="mochy-circle mochy-flagship__glass-btn" aria-label="Close player" onclick={onClose}>
          <MochyIcon name="chevronDown" size={20} />
        </button>
      {/if}
    </div>
  </header>

  <main class="mochy-flagship__stage">
    <div class="mochy-flagship__art-wrap">
      {#if options.coverStyle === "EDGE_TO_EDGE"}
        <div class="mochy-flagship__edge-frame">
          <MochyCover
            {track}
            coverStyle={options.coverStyle}
            coverZoom={options.coverZoom}
            discRotating={options.discRotating}
            discRealistic={options.discRealistic}
            discLabelContent={options.discLabelContent}
            discName={options.discName}
            {playing}
            {reducedMotion}
            size="100%"
          />
        </div>
      {:else}
        <div class={`mochy-flagship__object mochy-flagship__object--${coverClass}`} style:--mochy-cover-zoom={String(options.coverZoom)}>
          {#if options.showBigDiscStyles && (coverClass === "disc-big" || isTurntable)}
            <div class="mochy-flagship__halo" aria-hidden="true"></div>
          {/if}
          <MochyCover
            {track}
            coverStyle={isTurntable ? "TURNTABLE" : options.coverStyle}
            coverZoom={options.coverZoom}
            discRotating={options.discRotating}
            discRealistic={options.discRealistic}
            discLabelContent={options.discLabelContent}
            discName={options.discName}
            {playing}
            {reducedMotion}
            size="100%"
          />
          {#if isTurntable}
            <div class="mochy-turntable__arm" class:mochy-turntable__arm--playing={playing} aria-hidden="true">
              <span class="mochy-turntable__arm-pivot"></span>
              <span class="mochy-turntable__arm-rod"></span>
              <span class="mochy-turntable__arm-head"></span>
            </div>
          {/if}
        </div>
      {/if}
    </div>

    {#if options.titleSlot !== "TOP" || options.subtitleSlot === "INLINE"}
      <div class="mochy-flagship__meta">
        {#if options.titleSlot !== "TOP"}
          <div class="mochy-flagship__title-row">
            <h1 class="mochy-flagship__title">{metaText.title}</h1>
            {#if track?.explicit}<span class="mochy-flagship__explicit">E</span>{/if}
          </div>
        {/if}
        {#if options.subtitleSlot !== "HIDDEN"}
          <p class="mochy-flagship__subtitle">{metaText.subtitle}</p>
        {/if}
      </div>
    {/if}
  </main>

  {#if options.showLyrics && lyricsOpen}
    <section class="mochy-flagship__lyrics-panel" aria-label="Lyrics">
      <MochyLyrics
        {lyrics}
        {positionMs}
        {playing}
        {options}
        {reducedMotion}
        variant="pane"
        onSeek={onSeek}
        onTitle={onPlayPause}
      />
      <button type="button" class="mochy-flagship__lyrics-close" onclick={() => (lyricsOpen = false)} aria-label="Close lyrics">
        <MochyIcon name="close" size={18} />
      </button>
    </section>
  {/if}

  <footer class="mochy-flagship__footer">
    {#if options.showLyrics && !lyricsOpen}
      <button type="button" class="mochy-flagship__peek" onclick={() => (lyricsOpen = true)}>
        <MochyLyrics
          {lyrics}
          {positionMs}
          {playing}
          {options}
          {reducedMotion}
          variant="inline"
        />
      </button>
    {/if}

    <MochyProgress
      {positionMs}
      durationMs={effectiveDuration}
      {playing}
      {endTimestamp}
      variant={options.backgroundStyle === "COVER_GRADIENT" ? "split" : "line"}
      showThumbs={!reducedMotion}
      {reducedMotion}
      onSeek={onSeek}
      onScrubStart={() => (scrubbing = true)}
      onScrubEnd={() => (scrubbing = false)}
    />

    <div class="mochy-flagship__row">
      <div class="mochy-flagship__time">
        <span>{formatTime(positionMs)}</span>
        <span>
          {endTimestamp === "TIME_LEFT"
            ? `-${formatTime(Math.max(0, effectiveDuration - positionMs))}`
            : formatTime(effectiveDuration)}
        </span>
      </div>
      <MochyTransport
        {playing}
        buttonsStyle={options.buttonsStyle}
        transportLayout={options.transportLayout}
        {shuffle}
        {repeat}
        accent={accent}
        onPlayPause={onPlayPause}
        onNext={onNext}
        onPrev={onPrev}
        onShuffle={onShuffle}
        onRepeat={onRepeat}
      />
      <div class="mochy-flagship__side-actions">
        <button
          type="button"
          class="mochy-circle mochy-flagship__glass-btn"
          class:mochy-flagship__glass-btn--liked={liked}
          aria-label={liked ? "Remove from liked" : "Add to liked"}
          onclick={onLike}
        >
          <MochyIcon name="heart" size={19} />
        </button>
        {#if options.sideButton !== "NONE"}
          <button
            type="button"
            class="mochy-circle mochy-flagship__glass-btn"
            aria-label={options.sideButton === "QUEUE" ? "Queue" : options.sideButton === "LYRICS" ? "Lyrics" : options.sideButton === "VOLUME" ? "Volume" : "Menu"}
            onclick={() => {
              if (options.sideButton === "QUEUE") queueOpen = !queueOpen;
              else if (options.sideButton === "LYRICS") lyricsOpen = !lyricsOpen;
              else if (options.sideButton === "VOLUME") sideOpen = !sideOpen;
              else menuOpen = !menuOpen;
            }}
          >
            <MochyIcon
              name={options.sideButton === "QUEUE" ? "queue" : options.sideButton === "LYRICS" ? "lyrics" : options.sideButton === "VOLUME" ? "volume" : "more"}
              size={19}
            />
          </button>
        {/if}
      </div>
    </div>

    <div class="mochy-flagship__bottombar mochy-flagship__bottombar--{options.bottomBarStyle.toLowerCase()}">
      {#if options.bottomBarStyle === "VOLUME" || sideOpen}
        <div class="mochy-flagship__volume">
          <MochyIcon name={volume <= 0.01 ? "mute" : "volume"} size={18} />
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            aria-label="Volume"
            oninput={(event) => onVolumeChange?.(Number((event.currentTarget as HTMLInputElement).value))}
          />
          <span>{Math.round(volume * 100)}%</span>
        </div>
      {:else}
        <div class="mochy-flagship__mode-row">
          <button type="button" class="mochy-pill" onclick={() => (lyricsOpen = !lyricsOpen)}>
            <MochyIcon name="lyrics" size={15} /> Lyrics
          </button>
          <span class="mochy-flagship__quality">DIRECT · 44.1 kHz</span>
          <button type="button" class="mochy-pill" onclick={() => (queueOpen = true)}>
            <MochyIcon name="queue" size={15} /> Queue {queue.length ? `· ${queue.length}` : ""}
          </button>
        </div>
      {/if}
    </div>
  </footer>

  {#if queueOpen}
    <aside class="mochy-sheet mochy-sheet--queue" aria-label="Queue">
      <div class="mochy-sheet__handle" aria-hidden="true"></div>
      <header class="mochy-sheet__head">
        <div>
          <span class="mochy-sheet__eyebrow">Up next</span>
          <h2>Queue</h2>
        </div>
        <button type="button" class="mochy-circle mochy-flagship__glass-btn" onclick={() => (queueOpen = false)} aria-label="Close queue">
          <MochyIcon name="close" size={18} />
        </button>
      </header>
      <div class="mochy-sheet__list">
        {#if queue.length === 0}
          <p class="mochy-sheet__empty">The queue is empty.</p>
        {/if}
        {#each queue as item, index (item.id ?? `${item.title}:${index}`)}
          <button
            type="button"
            class="mochy-queue-row"
            class:mochy-queue-row--active={index === queueIndex}
            onclick={() => {
              onSelectTrack?.(index, item);
              queueOpen = false;
            }}
          >
            <MochyCover coverStyle="SQUARED" track={item} size="44px" radius={10} />
            <span class="mochy-queue-row__meta">
              <span class="mochy-queue-row__title">{item.title}</span>
              <span class="mochy-queue-row__artist">{item.artist ?? "Unknown artist"}</span>
            </span>
            {#if index === queueIndex}<MochyIcon name="play" size={16} color={accent} />{/if}
          </button>
        {/each}
      </div>
    </aside>
  {/if}

  {#if menuOpen}
    <div class="mochy-popover" role="dialog" aria-label="Player menu">
      {#each visibleMenu as action (action.id)}
        <button type="button" class="mochy-popover__row" onclick={action.run}>
          <MochyIcon name={action.icon} size={18} />
          <span>{action.label}</span>
        </button>
      {/each}
    </div>
  {/if}
</div>
