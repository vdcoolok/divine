<script lang="ts">
  // Songs You Can Watch — derived from Nuvo's Scene visual engine
  // (README: "Songs you can watch. Each song draws itself to the beat...";
  //  src/visual/template/templates/index.ts for the 14 ready scenes and
  //  src/visual/settings.ts for media/export settings).
  // Standalone Svelte port: scene preview, per-song scene choice, watch action,
  // mini player and queue. No upstream file is named SongsYouCanWatch.
  import {
    WATCH_ASPECTS,
    WATCH_CREDIT,
    WATCH_QUALITIES,
    WATCH_SCENES,
    sceneForTrack,
    trackArtists,
    trackCover,
    watchableTracks,
    watchCreditLine,
  } from "./helpers.ts";
  import type { NuvoTrack, NuvoWatchTrack } from "../types.ts";

  let {
    open = false,
    tracks = [],
    currentId = null,
    playing = false,
    positionMs = 0,
    durationMs = 0,
    onClose,
    onSelectTrack,
    onWatch,
    onPlayPause,
    onNext,
    onPrev,
    onSeek,
  }: {
    open?: boolean;
    tracks?: NuvoTrack[];
    currentId?: string | null;
    playing?: boolean;
    positionMs?: number;
    durationMs?: number;
    onClose?: () => void;
    onSelectTrack?: (index: number, track: NuvoTrack) => void;
    onWatch?: (track: NuvoWatchTrack, sceneId: string, aspect: string, quality: string) => void;
    onPlayPause?: () => void;
    onNext?: () => void;
    onPrev?: () => void;
    onSeek?: (positionMs: number) => void;
  } = $props();

  const SCENES_KEY = "nuvo.watch.scenes.v1";

  let items = $state<NuvoWatchTrack[]>([]);
  let activeId = $state<string | null>(null);
  let sceneId = $state("kinetic-ice");
  let aspect = $state<string>("9:16");
  let quality = $state<string>("1080p");
  let sceneMap = $state<Record<string, string>>({});
  let toast = $state("");

  const current = $derived(items.find((track) => track.id === activeId) ?? items[0] ?? null);
  const scene = $derived(current ? sceneForTrack(current, sceneMap[current.id] ?? sceneId) : WATCH_SCENES[0]);
  const currentIndex = $derived(current ? items.findIndex((track) => track.id === current.id) : -1);
  const aspectSpec = $derived(WATCH_ASPECTS.find((option) => option.id === aspect) ?? WATCH_ASPECTS[0]);
  const totalMs = $derived(durationMs > 0 ? durationMs : (current?.durationMs ?? 0));
  const progress = $derived(totalMs > 0 ? Math.max(0, Math.min(1, positionMs / totalMs)) : 0);

  function readSceneMap(): Record<string, string> {
    try {
      const saved = localStorage.getItem(SCENES_KEY);
      const parsed = saved ? JSON.parse(saved) : null;
      return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  // Runs on open/track changes. Only writes state, never reads it, so it
  // cannot re-trigger itself.
  $effect(() => {
    if (!open) return;
    const source = watchableTracks(tracks, null);
    const savedMap = readSceneMap();
    const preferred =
      currentId && source.some((track) => track.id === currentId) ? currentId : (source[0]?.id ?? null);
    const chosen = preferred
      ? (savedMap[preferred] ?? sceneForTrack(source.find((track) => track.id === preferred)!, undefined).id)
      : "kinetic-ice";
    items = source;
    sceneMap = savedMap;
    activeId = preferred;
    sceneId = chosen;
  });

  function pickTrack(track: NuvoWatchTrack, index: number) {
    activeId = track.id;
    sceneId = sceneMap[track.id] ?? sceneForTrack(track, undefined).id;
    const source = tracks[index] ?? track;
    onSelectTrack?.(index, source);
  }

  function pickScene(id: string) {
    sceneId = id;
    if (activeId) {
      sceneMap = { ...sceneMap, [activeId]: id };
      try {
        localStorage.setItem(SCENES_KEY, JSON.stringify(sceneMap));
      } catch {
        // Ignore storage failures; scene choice still applies in memory.
      }
    }
  }

  function watch() {
    if (!current) return;
    onWatch?.(current, sceneId, aspect, quality);
    toast = `Opening "${scene.name}" for ${current.title}`;
  }

  function step(direction: -1 | 1) {
    if (direction === 1 && onNext) {
      onNext();
      return;
    }
    if (direction === -1 && onPrev) {
      onPrev();
      return;
    }
    if (items.length === 0) return;
    const next = (Math.max(0, currentIndex) + direction + items.length) % items.length;
    pickTrack(items[next], next);
  }

  function seekProgress(event: PointerEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (totalMs <= 0) return;
    onSeek?.(Math.max(0, Math.min(totalMs, ((event.clientX - box.left) / Math.max(1, box.width)) * totalMs)));
  }

  function keydown(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose?.();
    }
  }
</script>

<svelte:window onkeydown={keydown} />

{#if open}
  <div
    class="nsw-layer"
    role="dialog"
    aria-modal="true"
    aria-label="Songs you can watch"
    tabindex="-1"
    onclick={(event) => event.target === event.currentTarget && onClose?.()}
    onkeydown={(event) => {
      if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        onClose?.();
      }
    }}
  >
    <div class="nsw-shell">
      <header class="nsw-head">
        <div>
          <h2>Songs you can watch</h2>
          <p>Turn any song into a video for Reels, Shorts or TikTok. 4K MP4, 9:16, 1:1 or 16:9.</p>
        </div>
        <button type="button" class="nsw-close" aria-label="Close" onclick={() => onClose?.()}>✕</button>
      </header>

      <div class="nsw-body">
        <aside class="nsw-queue" aria-label="Queue">
          <h3>Queue · {items.length} song{items.length === 1 ? "" : "s"}</h3>
          {#if items.length === 0}
            <p class="nsw-empty">Nothing queued. Start a track first, then pick a scene here.</p>
          {:else}
            <ol class="nsw-list">
              {#each items as track, index (track.id)}
                <li>
                  <button
                    type="button"
                    class="nsw-item"
                    data-current={track.id === current?.id ? "" : undefined}
                    aria-current={track.id === current?.id ? "true" : undefined}
                    onclick={() => pickTrack(track, index)}
                  >
                    <span class="nsw-thumb">
                      {#if trackCover(track)}
                        <img src={trackCover(track)} alt="" draggable="false" />
                      {:else}
                        <span class="nsw-thumbFallback">{track.title.slice(0, 1).toUpperCase()}</span>
                      {/if}
                      {#if track.id === current?.id && playing}
                        <span class="nsw-bars" aria-hidden="true"><i></i><i></i><i></i></span>
                      {/if}
                    </span>
                    <span class="nsw-itemText">
                      <strong>{track.title}</strong>
                      <small>{trackArtists(track)}</small>
                    </span>
                    {#if track.videoUrl}
                      <span class="nsw-pill">Video</span>
                    {/if}
                  </button>
                </li>
              {/each}
            </ol>
          {/if}
        </aside>

        <main class="nsw-main">
          {#if current}
            <div
              class="nsw-preview"
              style="--nsw-ratio:{aspectSpec.width} / {aspectSpec.height}"
              data-bg={scene.background}
              data-lyrics={scene.lyrics ?? ""}
              aria-label={`Scene preview: ${scene.name}`}
            >
              {#if trackCover(current)}
                <div class="nsw-cover" style="background-image:url('{trackCover(current)}')"></div>
              {/if}
              <div class="nsw-tone"></div>
              {#if scene.atmosphere.length > 0}
                <div class="nsw-atmo" data-atmo={scene.atmosphere.join(" ")}></div>
              {/if}
              {#if scene.centrepiece === "emblem"}
                <div class="nsw-emblem" aria-hidden="true"></div>
              {:else if scene.centrepiece === "disc"}
                <div class="nsw-disc" style="background-image:url('{trackCover(current)}')" aria-hidden="true"></div>
              {/if}
              <div class="nsw-words" data-style={scene.lyrics ?? "none"}>
                {#if scene.lyrics}
                  <span class="nsw-word" data-style={scene.lyrics}>{current.videoTitle ?? current.title}</span>
                  <small>{trackArtists(current)}</small>
                {/if}
              </div>
              <span class="nsw-credit">{WATCH_CREDIT}</span>
            </div>

            <div class="nsw-controls">
              <div class="nsw-row">
                <span class="nsw-label">Scene</span>
                <div class="nsw-chips" role="radiogroup" aria-label="Scene">
                  {#each WATCH_SCENES as option}
                    <button
                      type="button"
                      class="nsw-chip"
                      role="radio"
                      aria-checked={scene.id === option.id}
                      data-active={scene.id === option.id ? "" : undefined}
                      title={option.note}
                      onclick={() => pickScene(option.id)}
                    >
                      {option.name}
                    </button>
                  {/each}
                </div>
              </div>
              <div class="nsw-row nsw-rowSplit">
                <div class="nsw-field">
                  <span class="nsw-label">Frame</span>
                  <div class="nsw-segment" role="radiogroup" aria-label="Frame">
                    {#each WATCH_ASPECTS as option}
                      <button type="button" role="radio" aria-checked={aspect === option.id} data-active={aspect === option.id ? "" : undefined} onclick={() => (aspect = option.id)}>
                        {option.id}
                      </button>
                    {/each}
                  </div>
                </div>
                <div class="nsw-field">
                  <span class="nsw-label">Quality</span>
                  <div class="nsw-segment" role="radiogroup" aria-label="Quality">
                    {#each WATCH_QUALITIES as option}
                      <button type="button" role="radio" aria-checked={quality === option.id} data-active={quality === option.id ? "" : undefined} onclick={() => (quality = option.id)}>
                        {option.label}
                      </button>
                    {/each}
                  </div>
                </div>
                <div class="nsw-watchWrap">
                  <button type="button" class="nsw-watch" onclick={watch}>▶ Watch</button>
                </div>
              </div>
              <p class="nsw-note">{scene.note} · Credits stay on every exported clip: “{watchCreditLine(current)}”.</p>
            </div>

            <div class="nsw-mini" role="group" aria-label="Mini player">
              <span class="nsw-thumb nsw-thumbMini">
                {#if trackCover(current)}
                  <img src={trackCover(current)} alt="" draggable="false" />
                {/if}
              </span>
              <span class="nsw-itemText">
                <strong>{current.title}</strong>
                <small>{trackArtists(current)}</small>
              </span>
              <div class="nsw-miniTransport">
                <button type="button" aria-label="Previous track" onclick={() => step(-1)}>‹‹</button>
                <button type="button" class="nsw-play" aria-label={playing ? "Pause" : "Play"} onclick={() => onPlayPause?.()}>
                  {playing ? "❚❚" : "▶"}
                </button>
                <button type="button" aria-label="Next track" onclick={() => step(1)}>››</button>
              </div>
              <div
                class="nsw-progress"
                data-live={totalMs > 0 ? "" : undefined}
                role="slider"
                tabindex="0"
                aria-label="Playback position"
                aria-valuemin={0}
                aria-valuemax={totalMs > 0 ? Math.round(totalMs) : 0}
                aria-valuenow={totalMs > 0 ? Math.round(Math.max(0, Math.min(totalMs, positionMs))) : 0}
                onpointerdown={seekProgress}
                onkeydown={(event) => {
                  if (totalMs <= 0) return;
                  if (event.key === "ArrowLeft") {
                    event.preventDefault();
                    onSeek?.(Math.max(0, positionMs - 5000));
                  } else if (event.key === "ArrowRight") {
                    event.preventDefault();
                    onSeek?.(Math.min(totalMs, positionMs + 5000));
                  }
                }}
              >
                <span style="width:{totalMs > 0 ? `${progress * 100}%` : undefined}"></span>
              </div>
              <span class="nsw-creditMini">{WATCH_CREDIT}</span>
            </div>
            {#if toast}<p class="nsw-toast" role="status">{toast}</p>{/if}
          {:else}
            <p class="nsw-empty nsw-emptyMain">Play a song to see its scene here.</p>
          {/if}
        </main>
      </div>
    </div>
  </div>
{/if}

<style>
  .nsw-layer {
    --nsw-ink: var(--n-ink, #f4f7ff);
    --nsw-ink-2: var(--n-ink-2, rgba(244, 247, 255, 0.72));
    --nsw-ink-3: var(--n-ink-3, rgba(244, 247, 255, 0.56));
    --nsw-raised: var(--n-raised, #171c31);
    --nsw-field: var(--n-field, #101320);
    --nsw-deep: var(--n-deep, #0b0e1a);
    --nsw-tint: var(--n-tint, rgba(244, 247, 255, 0.06));
    --nsw-hair: var(--n-hair, rgba(244, 247, 255, 0.1));
    --nsw-accent: var(--n-accent, #afc8f7);
    --nsw-font: var(--n-font, -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable", system-ui, sans-serif);
    position: absolute;
    inset: 0;
    z-index: 6;
    display: grid;
    place-items: center;
    padding: 22px;
    box-sizing: border-box;
    background: rgba(5, 6, 10, 0.66);
    backdrop-filter: blur(22px) saturate(1.2);
    color: var(--nsw-ink);
    font-family: var(--nsw-font);
  }

  .nsw-shell {
    display: flex;
    flex-direction: column;
    width: min(1040px, 100%);
    max-height: min(760px, calc(100vh - 44px));
    overflow: hidden;
    border-radius: 22px;
    background: var(--nsw-raised);
    box-shadow: 0 24px 80px -32px rgba(0, 0, 0, 0.75), inset 0 0 0 1px var(--nsw-hair);
  }

  .nsw-head {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    padding: 18px 22px 14px;
  }

  .nsw-head h2 {
    margin: 0;
    font-size: 20px;
    font-weight: 650;
    letter-spacing: -0.02em;
  }

  .nsw-head p {
    margin: 4px 0 0;
    font-size: 13px;
    line-height: 1.4;
    color: var(--nsw-ink-2);
  }

  .nsw-close {
    margin-inline-start: auto;
    width: 34px;
    height: 34px;
    border: 0;
    border-radius: 50%;
    background: var(--nsw-tint);
    color: var(--nsw-ink);
    cursor: pointer;
  }

  .nsw-body {
    display: grid;
    grid-template-columns: 264px minmax(0, 1fr);
    flex: 1;
    min-height: 0;
  }

  .nsw-queue {
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 0 12px 14px 18px;
    border-inline-end: 1px solid var(--nsw-hair);
  }

  .nsw-queue h3 {
    margin: 4px 0 10px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--nsw-ink-3);
  }

  .nsw-list {
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: 0 6px 0 0;
    overflow-y: auto;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .nsw-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    border-radius: 12px;
    background: transparent;
    color: var(--nsw-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color 140ms ease;
  }

  .nsw-item:hover {
    background: var(--nsw-tint);
  }

  .nsw-item[data-current] {
    background: color-mix(in srgb, var(--nsw-ink) 10%, transparent);
  }

  .nsw-thumb {
    position: relative;
    flex: none;
    width: 40px;
    height: 40px;
    overflow: hidden;
    border-radius: 9px;
    background: color-mix(in srgb, var(--nsw-ink) 8%, transparent);
  }

  .nsw-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .nsw-thumbFallback {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    font-size: 15px;
    font-weight: 600;
    color: var(--nsw-ink-2);
  }

  .nsw-bars {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    gap: 2px;
    padding: 8px;
    background: rgba(0, 0, 0, 0.45);
  }

  .nsw-bars i {
    width: 3px;
    height: 100%;
    border-radius: 1px;
    background: #fff;
    transform-origin: bottom;
    animation: nsw-bounce 760ms ease-in-out infinite alternate;
  }

  .nsw-bars i:nth-child(2) { animation-delay: 160ms; }
  .nsw-bars i:nth-child(3) { animation-delay: 320ms; }

  @keyframes nsw-bounce {
    from { transform: scaleY(0.25); }
    to { transform: scaleY(0.95); }
  }

  .nsw-itemText {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }

  .nsw-itemText strong,
  .nsw-itemText small {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .nsw-itemText strong {
    font-size: 13px;
    font-weight: 600;
  }

  .nsw-itemText small {
    font-size: 11px;
    color: var(--nsw-ink-2);
  }

  .nsw-pill {
    flex: none;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--nsw-tint);
    font-size: 10px;
    font-weight: 600;
    color: var(--nsw-ink-2);
  }

  .nsw-main {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
    padding: 4px 20px 16px;
    overflow-y: auto;
  }

  .nsw-preview {
    position: relative;
    flex: none;
    align-self: center;
    width: auto;
    height: min(300px, 38vh);
    aspect-ratio: var(--nsw-ratio, 9 / 16);
    max-width: 100%;
    overflow: hidden;
    border-radius: 16px;
    background: #101320;
    isolation: isolate;
    box-shadow: 0 14px 40px -18px rgba(0, 0, 0, 0.8);
  }

  .nsw-cover {
    position: absolute;
    inset: -14%;
    background-size: cover;
    background-position: center;
    filter: blur(30px) saturate(1.4);
    opacity: 0.8;
    z-index: -2;
  }

  .nsw-tone {
    position: absolute;
    inset: 0;
    z-index: -1;
    background: radial-gradient(110% 90% at 25% 15%, rgba(90, 130, 220, 0.35), transparent 62%), rgba(8, 10, 18, 0.35);
  }

  .nsw-preview[data-bg="duo"] .nsw-tone {
    background: linear-gradient(135deg, rgba(0, 160, 255, 0.5), rgba(8, 12, 36, 0.85));
    animation: nsw-pulse 3.2s ease-in-out infinite alternate;
  }

  .nsw-preview[data-bg="print"] .nsw-tone {
    background: linear-gradient(180deg, rgba(240, 240, 236, 0.1), rgba(10, 10, 12, 0.65));
    mix-blend-mode: hard-light;
  }

  .nsw-preview[data-bg="engraving"] .nsw-tone {
    background: repeating-linear-gradient(92deg, rgba(255, 255, 255, 0.12) 0 1px, transparent 1px 5px), rgba(8, 10, 16, 0.45);
  }

  .nsw-preview[data-bg="dusk"] .nsw-tone,
  .nsw-preview[data-bg="night"] .nsw-tone {
    background: radial-gradient(90% 70% at 50% 45%, rgba(120, 80, 200, 0.32), rgba(3, 4, 10, 0.82));
  }

  .nsw-preview[data-bg="ascii"] .nsw-tone {
    background: repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.09) 0 1px, transparent 1px 4px), rgba(4, 6, 10, 0.62);
  }

  .nsw-preview[data-bg="glass"] .nsw-tone {
    background: radial-gradient(90% 70% at 30% 20%, rgba(190, 225, 255, 0.32), rgba(20, 34, 50, 0.55));
  }

  .nsw-preview[data-bg="still"] .nsw-tone {
    background: rgba(6, 8, 14, 0.48);
  }

  @keyframes nsw-pulse {
    from { filter: hue-rotate(0deg) saturate(1.1); }
    to { filter: hue-rotate(28deg) saturate(1.5); }
  }

  .nsw-atmo {
    position: absolute;
    inset: 0;
    pointer-events: none;
    opacity: 0.75;
  }

  .nsw-atmo[data-atmo~="rain"] {
    background-image: repeating-linear-gradient(102deg, transparent 0 9px, rgba(255, 255, 255, 0.26) 9px 10px, transparent 10px 19px);
    animation: nsw-rain 900ms linear infinite;
  }

  .nsw-atmo[data-atmo~="snow"] {
    background-image: radial-gradient(circle, rgba(255, 255, 255, 0.8) 1px, transparent 1.6px), radial-gradient(circle, rgba(255, 255, 255, 0.5) 1px, transparent 1.6px);
    background-size: 26px 26px, 44px 44px;
    background-position: 0 0, 14px 20px;
    animation: nsw-snow 9s linear infinite;
  }

  .nsw-atmo[data-atmo~="dust"] {
    background-image: radial-gradient(circle, rgba(255, 255, 255, 0.35) 1px, transparent 1.4px);
    background-size: 36px 42px;
    animation: nsw-snow 16s linear infinite;
  }

  .nsw-atmo[data-atmo~="film"] {
    background-image: repeating-radial-gradient(circle at 30% 40%, rgba(255, 255, 255, 0.05) 0 1px, transparent 1px 3px);
    mix-blend-mode: overlay;
  }

  @keyframes nsw-rain {
    from { background-position: 0 0; }
    to { background-position: -36px 180px; }
  }

  @keyframes nsw-snow {
    from { background-position: 0 0; }
    to { background-position: 20px 180px; }
  }

  .nsw-emblem {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 34%;
    aspect-ratio: 1;
    border: 3px solid rgba(255, 255, 255, 0.72);
    border-radius: 50%;
    transform: translate(-50%, -50%);
    box-shadow: 0 0 0 8px rgba(255, 255, 255, 0.12), inset 0 0 0 10px rgba(0, 0, 0, 0.35);
  }

  .nsw-disc {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 44%;
    aspect-ratio: 1;
    border-radius: 50%;
    background-size: cover;
    background-position: center;
    transform: translate(-50%, -50%);
    mask-image: radial-gradient(circle, transparent 0 8%, #000 9%);
    -webkit-mask-image: radial-gradient(circle, transparent 0 8%, #000 9%);
    animation: nsw-spin 24s linear infinite;
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.25);
  }

  @keyframes nsw-spin {
    to { transform: translate(-50%, -50%) rotate(360deg); }
  }

  .nsw-words {
    position: absolute;
    inset: auto 8% 12%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    text-align: center;
    text-shadow: 0 2px 18px rgba(0, 0, 0, 0.55);
  }

  .nsw-words[data-style="none"] {
    display: none;
  }

  .nsw-word {
    font-size: clamp(15px, 3.4vh, 26px);
    font-weight: 750;
    letter-spacing: -0.03em;
    line-height: 1.05;
    color: #fff;
  }

  .nsw-word[data-style="caption"],
  .nsw-word[data-style="whisper"] {
    font-family: Georgia, "Times New Roman", serif;
    font-style: italic;
    font-weight: 500;
  }

  .nsw-word[data-style="poster"] {
    text-transform: uppercase;
    letter-spacing: 0.02em;
    font-weight: 800;
  }

  .nsw-word[data-style="chrome-type"],
  .nsw-word[data-style="extrude"] {
    background: linear-gradient(180deg, #fff 20%, #9fb4d8 50%, #fff 80%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }

  .nsw-words small {
    font-size: clamp(9px, 1.5vh, 12px);
    font-weight: 500;
    letter-spacing: 0.04em;
    color: rgba(255, 255, 255, 0.72);
  }

  .nsw-credit {
    position: absolute;
    right: 8px;
    bottom: 6px;
    font-size: 8px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: lowercase;
    color: rgba(255, 255, 255, 0.62);
  }

  .nsw-controls {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .nsw-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .nsw-rowSplit {
    flex-wrap: wrap;
  }

  .nsw-label {
    flex: none;
    width: 52px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--nsw-ink-3);
  }

  .nsw-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .nsw-chip {
    height: 26px;
    padding: 0 10px;
    border: 0;
    border-radius: 999px;
    background: var(--nsw-tint);
    color: var(--nsw-ink-2);
    font: inherit;
    font-size: 11px;
    font-weight: 550;
    cursor: pointer;
  }

  .nsw-chip[data-active] {
    background: var(--nsw-accent);
    color: #04182c;
    font-weight: 650;
  }

  .nsw-field {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .nsw-segment {
    display: flex;
    gap: 2px;
    padding: 3px;
    border-radius: 999px;
    background: var(--nsw-tint);
  }

  .nsw-segment button {
    height: 26px;
    padding: 0 10px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--nsw-ink-3);
    font: inherit;
    font-size: 11px;
    font-weight: 550;
    cursor: pointer;
  }

  .nsw-segment button[data-active] {
    background: var(--nsw-raised);
    color: var(--nsw-ink);
  }

  .nsw-watchWrap {
    margin-inline-start: auto;
  }

  .nsw-watch {
    height: 36px;
    padding: 0 18px;
    border: 0;
    border-radius: 999px;
    background: var(--nsw-accent);
    color: #04182c;
    font: inherit;
    font-size: 13px;
    font-weight: 650;
    cursor: pointer;
  }

  .nsw-note {
    margin: 0;
    font-size: 11px;
    line-height: 1.5;
    color: var(--nsw-ink-3);
  }

  .nsw-mini {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 14px;
    background: var(--nsw-tint);
  }

  .nsw-thumbMini {
    width: 36px;
    height: 36px;
  }

  .nsw-miniTransport {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .nsw-miniTransport button {
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--nsw-ink);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }

  .nsw-miniTransport .nsw-play {
    background: var(--nsw-ink);
    color: var(--nsw-raised);
    font-size: 11px;
  }

  .nsw-progress {
    flex: 1;
    height: 3px;
    overflow: hidden;
    border-radius: 2px;
    background: color-mix(in srgb, var(--nsw-ink) 20%, transparent);
  }

  .nsw-progress span {
    display: block;
    width: 34%;
    height: 100%;
    border-radius: inherit;
    background: var(--nsw-ink);
    transition: width 180ms linear;
  }

  .nsw-progress[data-live] span {
    width: auto;
    animation: none;
  }

  .nsw-progress:not([data-live]) span {
    animation: nsw-progress 4s ease-in-out infinite alternate;
  }

  @keyframes nsw-progress {
    from { width: 12%; }
    to { width: 72%; }
  }

  .nsw-creditMini {
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: lowercase;
    color: var(--nsw-ink-3);
  }

  .nsw-toast {
    margin: 0;
    font-size: 11px;
    color: var(--nsw-accent);
  }

  .nsw-empty {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--nsw-ink-2);
  }

  .nsw-emptyMain {
    margin: auto;
    padding: 40px 0;
    font-size: 14px;
  }

  @media (max-width: 820px) {
    .nsw-layer {
      padding: 0;
    }

    .nsw-shell {
      width: 100%;
      height: 100%;
      max-height: none;
      border-radius: 0;
    }

    .nsw-body {
      display: flex;
      flex-direction: column;
      overflow-y: auto;
    }

    .nsw-queue {
      order: 2;
      padding: 0 14px 20px;
      border-inline-end: 0;
    }

    .nsw-list {
      max-height: 220px;
    }

    .nsw-main {
      order: 1;
      overflow: visible;
      padding: 0 14px 14px;
    }

    .nsw-preview {
      height: min(260px, 36vh);
    }

    .nsw-label {
      width: 44px;
    }

    .nsw-watchWrap {
      margin-inline-start: 0;
      flex-basis: 100%;
    }

    .nsw-watch {
      width: 100%;
    }

    .nsw-creditMini {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .nsw-bars i,
    .nsw-preview[data-bg="duo"] .nsw-tone,
    .nsw-atmo,
    .nsw-disc,
    .nsw-progress span {
      animation: none;
    }
  }
</style>
