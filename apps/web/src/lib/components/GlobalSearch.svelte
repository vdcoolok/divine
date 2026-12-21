<script lang="ts">
  import { flushSync } from "svelte";
  import { appState, onStateChange, openArtist } from "../state.ts";
  import { searchTracks, searchArtists } from "../api.ts";
  import type { DivineTrack, DivineArtist } from "../api.ts";
  import { playNow } from "../player.ts";
  import Icon from "./Icon.svelte";

  const RECENT_KEY = "divine.search.recent";
  const MAX_RECENT = 8;
  const MIN_QUERY = 2;
  const DEBOUNCE_MS = 160;

  type SearchOption =
    | { kind: "recent"; term: string }
    | { kind: "artist"; artist: DivineArtist }
    | { kind: "track"; track: DivineTrack; trackIndex: number };

  function readRecent(): string[] {
    try {
      const raw = window.localStorage.getItem(RECENT_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === "string" && v.trim().length > 0).slice(0, MAX_RECENT)
        : [];
    } catch {
      return [];
    }
  }

  function writeRecent(values: string[]) {
    try {
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(values.slice(0, MAX_RECENT)));
    } catch {}
  }

  function errorMessage(e: unknown, fallback: string): string {
    if (typeof e === "string" && e.trim()) return e;
    if (e && typeof e === "object" && "message" in e) {
      const m = (e as { message?: unknown }).message;
      if (typeof m === "string" && m.trim()) return m;
    }
    return fallback;
  }

  let expanded = $state(false);
  let query = $state("");
  let recent = $state<string[]>(readRecent());
  let artists = $state<DivineArtist[]>([]);
  let tracks = $state<DivineTrack[]>([]);
  let loading = $state(false);
  let error = $state("");
  let hasSearched = $state(false);
  let activeIndex = $state(-1);
  let isLandscape = $state(appState.isLandscape);
  let vvHeight = $state(0);
  let vvTop = $state(0);

  let rootEl: HTMLDivElement | undefined = $state();
  let triggerEl: HTMLButtonElement | undefined = $state();
  let inputEl: HTMLInputElement | undefined = $state();

  let searchToken = 0;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;

  const trimmedQuery = $derived(query.trim());

  const options = $derived.by<SearchOption[]>(() => {
    if (trimmedQuery.length < MIN_QUERY) {
      return recent.map((term) => ({ kind: "recent" as const, term }));
    }
    return [
      ...artists.map((artist) => ({ kind: "artist" as const, artist })),
      ...tracks.map((track, trackIndex) => ({ kind: "track" as const, track, trackIndex })),
    ];
  });

  const activeOptionId = $derived(
    activeIndex >= 0 && activeIndex < options.length ? optionId(activeIndex) : undefined,
  );

  function optionId(index: number): string {
    return `gs-option-${index}`;
  }

  function remember(value: string) {
    const clean = value.trim();
    if (!clean) return;
    recent = [clean, ...recent.filter((v) => v.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_RECENT);
    writeRecent(recent);
  }

  function clearRecent() {
    recent = [];
    writeRecent([]);
    activeIndex = -1;
  }

  function cancelPending() {
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer);
      debounceTimer = undefined;
    }
  }

  function clearResults() {
    artists = [];
    tracks = [];
    error = "";
    loading = false;
    hasSearched = false;
    activeIndex = -1;
  }

  async function runSearch(raw: string, token = ++searchToken) {
    const q = raw.trim();
    if (q.length < MIN_QUERY) return;
    loading = true;
    error = "";
    hasSearched = true;
    try {
      const [trackRes, artistRes] = await Promise.allSettled([
        searchTracks(q, 24),
        searchArtists(q, 6),
      ]);
      if (token !== searchToken) return;
      const foundArtists = artistRes.status === "fulfilled" ? artistRes.value ?? [] : [];
      const foundTracks = trackRes.status === "fulfilled" ? trackRes.value ?? [] : [];
      artists = foundArtists;
      tracks = foundTracks;
      activeIndex = -1;
      if (trackRes.status === "rejected" && foundArtists.length === 0) {
        error = errorMessage(trackRes.reason, "Search failed. Try again.");
      } else if (artistRes.status === "rejected" && foundTracks.length === 0) {
        error = errorMessage(artistRes.reason, "Search failed. Try again.");
      }
    } catch (e) {
      if (token !== searchToken) return;
      artists = [];
      tracks = [];
      error = errorMessage(e, "Search failed. Try again.");
    } finally {
      if (token === searchToken) loading = false;
    }
  }

  function open() {
    if (expanded) return;
    expanded = true;
    activeIndex = -1;
    flushSync();
    inputEl?.focus({ preventScroll: true });
  }

  function collapse(restoreFocus: boolean) {
    if (!expanded) return;
    cancelPending();
    searchToken += 1;
    expanded = false;
    query = "";
    clearResults();
    if (restoreFocus) {
      flushSync();
      triggerEl?.focus({ preventScroll: true });
    }
  }

  function onInput() {
    cancelPending();
    activeIndex = -1;
    const q = query.trim();
    const token = ++searchToken;
    if (q.length < MIN_QUERY) {
      clearResults();
      return;
    }
    artists = [];
    tracks = [];
    error = "";
    loading = true;
    hasSearched = true;
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined;
      if (token !== searchToken) return;
      void runSearch(q, token);
    }, DEBOUNCE_MS);
  }

  function clearQuery() {
    cancelPending();
    searchToken += 1;
    query = "";
    clearResults();
    inputEl?.focus({ preventScroll: true });
  }

  function selectRecent(term: string) {
    remember(term);
    query = term;
    activeIndex = -1;
    inputEl?.focus({ preventScroll: true });
    void runSearch(term);
  }

  function activate(option: SearchOption) {
    if (option.kind === "recent") {
      selectRecent(option.term);
      return;
    }
    const term = query.trim();
    if (term) remember(term);
    if (option.kind === "artist") {
      const { name, id } = option.artist;
      collapse(false);
      openArtist(name, id);
      return;
    }
    const queue = tracks.slice();
    const index = option.trackIndex;
    collapse(false);
    playNow(option.track, queue, index).catch((e) => {
      console.error("Divine: search playback failed", e);
    });
  }

  function moveActive(delta: number) {
    const count = options.length;
    if (count === 0) return;
    const next = activeIndex < 0
      ? (delta > 0 ? 0 : count - 1)
      : (activeIndex + delta + count) % count;
    activeIndex = next;
    requestAnimationFrame(() => {
      const el = document.getElementById(optionId(next));
      el?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }

  function onPanelKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveActive(1);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      moveActive(-1);
      return;
    }
    if (e.key === "Enter") {
      const option = activeIndex >= 0 ? options[activeIndex] : undefined;
      if (option) {
        e.preventDefault();
        activate(option);
      } else if (trimmedQuery.length >= MIN_QUERY) {
        e.preventDefault();
        remember(trimmedQuery);
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      collapse(true);
    }
  }

  function sourceLabel(source: string): string {
    if (source === "youtube_music") return "YouTube Music";
    if (source === "spotify") return "Spotify";
    return "Local";
  }

  function formatTime(ms: number): string {
    const total = Math.max(0, Math.floor((ms || 0) / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  $effect(() => {
    const sync = () => {
      isLandscape = appState.isLandscape;
    };
    sync();
    return onStateChange(sync);
  });

  $effect(() => {
    const viewport = window.visualViewport;
    const update = () => {
      vvHeight = viewport?.height ?? window.innerHeight;
      vvTop = viewport?.offsetTop ?? 0;
    };
    update();
    window.addEventListener("resize", update);
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    return () => {
      window.removeEventListener("resize", update);
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
    };
  });

  $effect(() => {
    if (!expanded) return;
    const onPointerDown = (e: PointerEvent) => {
      const root = rootEl;
      if (!root) return;
      if (e.target instanceof Node && root.contains(e.target)) return;
      collapse(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      collapse(true);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  });

  $effect(() => {
    return () => {
      cancelPending();
      searchToken += 1;
    };
  });
</script>

<div
  bind:this={rootEl}
  class="global-search"
  class:expanded
  class:landscape={isLandscape}
  style="--gs-vv-height:{vvHeight || 720}px; --gs-vv-top:{vvTop}px;"
>
  {#if !expanded}
    <button
      bind:this={triggerEl}
      type="button"
      class="gs-trigger"
      aria-label="Open search"
      aria-haspopup="dialog"
      aria-expanded="false"
      onclick={open}
    >
      <Icon name="search" size={18} />
      <span class="gs-trigger-text">Search</span>
    </button>
  {:else}
    <div
      class="gs-panel"
      role="dialog"
      aria-label="Global search"
      tabindex="-1"
      onkeydown={onPanelKeyDown}
    >
      <div class="gs-bar">
        <span class="gs-glyph" aria-hidden="true"><Icon name="search" size={18} /></span>
        <input
          bind:this={inputEl}
          class="gs-input"
          type="search"
          role="combobox"
          aria-label="Search songs and artists"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-haspopup="listbox"
          aria-controls={options.length > 0 ? "gs-search-listbox" : undefined}
          aria-activedescendant={activeOptionId}
          placeholder="Songs, artists…"
          bind:value={query}
          oninput={onInput}
          inputmode="search"
          enterkeyhint="search"
          autocomplete="off"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
        />
        {#if query.length > 0}
          <button
            type="button"
            class="gs-icon-btn"
            aria-label="Clear search"
            onclick={clearQuery}
          >
            <Icon name="close" size={14} />
          </button>
        {/if}
        <button
          type="button"
          class="gs-icon-btn gs-close-btn"
          aria-label="Close search"
          onclick={() => collapse(true)}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      <div class="gs-body">
        {#if trimmedQuery.length < MIN_QUERY}
          {#if recent.length > 0}
            <div class="gs-group-head">
              <span class="gs-section-label">Recent searches</span>
              <button type="button" class="gs-text-btn" onclick={clearRecent}>Clear</button>
            </div>
            <div id="gs-search-listbox" class="gs-list" role="listbox" aria-label="Recent searches">
              {#each recent as term, i (term)}
                {@const idx = i}
                <button
                  type="button"
                  id={optionId(idx)}
                  class="gs-option"
                  class:active-option={activeIndex === idx}
                  role="option"
                  aria-selected={activeIndex === idx}
                  tabindex="-1"
                  onpointermove={(e) => { if (e.pointerType === "mouse") activeIndex = idx; }}
                  onclick={() => selectRecent(term)}
                >
                  <span class="gs-cover gs-recent-cover" aria-hidden="true">
                    <Icon name="search" size={16} />
                  </span>
                  <span class="gs-opt-copy">
                    <span class="gs-opt-title">{term}</span>
                  </span>
                </button>
              {/each}
            </div>
          {:else}
            <div class="gs-state">
              <strong>Search Divine</strong>
              <span>Type at least 2 characters to find songs and artists.</span>
            </div>
          {/if}
        {:else if loading}
          <div class="gs-skeleton" aria-live="polite" aria-label="Searching">
            {#each Array(4) as _, i (i)}
              <div class="gs-skel-row">
                <span class="gs-skel-art"></span>
                <span class="gs-skel-copy">
                  <span class="gs-skel-line"></span>
                  <span class="gs-skel-line short"></span>
                </span>
              </div>
            {/each}
          </div>
        {:else if error}
          <div class="gs-state" role="alert">
            <strong>Search failed</strong>
            <span>{error}</span>
            <button type="button" class="gs-retry" onclick={() => runSearch(query)}>Try again</button>
          </div>
        {:else if hasSearched && artists.length === 0 && tracks.length === 0}
          <div class="gs-state">
            <strong>No results for “{trimmedQuery}”</strong>
            <span>Check the spelling or try another artist or song.</span>
          </div>
        {:else if artists.length > 0 || tracks.length > 0}
          <div id="gs-search-listbox" class="gs-list" role="listbox" aria-label="Search results">
            {#if artists.length > 0}
              <div class="gs-group" role="group" aria-label="Artists">
                <div class="gs-group-head gs-group-head-inner" aria-hidden="true">
                  <span class="gs-section-label">Artists</span>
                </div>
                {#each artists as artist, i (artist.id + ":" + i)}
                  {@const idx = i}
                  <button
                    type="button"
                    id={optionId(idx)}
                    class="gs-option"
                    class:active-option={activeIndex === idx}
                    role="option"
                    aria-selected={activeIndex === idx}
                    tabindex="-1"
                    onpointermove={(e) => { if (e.pointerType === "mouse") activeIndex = idx; }}
                    onclick={() => activate({ kind: "artist", artist })}
                  >
                    <span class="gs-cover gs-round" aria-hidden="true">
                      {#if artist.thumbnail}
                        <img src={artist.thumbnail} alt="" draggable="false" loading="lazy" />
                      {:else}
                        <Icon name="user" size={18} />
                      {/if}
                    </span>
                    <span class="gs-opt-copy">
                      <span class="gs-opt-title">{artist.name}</span>
                      <span class="gs-opt-sub">{sourceLabel(artist.source)}</span>
                    </span>
                    <span class="gs-opt-meta">Artist</span>
                  </button>
                {/each}
              </div>
            {/if}
            {#if tracks.length > 0}
              <div class="gs-group" role="group" aria-label="Tracks">
                <div class="gs-group-head gs-group-head-inner" aria-hidden="true">
                  <span class="gs-section-label">Tracks</span>
                  <span class="gs-section-count">{tracks.length}</span>
                </div>
                {#each tracks as track, ti (track.id + ":" + ti)}
                  {@const idx = artists.length + ti}
                  <button
                    type="button"
                    id={optionId(idx)}
                    class="gs-option"
                    class:active-option={activeIndex === idx}
                    role="option"
                    aria-selected={activeIndex === idx}
                    tabindex="-1"
                    onpointermove={(e) => { if (e.pointerType === "mouse") activeIndex = idx; }}
                    onclick={() => activate({ kind: "track", track, trackIndex: ti })}
                  >
                    <span class="gs-cover" aria-hidden="true">
                      {#if track.thumbnail}
                        <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
                      {:else}
                        <Icon name="music" size={18} />
                      {/if}
                    </span>
                    <span class="gs-opt-copy">
                      <span class="gs-opt-title">{track.title}</span>
                      <span class="gs-opt-sub">
                        {track.artist}{track.album ? ` · ${track.album}` : ""}
                      </span>
                    </span>
                    <span class="gs-opt-meta">{formatTime(track.duration_ms)}</span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .global-search {
    position: fixed;
    top: calc(var(--gs-vv-top, 0px) + env(safe-area-inset-top, 0px) + 10px);
    right: calc(12px + env(safe-area-inset-right, 0px));
    z-index: 95;
    display: flex;
    justify-content: flex-end;
    pointer-events: none;
    --gs-right: calc(12px + env(safe-area-inset-right, 0px));
    --gs-bottom-clearance: calc(96px + env(safe-area-inset-bottom, 0px));
  }

  .global-search.landscape {
    --dock-gutter: calc(72px + env(safe-area-inset-right, 0px));
    --gs-right: calc(var(--dock-gutter) + 8px);
    right: var(--gs-right);
    --gs-bottom-clearance: 16px;
  }

  @media (orientation: landscape) and (min-width: 1100px) {
    .global-search.landscape {
      --dock-gutter: calc(92px + env(safe-area-inset-right, 0px));
    }
  }

  .gs-trigger {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    height: 40px;
    padding: 0 14px;
    border: 1px solid var(--chrome-border, rgba(255, 255, 255, 0.1));
    border-radius: 20px;
    background: var(--glass-chrome, rgba(28, 28, 28, 0.82));
    box-shadow: var(--shadow-float);
    backdrop-filter: blur(calc(22px * var(--bg-blur-scale, 1))) saturate(150%);
    -webkit-backdrop-filter: blur(calc(22px * var(--bg-blur-scale, 1))) saturate(150%);
    color: var(--text-2, #8c8c87);
    font-size: 13.5px;
    font-weight: 650;
    cursor: pointer;
    transition:
      background-color 150ms ease,
      border-color 150ms ease,
      color 150ms ease,
      transform 110ms cubic-bezier(0.2, 0, 0, 1);
  }

  .gs-trigger:hover {
    background: var(--glass-hover, rgba(40, 40, 40, 0.86));
    border-color: var(--chrome-border-strong, rgba(255, 255, 255, 0.18));
    color: var(--text, #f2f2ee);
  }

  .gs-trigger:active {
    transform: scale(0.96);
  }

  .gs-panel {
    pointer-events: auto;
    width: min(520px, calc(100vw - var(--gs-right, 24px) - 12px));
    max-height: min(
      620px,
      calc(
        var(--gs-vv-height, 100dvh) - var(--gs-vv-top, 0px) -
          env(safe-area-inset-top, 0px) - 20px - var(--gs-bottom-clearance)
      )
    );
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
    border: 1px solid var(--chrome-border, rgba(255, 255, 255, 0.1));
    border-radius: 22px;
    background: var(--glass-panel, rgba(22, 22, 22, 0.9));
    box-shadow:
      var(--shadow-float),
      var(--glass-shadow, 0 24px 60px rgba(0, 0, 0, 0.55));
    backdrop-filter: blur(calc(28px * var(--bg-blur-scale, 1))) saturate(150%);
    -webkit-backdrop-filter: blur(calc(28px * var(--bg-blur-scale, 1))) saturate(150%);
    animation: gs-panel-in 180ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .gs-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 54px;
    padding: 8px 10px 8px 16px;
    border-bottom: 1px solid var(--chrome-border-soft, rgba(255, 255, 255, 0.07));
    flex-shrink: 0;
  }

  .gs-glyph {
    display: flex;
    flex-shrink: 0;
    color: var(--text-2, #8c8c87);
  }

  .gs-input {
    flex: 1;
    min-width: 0;
    height: 38px;
    margin: 0;
    padding: 0;
    border: none;
    border-radius: 0;
    background: transparent;
    color: var(--text, #f2f2ee);
    font-size: 16px;
    font-weight: 500;
    line-height: 1.2;
    outline: none;
    box-shadow: none;
    appearance: none;
    -webkit-appearance: none;
    -webkit-user-select: text;
    user-select: text;
  }

  .gs-input::placeholder {
    color: var(--ink-faint, rgba(242, 242, 238, 0.38));
  }

  .gs-input::-webkit-search-cancel-button,
  .gs-input::-webkit-search-decoration,
  .gs-input::-webkit-search-results-button,
  .gs-input::-webkit-search-results-decoration {
    display: none;
    -webkit-appearance: none;
  }

  .gs-icon-btn {
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--chrome-fill, rgba(242, 242, 238, 0.07));
    color: var(--text-2, #8c8c87);
    cursor: pointer;
    transition:
      background-color 140ms ease,
      color 140ms ease,
      transform 110ms cubic-bezier(0.2, 0, 0, 1);
  }

  .gs-icon-btn:hover {
    background: var(--chrome-fill-stronger, rgba(242, 242, 238, 0.13));
    color: var(--text, #f2f2ee);
  }

  .gs-icon-btn:active {
    transform: scale(0.92);
  }

  .gs-close-btn {
    background: transparent;
  }

  .gs-body {
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding: 6px 8px 10px;
    scrollbar-width: thin;
    scrollbar-color: var(--scroll-thumb, rgba(255, 255, 255, 0.16)) transparent;
  }

  .gs-body::-webkit-scrollbar {
    width: 6px;
  }

  .gs-body::-webkit-scrollbar-thumb {
    border-radius: 3px;
    background: var(--scroll-thumb, rgba(255, 255, 255, 0.16));
  }

  .gs-group-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 8px 6px;
  }

  .gs-group-head-inner {
    padding: 8px 8px 4px;
  }

  .gs-section-label {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 1.2px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .gs-section-count {
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-faint, rgba(242, 242, 238, 0.4));
  }

  .gs-text-btn {
    padding: 4px 2px;
    border: none;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font-size: 12.5px;
    font-weight: 650;
    cursor: pointer;
  }

  .gs-text-btn:hover {
    color: var(--text, #f2f2ee);
  }

  .gs-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .gs-group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .gs-group + .gs-group {
    margin-top: 4px;
  }

  .gs-option {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 8px;
    border: none;
    border-radius: 12px;
    background: transparent;
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    transition:
      background-color 120ms linear,
      box-shadow 120ms linear,
      transform 110ms cubic-bezier(0.2, 0, 0, 1);
  }

  .gs-option:hover {
    background: var(--chrome-fill, rgba(255, 255, 255, 0.055));
  }

  .gs-option:active {
    transform: scale(0.992);
  }

  .gs-option.active-option {
    background: var(--chrome-fill-active, rgba(255, 255, 255, 0.085));
    box-shadow: inset 0 0 0 1px var(--chrome-border, rgba(255, 255, 255, 0.07));
  }

  .gs-option.active-option .gs-cover {
    border-color: rgba(255, 69, 58, 0.55);
    box-shadow: 0 0 0 1px rgba(255, 69, 58, 0.22);
    color: var(--accent-red, #ff453a);
  }

  .gs-option.active-option .gs-opt-meta {
    color: var(--accent-red, #ff453a);
  }

  .gs-cover {
    width: 42px;
    height: 42px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    border: 1px solid transparent;
    border-radius: 10px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text-2, #8c8c87);
    transition:
      border-color 120ms linear,
      box-shadow 120ms linear,
      color 120ms linear;
  }

  .gs-cover.gs-round {
    border-radius: 50%;
  }

  .gs-recent-cover {
    border-radius: 50%;
    background: var(--chrome-fill, rgba(242, 242, 238, 0.055));
    box-shadow: none;
  }

  .gs-cover img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .gs-opt-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .gs-opt-title {
    font-size: 14px;
    font-weight: 650;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .gs-opt-sub {
    font-size: 12px;
    line-height: 1.2;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .gs-opt-meta {
    flex-shrink: 0;
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-muted, rgba(242, 242, 238, 0.42));
    font-variant-numeric: tabular-nums;
    transition: color 120ms linear;
  }

  .gs-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 24px 16px 28px;
    text-align: center;
    color: var(--text-2, #8c8c87);
    font-size: 13px;
    line-height: 1.4;
  }

  .gs-state strong {
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 650;
  }

  .gs-retry {
    min-height: 36px;
    margin-top: 6px;
    padding: 0 16px;
    border: none;
    border-radius: 18px;
    background: var(--chrome-fill-strong, rgba(242, 242, 238, 0.1));
    color: var(--text, #f2f2ee);
    font-size: 13px;
    font-weight: 650;
    cursor: pointer;
  }

  .gs-retry:hover {
    background: var(--chrome-fill-stronger, rgba(242, 242, 238, 0.16));
  }

  .gs-skeleton {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 4px 0;
  }

  .gs-skel-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 8px;
  }

  .gs-skel-art {
    width: 42px;
    height: 42px;
    flex-shrink: 0;
    border-radius: 10px;
    background: var(--skeleton-gradient, var(--skeleton-gradient));
    background-size: 200% 100%;
    animation: gs-shimmer 1.2s ease-in-out infinite;
  }

  .gs-skel-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .gs-skel-line {
    width: 62%;
    height: 10px;
    border-radius: 5px;
    background: var(--skeleton-gradient, var(--skeleton-gradient));
    background-size: 200% 100%;
    animation: gs-shimmer 1.2s ease-in-out infinite;
  }

  .gs-skel-line.short {
    width: 38%;
  }

  @keyframes gs-panel-in {
    from {
      opacity: 0;
      transform: translateY(-6px) scale(0.985);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes gs-shimmer {
    from {
      background-position: 100% 0;
    }
    to {
      background-position: -100% 0;
    }
  }

  @media (orientation: portrait) and (max-width: 720px) {
    .gs-trigger {
      width: 44px;
      height: 44px;
      padding: 0;
      border-radius: 50%;
    }

    .gs-trigger-text {
      display: none;
    }

    .global-search.expanded {
      left: calc(12px + env(safe-area-inset-left, 0px));
      right: calc(12px + env(safe-area-inset-right, 0px));
      justify-content: stretch;
      --gs-right: calc(12px + env(safe-area-inset-right, 0px));
    }

    .global-search.expanded .gs-panel {
      width: 100%;
      border-radius: 20px;
    }
  }

  @media (orientation: landscape) and (max-width: 720px) {
    .gs-trigger {
      height: 40px;
      padding: 0 12px;
    }
  }

  @media (orientation: landscape) and (max-height: 540px) {
    .gs-panel {
      border-radius: 18px;
    }

    .gs-bar {
      min-height: 48px;
      padding: 6px 8px 6px 14px;
    }

    .gs-body {
      padding: 4px 6px 6px;
    }

    .gs-option {
      gap: 8px;
      padding: 5px 7px;
      border-radius: 10px;
    }

    .gs-cover {
      width: 36px;
      height: 36px;
      border-radius: 8px;
    }

    .gs-opt-title {
      font-size: 13.5px;
    }

    .gs-opt-sub {
      font-size: 11.5px;
    }

    .gs-group-head {
      padding: 7px 7px 4px;
    }

    .gs-group-head-inner {
      padding: 6px 7px 3px;
    }

    .gs-skel-row {
      padding: 5px 7px;
    }

    .gs-skel-art {
      width: 36px;
      height: 36px;
      border-radius: 8px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .gs-panel,
    .gs-skel-art,
    .gs-skel-line {
      animation: none !important;
    }

    .gs-trigger,
    .gs-option,
    .gs-icon-btn {
      transition: none !important;
    }
  }</style>
