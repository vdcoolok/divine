<script lang="ts">
  import { appState, onStateChange, openArtist, openAlbum } from "../state.ts";
  import { searchTracks, searchArtists, searchMonochromeCatalog } from "../api.ts";
  import type { DivineTrack, DivineArtist, DivineAlbum, MonochromeCatalog } from "../api.ts";
  import { playNow, createRadioSource } from "../player.ts";
  import { playMiniLanding } from "../miniLanding.ts";
  import { trackMenuAction } from "../trackMenu.svelte.ts";
  import Icon from "./Icon.svelte";
  import FluidGlassTabs from "./FluidGlassTabs.svelte";
  import FluidGlassSearch from "./FluidGlassSearch.svelte";
  import { settingsStore } from "../settings.svelte.ts";

  const RECENT_KEY = "divine.search.recent";
  const MAX_RECENT = 8;

  function readRecent(): string[] {
    try {
      const raw = window.localStorage.getItem(RECENT_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string").slice(0, MAX_RECENT) : [];
    } catch {
      return [];
    }
  }

  function writeRecent(values: string[]) {
    try {
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(values.slice(0, MAX_RECENT)));
    } catch {}
  }

  let query = $state("");
  let submitted = $state("");
  let results = $state<DivineTrack[]>([]);
  let artists = $state<DivineArtist[]>([]);
  let mono = $state<MonochromeCatalog>({ tracks: [], artists: [], releases: [] });
  type ProviderFilter = "all" | "monochrome" | "youtube_music" | "apple_music";
  const fluidTheme = $derived(settingsStore.value?.theme === "fluid");
  let provider = $state<ProviderFilter>("all");
  let loading = $state(false);
  let error = $state("");
  let hasSearched = $state(false);
  let recent = $state<string[]>(readRecent());
  let activeTrackId = $state<string | null>(null);
  let isPlaying = $state(false);
  let isLandscape = $state(appState.isLandscape);
  let youtubeConnected = $state(false);
  let spotifyConnected = $state(false);
  let searchToken = 0;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let inputEl: HTMLInputElement | null = null;
  let searchResetEpoch = $state(0);

  type GlassHit =
    | { kind: "track"; track: DivineTrack }
    | { kind: "artist"; artist: DivineArtist }
    | { kind: "album"; album: DivineAlbum };
  const glassHits = new Map<string, GlassHit>();

  function glassResultItem(hit: GlassHit) {
    if (hit.kind === "track") {
      return {
        value: `track:${hit.track.id}`,
        label: hit.track.title,
        description: `Song${hit.track.artist ? ` · ${hit.track.artist}` : ""}`,
        icon: "music",
      };
    }
    if (hit.kind === "artist") {
      return {
        value: `artist:${hit.artist.id || hit.artist.name}`,
        label: hit.artist.name,
        description: "Artist",
        icon: "user",
      };
    }
    return {
      value: `album:${hit.album.id}`,
      label: hit.album.title,
      description: `Album${hit.album.artist ? ` · ${hit.album.artist}` : ""}`,
      icon: "disc-3",
    };
  }

  async function searchGlassLayers(q: string, signal: AbortSignal) {
    const clean = q.trim();
    if (clean.length < 2) return [];
    try {
      const [tracksRes, artistsRes, monoRes] = await Promise.allSettled([
        searchTracks(clean, 20),
        searchArtists(clean, 8),
        searchMonochromeCatalog(clean, 16),
      ]);
      if (signal.aborted) return [];
      const items: ReturnType<typeof glassResultItem>[] = [];
      const seen = new Set<string>();
      const pushHit = (hit: GlassHit) => {
        const item = glassResultItem(hit);
        if (seen.has(item.value)) return;
        seen.add(item.value);
        glassHits.set(item.value, hit);
        items.push(item);
      };
      const trackList = [
        ...(tracksRes.status === "fulfilled" ? tracksRes.value ?? [] : []),
        ...(monoRes.status === "fulfilled" ? monoRes.value?.tracks ?? [] : []),
      ];
      for (const track of trackList) {
        if (!track?.id) continue;
        pushHit({ kind: "track", track });
      }
      const artistList = [
        ...(artistsRes.status === "fulfilled" ? artistsRes.value ?? [] : []),
        ...(monoRes.status === "fulfilled" ? monoRes.value?.artists ?? [] : []),
      ];
      for (const artist of artistList) {
        if (!artist?.name) continue;
        pushHit({ kind: "artist", artist });
      }
      for (const album of monoRes.status === "fulfilled" ? monoRes.value?.releases ?? [] : []) {
        if (!album?.id) continue;
        pushHit({ kind: "album", album });
      }
      return items;
    } catch {
      return [];
    }
  }

  const glassLayers = [
    {
      value: "music",
      label: "Music",
      icon: "music",
      search: searchGlassLayers,
    },
  ];

  function handleGlassAction(item: { value: string }) {
    const hit = glassHits.get(item.value);
    if (!hit) return;
    if (hit.kind === "track") {
      const pool = allTracks.length > 0 ? allTracks : [hit.track];
      const index = Math.max(0, pool.findIndex((track) => track.id === hit.track.id));
      playTrack(hit.track, index);
    } else if (hit.kind === "artist") {
      openArtist(hit.artist.name, hit.artist.id);
    } else {
      openAlbum(hit.album.title, hit.album.artist || null, hit.album.id);
    }
  }

  function handleGlassQuery(value: string) {
    if (query === value) return;
    query = value;
    onInput();
  }

  const suggestions = [
    { label: "Trending", q: "top songs 2026" },
    { label: "Lo-fi", q: "lofi hip hop" },
    { label: "Chill", q: "chill mix" },
    { label: "Hits", q: "pop hits" },
  ];

  const allArtists = $derived.by(() => {
    const seen = new Set<string>();
    const out: DivineArtist[] = [];
    for (const artist of [...artists, ...(mono.artists ?? [])]) {
      const key = artist.id || artist.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(artist);
    }
    return out;
  });

  const allTracks = $derived.by(() => {
    const seen = new Set<string>();
    const out: DivineTrack[] = [];
    for (const track of [...results, ...(mono.tracks ?? [])]) {
      if (seen.has(track.id)) continue;
      seen.add(track.id);
      out.push(track);
    }
    return out;
  });

  const visibleTracks = $derived.by(() => {
    if (provider === "monochrome") {
      const catalog = (mono.tracks ?? []).slice();
      return catalog.length > 0 ? catalog : allTracks.filter((track) => track.source === "monochrome");
    }
    if (provider === "youtube_music") {
      return allTracks.filter((track) => track.source === "youtube_music");
    }
    if (provider === "apple_music") {
      return allTracks.filter((track) => track.source === "apple_music");
    }
    return allTracks;
  });

  const visibleArtists = $derived.by(() => {
    if (provider === "monochrome") {
      const catalog = (mono.artists ?? []).slice();
      return catalog.length > 0 ? catalog : allArtists.filter((artist) => artist.source === "monochrome");
    }
    if (provider === "youtube_music") {
      return allArtists.filter((artist) => artist.source === "youtube_music");
    }
    if (provider === "apple_music") {
      return allArtists.filter((artist) => artist.source === "apple_music");
    }
    return allArtists;
  });

  const visibleAlbums = $derived.by<DivineAlbum[]>(() => {
    if (provider === "youtube_music") return [];
    return mono.releases ?? [];
  });

  const hasVisibleResults = $derived(
    visibleTracks.length > 0 || visibleArtists.length > 0 || visibleAlbums.length > 0,
  );

  const providerTabs = $derived([
    { id: "all" as const, label: "All" },
    { id: "monochrome" as const, label: "Monochrome" },
    { id: "youtube_music" as const, label: "YouTube Music" },
    { id: "apple_music" as const, label: "Apple Music" },
  ]);

  $effect(() => {
    const sync = () => {
      activeTrackId = appState.currentTrack?.id ?? null;
      isPlaying = appState.isPlaying;
      isLandscape = appState.isLandscape;
      youtubeConnected = appState.youtubeMusicConnected;
      spotifyConnected = appState.spotifyConnected;
    };
    sync();
    const off = onStateChange(sync);
    return () => {
      off();
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  });

  function errorMessage(e: unknown, fallback: string): string {
    if (typeof e === "string") return e;
    if (e && typeof e === "object" && "message" in e) {
      const m = (e as { message?: unknown }).message;
      if (typeof m === "string" && m.trim()) return m;
    }
    return fallback;
  }

  function remember(value: string) {
    const clean = value.trim();
    if (!clean) return;
    recent = [clean, ...recent.filter((v) => v.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_RECENT);
    writeRecent(recent);
  }

  async function runSearch(raw: string, rememberTerm = true) {
    const q = raw.trim();
    if (debounceTimer) clearTimeout(debounceTimer);
    submitted = q;
    error = "";
    if (!q) {
      loading = false;
      hasSearched = false;
      results = [];
      artists = [];
      mono = { tracks: [], artists: [], releases: [] };
      return;
    }
    if (rememberTerm) remember(q);
    const token = ++searchToken;
    loading = true;
    hasSearched = true;
    try {
      const [trackRes, artistRes, monoRes] = await Promise.allSettled([
        searchTracks(q, 50),
        searchArtists(q, 10),
        searchMonochromeCatalog(q, 24),
      ]);
      if (token !== searchToken) return;
      const foundArtists = artistRes.status === "fulfilled" ? artistRes.value ?? [] : [];
      artists = foundArtists;
      if (monoRes.status === "fulfilled" && monoRes.value) {
        mono = {
          tracks: monoRes.value.tracks ?? [],
          artists: monoRes.value.artists ?? [],
          releases: monoRes.value.releases ?? [],
        };
      } else {
        mono = { tracks: [], artists: [], releases: [] };
      }
      if (trackRes.status === "fulfilled") {
        results = trackRes.value ?? [];
      } else {
        results = [];
        if (foundArtists.length === 0 && mono.tracks.length === 0 && mono.releases.length === 0) {
          error = errorMessage(trackRes.reason, "Search failed. Try again.");
        }
      }
    } catch (e) {
      if (token !== searchToken) return;
      results = [];
      artists = [];
      error = errorMessage(e, "Search failed. Try again.");
    } finally {
      if (token === searchToken) loading = false;
    }
  }

  function onInput() {
    if (debounceTimer) clearTimeout(debounceTimer);
    const value = query;
    debounceTimer = setTimeout(() => {
      if (value.trim().length >= 2) runSearch(value, false);
      else if (value.trim().length === 0) {
        submitted = "";
        results = [];
        artists = [];
        mono = { tracks: [], artists: [], releases: [] };
        hasSearched = false;
        loading = false;
        error = "";
      }
    }, 420);
  }

  function submit(e: Event) {
    e.preventDefault();
    runSearch(query);
    inputEl?.blur();
  }

  function choose(term: string) {
    query = term;
    runSearch(term);
  }

  function clear() {
    searchResetEpoch += 1;
    query = "";
    submitted = "";
    results = [];
    artists = [];
    mono = { tracks: [], artists: [], releases: [] };
    provider = "all";
    error = "";
    hasSearched = false;
    loading = false;
    searchToken += 1;
    inputEl?.focus();
  }

  function clearRecent() {
    recent = [];
    writeRecent([]);
  }

  function formatTime(ms: number) {
    const total = Math.floor((ms || 0) / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function playTrack(track: DivineTrack, index: number, originEl?: Element | null) {
    const queue = visibleTracks.length > 0 ? visibleTracks : [track];
    const safeIndex = Math.max(0, Math.min(index, queue.length - 1));
    playNow(track, queue, safeIndex, createRadioSource(track))
      .catch((e) => {
        error = errorMessage(e, "Could not play this track.");
      });
    playMiniLanding({ sourceEl: originEl ?? null, thumbnail: track.thumbnail, color: track.color });
  }

  function sourceLabel(source: string) {
    return source === "youtube_music" ? "YouTube Music" : source === "youtube" ? "YouTube" : source === "spotify" ? "Spotify" : source === "monochrome" ? "Monochrome" : source === "apple_music" ? "Apple Music" : "Local";
  }

  function viewTrackArtist(e: Event, track: DivineTrack) {
    e.stopPropagation();
    openArtist(track.artist);
  }

  function trackMenuOpts(track: DivineTrack, index: number) {
    return { track, queue: visibleTracks, index, source: createRadioSource(track) };
  }
</script>

<div class="search-root" class:landscape={isLandscape} class:has-results={hasSearched || loading || !!error}>
  <header class="search-head">
    <h1>Search</h1>
    <div class="provider-dots" aria-hidden="true">
      <span class="dot yt" class:on={youtubeConnected} title="YouTube Music"></span>
      <span class="dot sp" class:on={spotifyConnected} title="Spotify"></span>
      <span class="dot mono on" title="Monochrome"></span>
    </div>
  </header>

  {#if fluidTheme}
    <div class="search-form fluid-search-form" role="search">
      {#key searchResetEpoch}
        <FluidGlassSearch
          label="Search music"
          placeholder="Songs, artists, albums…"
          layers={glassLayers}
          material="clear"
          tint={0.74}
          plain
          onQueryChange={handleGlassQuery}
          className="w-full"
        />
      {/key}
    </div>
  {:else}
    <form class="search-form" onsubmit={submit} role="search">
      <div class="search-field">
        <span class="search-glyph" aria-hidden="true"><Icon name="search" size={19} /></span>
        <input
          bind:this={inputEl}
          type="search"
          placeholder="Songs, artists, albums…"
          aria-label="Search music"
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
          enterkeyhint="search"
          bind:value={query}
          oninput={onInput}
        />
        {#if query.length > 0}
          <button type="button" class="search-clear" aria-label="Clear search" onclick={clear}>
            <Icon name="close" size={15} />
          </button>
        {/if}
      </div>
    </form>
  {/if}

  {#if hasSearched || loading}
    {#if fluidTheme}
      <FluidGlassTabs
        ariaLabel="Search provider"
        value={provider}
        options={providerTabs.map((tab) => ({ value: tab.id, label: tab.label }))}
        onChange={(value) => { provider = value as ProviderFilter; }}
      />
    {:else}
      <div class="provider-tabs" role="tablist" aria-label="Search provider">
        {#each providerTabs as tab (tab.id)}
          <button
            type="button"
            role="tab"
            class="provider-tab"
            class:active={provider === tab.id}
            aria-selected={provider === tab.id}
            onclick={() => { provider = tab.id; }}
          >{tab.label}</button>
        {/each}
      </div>
    {/if}
  {/if}

  {#if !hasSearched && !loading}
    <section class="panel" aria-label="Search suggestions">
      <div class="panel-title">Try a search</div>
      <div class="chips">
        {#each suggestions as item (item.label)}
          <button class="chip" onclick={() => choose(item.q)}>{item.label}</button>
        {/each}
      </div>
      {#if recent.length > 0}
        <div class="recent-head">
          <span class="panel-title">Recent</span>
          <button class="text-btn" onclick={clearRecent}>Clear</button>
        </div>
        <div class="chips">
          {#each recent as term (term)}
            <button class="chip ghost" onclick={() => choose(term)}>
              <Icon name="search" size={13} />
              <span>{term}</span>
            </button>
          {/each}
        </div>
      {/if}
    </section>
  {/if}

  {#if loading}
    <div class="panel skeleton-panel" aria-live="polite" aria-label="Searching">
      {#each Array(4) as _, i (i)}
        <div class="skeleton-row">
          <span class="skeleton-art"></span>
          <span class="skeleton-copy">
            <span class="skeleton-line"></span>
            <span class="skeleton-line short"></span>
          </span>
        </div>
      {/each}
    </div>
  {:else if error}
    <div class="state-box error" role="alert">
      <span>{error}</span>
      <button class="retry-btn" onclick={() => runSearch(submitted || query, false)}>Try again</button>
    </div>
  {:else if hasSearched && !hasVisibleResults}
    <div class="state-box">
      <span>No results for “{submitted}”.</span>
      <span class="state-sub">Check the spelling or switch the provider tab.</span>
    </div>
  {:else if hasVisibleResults}
    <section class="results" aria-label="Search results">
      {#if visibleArtists.length > 0}
        <div class="artist-results">
          <div class="results-head">
            <span class="panel-title">Artists</span>
            <span class="results-count">{visibleArtists.length}</span>
          </div>
          <div class="artist-grid">
            {#each visibleArtists as artist, i (artist.id + ":" + i)}
              <button
                class="artist-card"
                aria-label={`Open artist ${artist.name}`}
                onclick={() => openArtist(artist.name, artist.id)}
                style="--i:{Math.min(i, 10)}"
              >
                <span class="artist-avatar" class:no-art={!artist.thumbnail}>
                  {#if artist.thumbnail}
                    <img src={artist.thumbnail} alt="" draggable="false" loading="lazy" />
                  {:else}
                    <Icon name="user" size={22} />
                  {/if}
                </span>
                <span class="artist-name">{artist.name}</span>
                <span class="artist-source">{sourceLabel(artist.source)}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
      {#if visibleAlbums.length > 0}
        <div class="album-results">
          <div class="results-head">
            <span class="panel-title">Albums</span>
            <span class="results-count">{visibleAlbums.length}</span>
          </div>
          <div class="album-grid">
            {#each visibleAlbums as album, i (album.id + ":" + i)}
              <button
                class="album-card"
                aria-label={`Open album ${album.title}`}
                onclick={() => openAlbum(album.title, album.artist || null, album.id)}
                style="--i:{Math.min(i, 10)}"
              >
                <span class="album-art" class:no-art={!album.thumbnail}>
                  {#if album.thumbnail}
                    <img src={album.thumbnail} alt="" draggable="false" loading="lazy" />
                  {:else}
                    <Icon name="disc" size={28} />
                  {/if}
                  <span class="album-play" aria-hidden="true"><Icon name="play" size={14} /></span>
                </span>
                <span class="album-title">{album.title}</span>
                <span class="album-sub">{album.year ? `${album.year} · ` : ""}{album.artist}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
      {#if visibleTracks.length > 0}
      <div class="results-head">
        <span class="panel-title">Songs</span>
        <span class="results-count">{visibleTracks.length} tracks</span>
      </div>
      <div class="result-list">
        {#each visibleTracks as track, i (track.id + ":" + i)}
          <button
            class="result-row"
            class:active-track={activeTrackId === track.id}
            use:trackMenuAction={() => trackMenuOpts(track, i)}
            aria-label={`Play ${track.title} by ${track.artist}`}
            onclick={(e) => playTrack(track, i, e.currentTarget.querySelector('.result-cover'))}
            style="--i:{Math.min(i, 14)}"
          >
            <span class="result-cover" data-mini-origin>
              {#if track.thumbnail}
                <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
              {:else}
                <Icon name="music" size={18} />
              {/if}
              {#if activeTrackId === track.id && isPlaying}
                <span class="playing-badge" aria-hidden="true"><Icon name="play" size={12} /></span>
              {/if}
            </span>
            <span class="result-copy">
              <span class="result-title">{track.title}</span>
              <span class="result-sub">
                <span
                  class="artist-link"
                  role="link"
                  tabindex="0"
                  onclick={(e) => viewTrackArtist(e, track)}
                  onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); viewTrackArtist(e, track); } }}
                >{track.artist}</span>{track.album ? ` · ${track.album}` : ""}
              </span>
            </span>
            <span class="result-source">{sourceLabel(track.source)}</span>
            <span class="result-duration">{formatTime(track.duration_ms)}</span>
          </button>
        {/each}
      </div>
      {/if}
    </section>
  {/if}
</div>

<style>
  .search-root {
    min-height: 100%;
    padding: calc(6px + env(safe-area-inset-top, 0px)) 16px 220px;
    max-width: 1040px;
    margin: 0 auto;
  }

  .search-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 0 12px;
  }

  .search-head h1 {
    margin: 0;
    font-size: 34px;
    line-height: 1.05;
    font-weight: 700;
    letter-spacing: 0.4px;
  }

  .provider-dots {
    display: flex;
    gap: 6px;
  }

  .dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--chrome-fill-stronger);
  }

  .dot.yt.on {
    background: var(--accent-red);
    box-shadow: 0 0 10px rgba(255, 69, 58, 0.7);
  }

  .dot.sp.on {
    background: #1ed760;
    box-shadow: 0 0 10px rgba(30, 215, 96, 0.7);
  }

  .dot.mono.on {
    background: var(--text, #f2f2ee);
    box-shadow: 0 0 10px rgba(242, 242, 238, 0.45);
  }

  .search-form {
    margin: 0;
  }

  .search-field {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 50px;
    padding: 0 12px 0 16px;
    border-radius: 25px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    transition: box-shadow 160ms ease;
  }

  .search-glyph {
    display: flex;
    color: var(--text-2, #8c8c87);
    flex-shrink: 0;
  }

  .search-field input {
    flex: 1;
    min-width: 0;
    height: 100%;
    margin: 0;
    padding: 0;
    border: none;
    border-radius: 0;
    background: transparent;
    color: var(--text, #f2f2ee);
    font-size: 17px;
    line-height: 1;
    outline: none;
    box-shadow: none;
    appearance: none;
    -webkit-appearance: none;
    -webkit-user-select: text;
    user-select: text;
  }

  .search-field input:focus,
  .search-field input:focus-visible {
    outline: none;
    box-shadow: none;
  }

  .search-field input::placeholder {
    color: var(--text-2, #8c8c87);
    opacity: 0.78;
  }

  .search-field input::-webkit-search-cancel-button,
  .search-field input::-webkit-search-decoration,
  .search-field input::-webkit-search-results-button,
  .search-field input::-webkit-search-results-decoration {
    display: none;
    -webkit-appearance: none;
  }

  .search-clear {
    width: 28px;
    height: 28px;
    border: none;
    border-radius: 50%;
    background: var(--chrome-fill-strong);
    color: var(--text-2, #8c8c87);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    cursor: pointer;
    padding: 0;
  }

  .search-clear:active {
    transform: scale(0.9);
  }

  .panel {
    margin-top: 18px;
    padding: 16px;
    border-radius: 20px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
  }

  .provider-tabs {
    display: flex;
    gap: 6px;
    margin-top: 12px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .provider-tabs::-webkit-scrollbar {
    display: none;
  }

  .provider-tab {
    flex: 0 0 auto;
    height: 34px;
    padding: 0 14px;
    border: 1px solid var(--chrome-fill);
    border-radius: 17px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font: inherit;
    font-size: 12.5px;
    font-weight: 650;
    cursor: pointer;
    transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .provider-tab:hover {
    color: var(--text);
    background: var(--chrome-fill-soft);
  }

  .provider-tab.active {
    color: var(--text);
    background: var(--surface, #1a1a1a);
    border-color: var(--chrome-fill-strong);
    box-shadow: var(--shadow-up);
  }

  .album-results {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .album-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 10px;
  }

  .album-card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    border-radius: 16px;
    border: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background 150ms ease, transform 150ms ease;
  }

  .album-card:hover {
    background: var(--chrome-fill-strong);
  }

  .album-card:active {
    transform: scale(0.97);
  }

  .album-art {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 12px;
    overflow: hidden;
    background: var(--tile-gradient);
    display: grid;
    place-items: center;
    color: var(--ink-muted);
  }

  .album-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .album-play {
    position: absolute;
    right: 6px;
    bottom: 6px;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
    display: grid;
    place-items: center;
    opacity: 0;
    transform: scale(0.85);
    transition: opacity 140ms ease, transform 140ms ease;
  }

  .album-card:hover .album-play {
    opacity: 1;
    transform: scale(1);
  }

  .album-title {
    font-size: 13px;
    font-weight: 650;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .album-sub {
    font-size: 11px;
    color: var(--ink-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .panel-title {
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 1.4px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 38px;
    padding: 0 14px;
    border: none;
    border-radius: 19px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), color 140ms ease;
  }

  .chip:active {
    transform: scale(0.95);
    color: var(--accent-red, #ff453a);
  }

  .chip.ghost {
    background: var(--chrome-fill-strong);
    box-shadow: none;
    color: var(--text-2, #8c8c87);
  }

  .recent-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 18px;
  }

  .text-btn {
    border: none;
    background: transparent;
    color: var(--accent-red, #ff453a);
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    padding: 4px 2px;
  }

  .results {
    margin-top: 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .artist-results {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .artist-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(148px, 1fr));
    gap: 10px;
  }

  .artist-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    padding: 16px 12px 14px;
    border-radius: 18px;
    border: 1px solid var(--chrome-fill);
    background: var(--chrome-fill-soft);
    color: var(--text);
    font: inherit;
    text-align: center;
    cursor: pointer;
    transition: background 150ms ease, transform 150ms ease;
  }

  .artist-card:hover {
    background: var(--chrome-fill-strong);
  }

  .artist-card:active {
    transform: scale(0.97);
  }

  .artist-avatar {
    width: 78px;
    height: 78px;
    border-radius: 50%;
    overflow: hidden;
    background: var(--tile-gradient);
    display: grid;
    place-items: center;
    color: var(--ink-muted);
    border: 1px solid var(--chrome-fill-strong);
  }

  .artist-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .artist-name {
    max-width: 100%;
    font-size: 13.5px;
    font-weight: 650;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .artist-source {
    font-size: 11px;
    color: var(--ink-muted);
  }

  .artist-link {
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: var(--ink-faint);
    text-underline-offset: 2px;
  }

  .artist-link:hover {
    color: var(--text);
    text-decoration-color: var(--ink-bright);
  }

  .results-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 6px 8px;
  }

  .results-count {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-2, #8c8c87);
  }

  .result-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .result-row {
    width: 100%;
    min-height: 60px;
    display: flex;
    align-items: center;
    gap: 11px;
    padding: 6px 8px;
    border: none;
    border-radius: 14px;
    background: transparent;
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    animation: rise 320ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 22ms);
    transition: background-color 130ms linear, transform 110ms cubic-bezier(0.2, 0, 0, 1);
  }

  .result-row:active {
    background: var(--surface, #1a1a1a);
    transform: scale(0.99);
  }

  .result-row.active-track {
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
  }

  .result-cover {
    position: relative;
    width: 46px;
    height: 46px;
    border-radius: 11px;
    overflow: hidden;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-dn);
    color: var(--text-2, #8c8c87);
  }

  .result-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .playing-badge {
    position: absolute;
    right: 3px;
    bottom: 3px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--accent-red, #ff453a);
    color: var(--on-red);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .result-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .result-title {
    font-size: 16px;
    font-weight: 600;
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .result-sub {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .result-source {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.4px;
    padding: 2px 6px;
    border-radius: 6px;
    background: var(--surface, #1a1a1a);
    color: var(--text-2, #8c8c87);
    flex-shrink: 0;
  }

  .result-duration {
    font-size: 12px;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
    min-width: 34px;
    text-align: right;
  }

  .state-box {
    margin-top: 18px;
    padding: 28px 18px;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text-2, #8c8c87);
    text-align: center;
    font-size: 15px;
    line-height: 1.35;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .state-box.error {
    color: var(--accent-red, #ff453a);
  }

  .state-sub {
    font-size: 13px;
    opacity: 0.8;
  }

  .retry-btn {
    border: none;
    border-radius: 18px;
    padding: 8px 16px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
  }

  .skeleton-panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .skeleton-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .skeleton-art {
    width: 46px;
    height: 46px;
    border-radius: 11px;
    flex-shrink: 0;
    background: linear-gradient(90deg, var(--chrome-fill-strong), var(--chrome-fill-stronger), var(--chrome-fill-strong));
    background-size: 200% 100%;
    animation: shimmer 1300ms linear infinite;
  }

  .skeleton-copy {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .skeleton-line {
    height: 13px;
    border-radius: 7px;
    background: linear-gradient(90deg, var(--chrome-fill-strong), var(--chrome-fill-stronger), var(--chrome-fill-strong));
    background-size: 200% 100%;
    animation: shimmer 1300ms linear infinite;
  }

  .skeleton-line.short {
    width: 52%;
  }

  .search-root.landscape {
    max-width: none;
    padding: calc(8px + env(safe-area-inset-top, 0px)) 76px 60px 24px;
  }

  @media (min-width: 720px) {
    .search-root:not(.landscape) {
      padding-left: 28px;
      padding-right: 28px;
    }
  }

  @media (hover: hover) and (pointer: fine) {
    .result-row:hover {
      background: var(--surface, #1a1a1a);
    }
    .chip:hover {
      color: var(--accent-red, #ff453a);
    }
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  @keyframes shimmer {
    from {
      background-position: 200% 0;
    }
    to {
      background-position: -200% 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .result-row,
    .skeleton-art,
    .skeleton-line {
      animation: none !important;
    }
  }

  /* Desktop / fullscreen landscape */
  @media (orientation: landscape) and (min-width: 1000px) {
    .search-root.landscape {
      max-width: 1680px;
      padding: 22px 36px 96px;
    }

    .search-root.landscape:not(.has-results) {
      max-width: 920px;
      min-height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding-bottom: 128px;
    }

    .search-root.landscape:not(.has-results) .search-head {
      padding: 0 0 16px;
    }

    .search-root.landscape:not(.has-results) .search-head h1 {
      font-size: 48px;
      letter-spacing: -0.01em;
    }

    .search-root.landscape:not(.has-results) .search-field {
      height: 64px;
      padding: 0 16px 0 22px;
      gap: 12px;
      border-radius: 32px;
    }

    .search-root.landscape:not(.has-results) .search-glyph :global(svg) {
      width: 22px;
      height: 22px;
    }

    .search-root.landscape:not(.has-results) .search-field input {
      font-size: 20px;
    }

    .search-root.landscape:not(.has-results) .panel {
      margin-top: 24px;
      padding: 22px;
      border-radius: 26px;
    }

    .search-root.landscape:not(.has-results) .panel > .chips:first-of-type {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
      margin-top: 12px;
    }

    .search-root.landscape:not(.has-results) .panel > .chips:first-of-type .chip {
      justify-content: center;
      min-height: 66px;
      border-radius: 18px;
      background: var(--tile-gradient);
      box-shadow: inset 0 1px 0 var(--chrome-fill), 0 8px 18px rgba(0, 0, 0, 0.3);
      font-size: 16px;
    }

    .search-root.landscape:not(.has-results) .chip {
      min-height: 42px;
      padding: 0 16px;
      font-size: 15px;
    }

    .search-root.landscape.has-results {
      display: grid;
      grid-template-columns: minmax(280px, 360px) minmax(0, 1fr);
      grid-template-rows: auto auto minmax(0, 1fr);
      column-gap: 44px;
      align-items: start;
    }

    .search-root.landscape.has-results .search-head {
      grid-column: 1;
      grid-row: 1;
      padding: 0 0 8px;
    }

    .search-root.landscape.has-results .search-head h1 {
      font-size: 40px;
    }

    .search-root.landscape.has-results .search-form {
      grid-column: 1;
      grid-row: 2 / span 2;
      align-self: start;
      position: sticky;
      top: 18px;
    }

    .search-root.landscape.has-results .search-field {
      height: 54px;
      padding: 0 12px 0 18px;
      border-radius: 27px;
    }

    .search-root.landscape.has-results .search-field input {
      font-size: 17px;
    }

    .search-root.landscape.has-results > .results,
    .search-root.landscape.has-results > .skeleton-panel,
    .search-root.landscape.has-results > .state-box {
      grid-column: 2;
      grid-row: 1 / span 3;
      margin-top: 0;
      align-self: start;
    }

    .search-root.landscape.has-results .results-head {
      padding: 6px 4px 12px;
      margin-bottom: 10px;
      border-bottom: 1px solid var(--chrome-fill);
    }

    .search-root.landscape.has-results .result-list {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px 14px;
    }

    .search-root.landscape.has-results .result-row {
      min-height: 64px;
      padding: 7px 10px 7px 8px;
      border-radius: 16px;
      border: 1px solid var(--chrome-fill-soft);
      background: var(--chrome-fill-soft);
    }

    .search-root.landscape.has-results .result-row:hover {
      background: var(--chrome-fill);
    }

    .search-root.landscape.has-results .result-row.active-track {
      background: var(--surface, #1a1a1a);
      border-color: var(--chrome-fill-strong);
    }

    .search-root.landscape.has-results .skeleton-panel {
      padding: 22px;
      border-radius: 22px;
    }

    .search-root.landscape.has-results .state-box {
      border-radius: 22px;
    }
  }
  .fluid-search-form {
    width: 100%;
    max-width: 760px;
    margin: 0 auto;
  }

  .fluid-search-form :global(.divine-glass-search),
  .fluid-search-form :global(.divine-glass-search > *) {
    width: 100%;
    max-width: 100%;
  }
  .fluid-search-form :global(input:focus),
  .fluid-search-form :global(input:focus-visible),
  .fluid-search-form :global([data-glass-host]:focus-visible) {
    outline: none !important;
    box-shadow: none !important;
  }
</style>
