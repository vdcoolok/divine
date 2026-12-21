<script lang="ts">
  import MochyCover from "./MochyCover.svelte";
  import MochyIcon from "./MochyIcon.svelte";
  import MochyLyrics from "./MochyLyrics.svelte";
  import MochyProgress from "./MochyProgress.svelte";
  import MochyTransport from "./MochyTransport.svelte";
  import MochyModuleBlock from "./MochyModuleBlock.svelte";
  import MochyModuleEditor from "./MochyModuleEditor.svelte";
  import { formatTime, rememberStyleTones } from "./themes.ts";
  import {
    DEFAULT_MOCHY_SKIN,
    type MochyLyricsInput,
    type MochyModuleContext,
    type MochyModuleFlag,
    type MochyOptions,
    type MochyTrack,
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
    mini = false,
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
    onSelectTrack,
    onVolumeChange,
    onLike,
    onShuffle,
    onRepeat,
    onUpdateOptions,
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
    mini?: boolean;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
    onSelectTrack?: (index: number, track: MochyTrack) => void;
    onVolumeChange?: (volume: number) => void;
    onLike?: () => void;
    onShuffle?: () => void;
    onRepeat?: () => void;
    onUpdateOptions?: (patch: Partial<MochyOptions>) => void;
    onClose?: () => void;
  } = $props();

  let pulse = $state(0);
  let nowLabel = $state("");
  let editorOpen = $state(options.moduleEditorOpen ?? false);
  let bubble = $state<string | null>(null);

  const skins = $derived(options.moduleSkins?.length ? options.moduleSkins : [DEFAULT_MOCHY_SKIN]);
  const activeSkin = $derived(skins.find((skin) => skin.id === options.activeModuleSkinId) ?? skins[0]);
  const layout = $derived(
    isLandscape && activeSkin.landscape?.length ? activeSkin.landscape : activeSkin.layout,
  );
  const seed = $derived(`${track?.title ?? ""}:${track?.artist ?? ""}`);
  const tones = $derived({
    ...rememberStyleTones(seed, activeSkin.accent),
    accent: activeSkin.accent,
    ink: activeSkin.ink,
    inkSoft: `${activeSkin.ink}B0`,
  });
  const duration = $derived(durationMs || track?.durationMs || 0);
  const tokens = $derived<Record<string, string>>({
    Ink: activeSkin.ink,
    InkSoft: `${activeSkin.ink}AD`,
    Played: tones.played,
    Remaining: tones.remaining,
    Chip: "rgba(255,255,255,0.22)",
    Cover: activeSkin.background,
    Accent: activeSkin.accent,
    Setting: "rgba(255,255,255,0.12)",
  });
  const flags = $derived<Record<MochyModuleFlag, boolean>>({
    Playing: playing,
    Paused: !playing,
    Liked: liked,
    Shuffle: shuffle,
    Repeat: repeat !== "off",
    RepeatOne: repeat === "one",
    Lyrics: Boolean(lyrics?.lines?.length),
    Landscape: isLandscape,
    Singing: playing && Boolean(lyrics?.lines?.length),
    HasNext: queueIndex < queue.length - 1,
    HasPrev: queueIndex > 0,
    Lossless: true,
    About: false,
  });
  const ctx = $derived<MochyModuleContext>({
    track,
    queue,
    queueIndex,
    playing,
    positionMs,
    durationMs: duration,
    volume,
    lyrics,
    options,
    reducedMotion,
    isLandscape,
    liked,
    shuffle,
    repeat,
    tones: {
      accent: tones.accent,
      played: tones.played,
      remaining: tones.remaining,
      ink: activeSkin.ink,
      inkSoft: tones.inkSoft,
      chip: "rgba(255,255,255,0.22)",
    },
    tokens,
    flags,
    pulse,
    nowLabel,
    callbacks: {
      onPlayPause,
      onNext,
      onPrev,
      onSeek,
      onSelectTrack,
      onVolumeChange,
      onLike,
      onShuffle,
      onRepeat,
      onOpenBubble: (id) => (bubble = bubble === id ? null : id),
    },
  });

  $effect(() => {
    const pad = (value: number) => value.toString().padStart(2, "0");
    const update = () => {
      const date = new Date();
      nowLabel = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
    };
    update();
    const clockId = setInterval(update, 1000);
    return () => clearInterval(clockId);
  });

  $effect(() => {
    if (!playing || reducedMotion) {
      pulse = 0;
      return;
    }
    const id = setInterval(() => {
      pulse += 1;
    }, 66);
    return () => clearInterval(id);
  });

  $effect(() => {
    if (options.moduleEditorOpen) editorOpen = true;
  });

  function patchOptions(patch: Partial<MochyOptions>) {
    onUpdateOptions?.(patch);
  }

  function closeEditor() {
    editorOpen = false;
    patchOptions({ moduleEditorOpen: false });
  }

  function bubbleAction(id: string) {
    bubble = null;
    if (id === "like") onLike?.();
    else if (id === "shuffle") onShuffle?.();
    else if (id === "repeat") onRepeat?.();
    else if (id === "next") onNext?.();
    else if (id === "queue") bubble = "queue";
    else if (id === "lyrics") bubble = "lyrics";
  }
</script>

{#if mini}
  <div class="mochy-module-mini" style:background={activeSkin.background} style:--module-accent={activeSkin.accent} style:color={activeSkin.ink}>
    <MochyCover coverStyle="SQUARED" {track} size="42px" radius={10} />
    <div class="mochy-module-mini__meta">
      <strong>{track?.title ?? "Nothing playing"}</strong>
      <span>{track?.artist ?? "Unknown artist"}</span>
      <div class="mochy-module-mini__bar"><i style:width={`${duration > 0 ? Math.min(100, (positionMs / duration) * 100) : 0}%`}></i></div>
    </div>
    <button type="button" class="mochy-circle" aria-label="Previous" onclick={onPrev}><MochyIcon name="prev" size={16} /></button>
    <button type="button" class="mochy-circle mochy-circle--active" aria-label={playing ? "Pause" : "Play"} onclick={onPlayPause}>
      <MochyIcon name={playing ? "pause" : "play"} size={18} />
    </button>
    <button type="button" class="mochy-circle" aria-label="Next" onclick={onNext}><MochyIcon name="next" size={16} /></button>
  </div>
{:else}
  <div
    class="mochy-module mochy-module--landscape-landscape"
    class:mochy-module--landscape={isLandscape}
    class:mochy-module--playing={playing}
    style:background={activeSkin.background}
    style:border-radius={`${activeSkin.radius}px`}
    style:color={activeSkin.ink}
    style:--module-accent={activeSkin.accent}
    style:--module-ink={activeSkin.ink}
    style:--module-radius={`${activeSkin.radius}px`}
    style:--module-pulse={String(pulse)}
  >
    <div class="mochy-module__backdrop" aria-hidden="true">
      {#if track?.artwork}
        <img src={track.artwork} alt="" />
      {/if}
      <span style:background={activeSkin.background}></span>
    </div>

    {#if options.statusBar}
      <div class="mochy-module__status" aria-hidden="true">
        <span>{nowLabel}</span>
        <span class="mochy-module__status-icons">
          <MochyIcon name="wifi" size={13} />
          <MochyIcon name="battery" size={16} />
        </span>
      </div>
    {/if}

    <div class="mochy-module__toolbar">
      <button type="button" class="mochy-module__tool" aria-label="Shuffle" class:mochy-module__tool--on={shuffle} onclick={onShuffle}>
        <MochyIcon name="shuffle" size={17} />
      </button>
      <div class="mochy-module__toolbar-right">
        <button type="button" class="mochy-module__tool" aria-label="Edit module skin" onclick={() => (editorOpen = true)}>
          <MochyIcon name="edit" size={17} />
        </button>
        {#if onClose}
          <button type="button" class="mochy-module__tool" aria-label="Close player" onclick={onClose}>
            <MochyIcon name="chevronDown" size={18} />
          </button>
        {/if}
      </div>
    </div>

    <div class="mochy-module__layout">
      {#each layout as block (block.id)}
        <MochyModuleBlock {block} {ctx} />
      {/each}
    </div>

    {#if bubble}
      <div class="mochy-module__bubble" role="dialog" aria-label={`Module ${bubble}`}>
        <header>
          <strong>{bubble === "queue" ? "Queue" : bubble === "lyrics" ? "Lyrics" : "Skin menu"}</strong>
          <button type="button" aria-label="Close bubble" onclick={() => (bubble = null)}>
            <MochyIcon name="close" size={16} />
          </button>
        </header>
        {#if bubble === "queue"}
          <div class="mochy-module__bubble-list">
            {#each queue as item, index (item.id ?? `${item.title}:${index}`)}
              <button
                type="button"
                class:mochy-module-queue-active={index === queueIndex}
                onclick={() => { onSelectTrack?.(index, item); bubble = null; }}
              >
                <span>{item.title}</span>
                <em>{item.artist ?? ""}</em>
              </button>
            {/each}
          </div>
        {:else if bubble === "lyrics"}
          <div class="mochy-module__bubble-lyrics">
            <MochyLyrics {lyrics} {positionMs} {playing} {options} {reducedMotion} variant="pane" onSeek={onSeek} />
          </div>
        {:else}
          <div class="mochy-module__bubble-actions">
            <button type="button" onclick={() => bubbleAction("like")}><MochyIcon name="heart" size={17} /> {liked ? "Unlike" : "Like"}</button>
            <button type="button" onclick={() => bubbleAction("repeat")}><MochyIcon name={repeat === "one" ? "repeatOne" : "repeat"} size={17} /> Repeat: {repeat}</button>
            <button type="button" onclick={() => { bubble = null; editorOpen = true; }}><MochyIcon name="edit" size={17} /> Edit skin</button>
            <button type="button" onclick={() => { bubble = null; onUpdateOptions?.({ playerStyle: "FLAGSHIP" }); }}><MochyIcon name="settings" size={17} /> Flagship player</button>
          </div>
        {/if}
      </div>
    {/if}

    {#if options.navBar}
      <nav class="mochy-module__nav" aria-label="Player navigation">
        <button type="button" onclick={() => (bubble = bubble === "queue" ? null : "queue")} aria-label="Queue">
          <MochyIcon name="queue" size={19} />
        </button>
        <button type="button" onclick={() => (bubble = bubble === "lyrics" ? null : "lyrics")} aria-label="Lyrics">
          <MochyIcon name="lyrics" size={19} />
        </button>
        <button type="button" onclick={() => (bubble = bubble === "menu" ? null : "menu")} aria-label="Menu">
          <MochyIcon name="menu" size={19} />
        </button>
      </nav>
    {/if}

    {#if editorOpen}
      <MochyModuleEditor
        {options}
        {activeSkin}
        {isLandscape}
        onUpdateOptions={(patch) => patchOptions(patch)}
        onClose={closeEditor}
      />
    {/if}
  </div>
{/if}
