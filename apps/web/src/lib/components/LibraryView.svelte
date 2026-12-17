<script lang="ts">
  import { appState, onStateChange } from "../state.ts";
  import {
    searchTracks, getLibrary, getPlaylists, getArtists, getAlbums, getPlaylistTracks,
  } from "../api.ts";
  import type {
    DivineTrack, DivinePlaylist, DivineArtist, DivineAlbum,
  } from "../api.ts";
  import { playNow } from "../player.ts";
  import { openPlayer } from "../transition.ts";
  import Icon from "./Icon.svelte";

  type TabId = "tracks" | "playlists" | "artists" | "albums";

  let activeTab = $state<TabId>("tracks");
  let searchQuery = $state("");
  let searchResults = $state<DivineTrack[]>([]);
  let searching = $state(false);
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let searchToken = 0;

  let tracks = $state<DivineTrack[]>([]);
  let playlists = $state<DivinePlaylist[]>([]);
  let artists = $state<DivineArtist[]>([]);
  let albums = $state<DivineAlbum[]>([]);
  let loading = $state(true);
  let loadError = $state("");
  let visibleLimit = $state(40);
  let activeTrackId = $state<string | null>(null);

  let selectedPlaylist = $state<DivinePlaylist | null>(null);
  let playlistTracks = $state<DivineTrack[]>([]);
  let playlistLoading = $state(false);
  let playlistError = $state("");
  let playlistToken = 0;

  let selectedArtist = $state<DivineArtist | null>(null);
  let selectedAlbum = $state<DivineAlbum | null>(null);

  let tabEls: HTMLButtonElement[] = [];

  const tabs = $derived([
    { id: "tracks" as const, label: "Tracks", icon: "music", count: tracks.length },
    { id: "playlists" as const, label: "Playlists", icon: "library", count: playlists.length },
    { id: "artists" as const, label: "Artists", icon: "user", count: artists.length },
    { id: "albums" as const, label: "Albums", icon: "disc", count: albums.length },
  ]);

  const trimmedQuery = $derived(searchQuery.trim());

  const artistTracks = $derived(
    selectedArtist
      ? tracks.filter((t) => t.artist.trim().toLowerCase() === selectedArtist!.name.trim().toLowerCase())
      : [],
  );

  const albumTracks = $derived(
    selectedAlbum
      ? tracks.filter(
          (t) =>
            t.album.trim().toLowerCase() === selectedAlbum!.title.trim().toLowerCase() &&
            t.artist.trim().toLowerCase() === selectedAlbum!.artist.trim().toLowerCase(),
        )
      : [],
  );

  $effect(() => {
    let alive = true;
    const sync = () => {
      activeTrackId = appState.currentTrack?.id ?? null;
    };
    sync();
    const off = onStateChange(sync);
    loadAll(() => alive);
    return () => {
      alive = false;
      off();
      if (searchTimer) clearTimeout(searchTimer);
    };
  });

  async function loadAll(isAlive: () => boolean) {
    loading = true;
    loadError = "";
    try {
      const results = await Promise.allSettled([
        getLibrary(),
        getPlaylists(),
        getArtists(),
        getAlbums(),
      ]);
      if (!isAlive()) return;
      const [libRes, plRes, arRes, alRes] = results;
      tracks = libRes.status === "fulfilled" ? (libRes.value ?? []) : [];
      playlists = plRes.status === "fulfilled" ? (plRes.value ?? []) : [];
      artists = arRes.status === "fulfilled" ? (arRes.value ?? []) : [];
      albums = alRes.status === "fulfilled" ? (alRes.value ?? []) : [];
      if (results.every((r) => r.status === "rejected")) {
        const reason = (libRes as PromiseRejectedResult).reason;
        loadError = typeof reason === "string" ? reason : "Could not load your library.";
      }
      const pendingId = appState.openPlaylistId;
      if (pendingId) {
        appState.openPlaylistId = null;
        const found = playlists.find((p) => p.id === pendingId);
        openPlaylist(
          found ?? {
            id: pendingId,
            name: "Playlist",
            description: null,
            thumbnail: null,
            track_count: 0,
            source: "youtube_music",
            owner: "",
          },
        );
      }
    } catch (e: any) {
      if (isAlive()) {
        loadError = e?.message ?? "Could not load your library.";
      }
    } finally {
      if (isAlive()) loading = false;
    }
  }

  function selectTab(id: TabId) {
    activeTab = id;
    searchQuery = "";
    searchResults = [];
    searching = false;
    selectedArtist = null;
    selectedAlbum = null;
    if (id !== "playlists") selectedPlaylist = null;
  }

  function handleTabKey(e: KeyboardEvent, index: number) {
    let next = index;
    if (e.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;
    e.preventDefault();
    const tab = tabs[next];
    selectTab(tab.id);
    tabEls[next]?.focus();
  }

  function onSearchInput() {
    const q = searchQuery.trim();
    if (searchTimer) clearTimeout(searchTimer);
    if (!q) {
      searchToken += 1;
      searching = false;
      searchResults = [];
      return;
    }
    searching = true;
    const token = ++searchToken;
    searchTimer = setTimeout(async () => {
      try {
        const results = await searchTracks(q, 40);
        if (token === searchToken) searchResults = results ?? [];
      } catch {
        if (token === searchToken) searchResults = [];
      } finally {
        if (token === searchToken) searching = false;
      }
    }, 300);
  }

  function clearSearch() {
    searchQuery = "";
    searchResults = [];
    searching = false;
    searchToken += 1;
    if (searchTimer) clearTimeout(searchTimer);
  }

  function playTrackItem(track: DivineTrack, list: DivineTrack[], index: number) {
    if (!track) return;
    playNow(track, list.length > 0 ? list : [track], Math.max(0, index)).catch(() => {});
    openPlayer();
  }

  function playAll(list: DivineTrack[]) {
    if (list.length === 0) return;
    playTrackItem(list[0], list, 0);
  }

  async function openPlaylist(playlist: DivinePlaylist) {
    selectedPlaylist = playlist;
    selectedArtist = null;
    selectedAlbum = null;
    activeTab = "playlists";
    searchQuery = "";
    searchResults = [];
    playlistTracks = [];
    playlistError = "";
    playlistLoading = true;
    const token = ++playlistToken;
    try {
      const result = await getPlaylistTracks(playlist.id);
      if (token !== playlistToken) return;
      playlistTracks = result ?? [];
    } catch (e: any) {
      if (token === playlistToken) {
        playlistError = typeof e === "string" ? e : e?.message ?? "Could not load playlist.";
      }
    } finally {
      if (token === playlistToken) playlistLoading = false;
    }
  }

  function closePlaylist() {
    playlistToken += 1;
    selectedPlaylist = null;
    playlistTracks = [];
    playlistError = "";
    playlistLoading = false;
  }

  function selectArtist(artist: DivineArtist) {
    selectedArtist = artist;
    selectedAlbum = null;
    activeTab = "artists";
  }

  function selectAlbum(album: DivineAlbum) {
    selectedAlbum = album;
    selectedArtist = null;
    activeTab = "albums";
  }

  function sourceLabel(source: string) {
    return source === "youtube_music" ? "YT" : source === "spotify" ? "SP" : "LOC";
  }

  function formatTime(ms: number) {
    const totalSeconds = Math.floor((ms || 0) / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }
</script>

{#snippet trackRows(list: DivineTrack[], limit: number)}
  {#each list.slice(0, limit) as track, i (track.id ?? i)}
    <div
      class="track-row"
      class:active-track={activeTrackId === track.id}
      role="button"
      tabindex="0"
      aria-label={`Play ${track.title} by ${track.artist}`}
      onclick={() => playTrackItem(track, list, i)}
      onkeydown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          playTrackItem(track, list, i);
        }
      }}
      style:--i={Math.min(i, 12)}
    >
      <span class="track-index">
        {#if activeTrackId === track.id}
          <Icon name="play" size={13} />
        {:else}
          {String(i + 1).padStart(2, "0")}
        {/if}
      </span>
      <span class="track-art">
        {#if track.thumbnail}
          <img src={track.thumbnail} alt="" draggable="false" />
        {:else}
          <Icon name="music" size={16} />
        {/if}
      </span>
      <div class="track-info">
        <span class="track-title">{track.title}</span>
        <span class="track-artist">{track.artist}{track.album ? ` · ${track.album}` : ""}</span>
      </div>
      <span class="track-source">{sourceLabel(track.source)}</span>
      <span class="track-duration">{formatTime(track.duration_ms)}</span>
      <span class="row-play" aria-hidden="true"><Icon name="play" size={14} /></span>
    </div>
  {/each}
{/snippet}

<div class="library-view">
  <header class="library-header">
    <span class="eyebrow red">COLLECTION</span>
    <h1>Library</h1>
    <p>Your music collection</p>
  </header>

  <div class="search-bar">
    <span class="search-icon"><Icon name="search" size={18} /></span>
    <input
      type="search"
      placeholder="Search tracks, artists, albums"
      aria-label="Search library"
      bind:value={searchQuery}
      oninput={onSearchInput}
    />
    {#if searching}
      <span class="search-note">Searching…</span>
    {:else if trimmedQuery && searchResults.length === 0}
      <span class="search-note">No results</span>
    {:else if trimmedQuery}
      <button class="search-clear" aria-label="Clear search" onclick={clearSearch}>
        <Icon name="close" size={15} />
      </button>
    {/if}
  </div>

  <div class="library-tabs" role="tablist" aria-label="Library views">
    {#each tabs as tab, i (tab.id)}
      <button
        bind:this={tabEls[i]}
        class="tab-btn"
        class:active={activeTab === tab.id && !trimmedQuery}
        role="tab"
        aria-selected={activeTab === tab.id}
        tabindex={activeTab === tab.id ? 0 : -1}
        onclick={() => selectTab(tab.id)}
        onkeydown={(e) => handleTabKey(e, i)}
      >
        <Icon name={tab.icon} size={16} />
        <span class="tab-label">{tab.label}</span>
        <span class="tab-count">{tab.count}</span>
      </button>
    {/each}
  </div>

  {#if selectedPlaylist && !trimmedQuery}
    <section class="detail-view" aria-label={`Playlist ${selectedPlaylist.name}`}>
      <div class="detail-head">
        <button class="back-btn" aria-label="Back to playlists" onclick={closePlaylist}>
          <Icon name="chevron-left" size={20} />
        </button>
        <div class="detail-art">
          {#if selectedPlaylist.thumbnail}
            <img src={selectedPlaylist.thumbnail} alt="" draggable="false" />
          {:else}
            <Icon name="library" size={30} />
          {/if}
        </div>
        <div class="detail-copy">
          <span class="eyebrow red">PLAYLIST</span>
          <h2>{selectedPlaylist.name}</h2>
          <p>
            {selectedPlaylist.owner || selectedPlaylist.source}
            {#if playlistTracks.length > 0}
              · {playlistTracks.length} tracks
            {/if}
          </p>
          {#if selectedPlaylist.description}
            <p class="detail-desc">{selectedPlaylist.description}</p>
          {/if}
        </div>
        {#if playlistTracks.length > 0}
          <button
            class="play-all-btn"
            aria-label={`Play ${selectedPlaylist.name}`}
            onclick={() => playAll(playlistTracks)}
          >
            <Icon name="play" size={18} />
            <span>Play</span>
          </button>
        {/if}
      </div>

      {#if playlistLoading}
        <div class="state-box" aria-live="polite">Loading tracks…</div>
      {:else if playlistError}
        <div class="state-box error" role="alert">{playlistError}</div>
      {:else if playlistTracks.length === 0}
        <div class="state-box">This playlist has no playable tracks.</div>
      {:else}
        <div class="list-card">
          {@render trackRows(playlistTracks, playlistTracks.length)}
        </div>
      {/if}
    </section>
  {:else if trimmedQuery}
    <section class="search-results" aria-label="Search results">
      {#if searching && searchResults.length === 0}
        <div class="state-box" aria-live="polite">Searching…</div>
      {:else if searchResults.length === 0}
        <div class="state-box">No matching tracks for “{trimmedQuery}”.</div>
      {:else}
        <div class="list-card">
          {@render trackRows(searchResults, searchResults.length)}
        </div>
      {/if}
    </section>
  {:else if loading}
    <div class="state-box" aria-live="polite">Loading library…</div>
  {:else if loadError && tracks.length === 0 && playlists.length === 0}
    <div class="state-box error" role="alert">{loadError}</div>
  {:else if activeTab === "tracks"}
    <section class="tracks-view" aria-label="Tracks">
      {#if tracks.length > 0}
        <div class="list-card">
          {@render trackRows(tracks, visibleLimit)}
        </div>
        {#if tracks.length > visibleLimit}
          <button class="load-more" onclick={() => (visibleLimit += 40)}>
            Show more tracks ({tracks.length - visibleLimit} remaining)
          </button>
        {/if}
      {:else}
        <div class="empty-state">
          <div class="empty-icon"><Icon name="music" size={26} /></div>
          <div class="empty-text">No tracks in library</div>
          <div class="empty-hint">Search for a song above to start listening.</div>
        </div>
      {/if}
    </section>
  {:else if activeTab === "playlists"}
    <section class="playlists-view" aria-label="Playlists">
      {#if playlists.length > 0}
        <div class="card-grid">
          {#each playlists as playlist, i (playlist.id ?? i)}
            <button
              class="media-card"
              aria-label={`Open playlist ${playlist.name}`}
              onclick={() => openPlaylist(playlist)}
              style:--i={Math.min(i, 12)}
            >
              <span class="card-cover">
                {#if playlist.thumbnail}
                  <img src={playlist.thumbnail} alt="" draggable="false" />
                {:else}
                  <span class="cover-placeholder"><Icon name="library" size={26} /></span>
                {/if}
                <span class="card-count">{playlist.track_count} tracks</span>
              </span>
              <span class="card-info">
                <span class="card-title">{playlist.name}</span>
                <span class="card-artist">{playlist.owner || playlist.source}</span>
              </span>
            </button>
          {/each}
        </div>
      {:else}
        <div class="empty-state">
          <div class="empty-icon"><Icon name="library" size={26} /></div>
          <div class="empty-text">No playlists yet</div>
          <div class="empty-hint">Playlists from your connected services will appear here.</div>
        </div>
      {/if}
    </section>
  {:else if activeTab === "artists"}
    <section class="artists-view" aria-label="Artists">
      {#if selectedArtist}
        <div class="sub-head">
          <button class="back-btn" aria-label="Back to artists" onclick={() => (selectedArtist = null)}>
            <Icon name="chevron-left" size={20} />
          </button>
          <div class="sub-copy">
            <span class="eyebrow red">ARTIST</span>
            <h2>{selectedArtist.name}</h2>
          </div>
          {#if artistTracks.length > 0}
            <button class="play-all-btn" aria-label={`Play ${selectedArtist.name}`} onclick={() => playAll(artistTracks)}>
              <Icon name="play" size={18} />
              <span>Play</span>
            </button>
          {/if}
        </div>
        {#if artistTracks.length > 0}
          <div class="list-card">{@render trackRows(artistTracks, artistTracks.length)}</div>
        {:else}
          <div class="state-box">No cached tracks for this artist.</div>
        {/if}
      {:else if artists.length > 0}
        <div class="artist-grid">
          {#each artists as artist, i (artist.id ?? i)}
            <button
              class="artist-card"
              aria-label={`Open artist ${artist.name}`}
              onclick={() => selectArtist(artist)}
              style:--i={Math.min(i, 12)}
            >
              <span class="artist-thumb">
                {#if artist.thumbnail}
                  <img src={artist.thumbnail} alt="" draggable="false" />
                {:else}
                  <Icon name="user" size={24} />
                {/if}
              </span>
              <span class="artist-name">{artist.name}</span>
            </button>
          {/each}
        </div>
      {:else}
        <div class="empty-state">
          <div class="empty-icon"><Icon name="user" size={26} /></div>
          <div class="empty-text">No artists yet</div>
          <div class="empty-hint">Artists appear as your library fills up.</div>
        </div>
      {/if}
    </section>
  {:else if activeTab === "albums"}
    <section class="albums-view" aria-label="Albums">
      {#if selectedAlbum}
        <div class="sub-head">
          <button class="back-btn" aria-label="Back to albums" onclick={() => (selectedAlbum = null)}>
            <Icon name="chevron-left" size={20} />
          </button>
          <div class="sub-copy">
            <span class="eyebrow red">ALBUM</span>
            <h2>{selectedAlbum.title}</h2>
            <p>{selectedAlbum.artist}</p>
          </div>
          {#if albumTracks.length > 0}
            <button class="play-all-btn" aria-label={`Play ${selectedAlbum.title}`} onclick={() => playAll(albumTracks)}>
              <Icon name="play" size={18} />
              <span>Play</span>
            </button>
          {/if}
        </div>
        {#if albumTracks.length > 0}
          <div class="list-card">{@render trackRows(albumTracks, albumTracks.length)}</div>
        {:else}
          <div class="state-box">No cached tracks for this album.</div>
        {/if}
      {:else if albums.length > 0}
        <div class="card-grid">
          {#each albums as album, i (album.id ?? i)}
            <button
              class="media-card"
              aria-label={`Open album ${album.title} by ${album.artist}`}
              onclick={() => selectAlbum(album)}
              style:--i={Math.min(i, 12)}
            >
              <span class="card-cover">
                {#if album.thumbnail}
                  <img src={album.thumbnail} alt="" draggable="false" />
                {:else}
                  <span class="cover-placeholder"><Icon name="disc" size={26} /></span>
                {/if}
              </span>
              <span class="card-info">
                <span class="card-title">{album.title}</span>
                <span class="card-artist">{album.artist}</span>
              </span>
            </button>
          {/each}
        </div>
      {:else}
        <div class="empty-state">
          <div class="empty-icon"><Icon name="disc" size={26} /></div>
          <div class="empty-text">No albums yet</div>
          <div class="empty-hint">Albums appear as your library fills up.</div>
        </div>
      {/if}
    </section>
  {/if}
</div>

<style>
  .library-view {
    padding: 8px 16px 220px;
    max-width: 1040px;
    margin: 0 auto;
  }

  .library-header {
    margin-bottom: 14px;
  }

  .eyebrow {
    display: inline-block;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 2px;
    color: var(--text-2, #8c8c87);
    margin-bottom: 2px;
  }

  .eyebrow.red {
    color: var(--accent-red, #ff453a);
  }

  .library-header h1 {
    font-size: 34px;
    font-weight: 700;
    margin: 0;
    line-height: 1.1;
  }

  .library-header p {
    font-size: 17px;
    color: var(--text-2, #8c8c87);
    margin: 4px 0 0;
  }

  .search-bar {
    position: relative;
    margin-bottom: 14px;
    display: flex;
    align-items: center;
    height: 50px;
    padding: 0 14px;
    border-radius: 16px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    gap: 10px;
    transition: box-shadow 160ms ease;
  }

  .search-bar:focus-within {
    box-shadow: var(--shadow-dn), 0 0 0 2px var(--accent-red, #ff453a);
  }

  .search-icon {
    display: flex;
    color: var(--text-2, #8c8c87);
    flex-shrink: 0;
  }

  .search-bar input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: none;
    background: transparent;
    color: var(--text, #f2f2ee);
    font-size: 17px;
    outline: none;
  }

  .search-bar input::placeholder {
    color: var(--text-2, #8c8c87);
    opacity: 0.75;
  }

  .search-bar input::-webkit-search-cancel-button {
    display: none;
  }

  .search-note {
    font-size: 13px;
    color: var(--accent-red, #ff453a);
    flex-shrink: 0;
  }

  .search-clear {
    width: 32px;
    height: 32px;
    border: none;
    border-radius: 16px;
    background: var(--surface, #1a1a1a);
    color: var(--text-2, #8c8c87);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), color 140ms ease;
  }

  .search-clear:active {
    transform: scale(0.9);
    color: var(--text, #f2f2ee);
  }

  .library-tabs {
    display: flex;
    gap: 4px;
    padding: 4px;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    margin-bottom: 16px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .library-tabs::-webkit-scrollbar {
    display: none;
  }

  .tab-btn {
    flex: 1 0 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: 44px;
    padding: 0 10px;
    border: none;
    border-radius: 14px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
    transition:
      background-color 180ms ease,
      color 180ms ease,
      box-shadow 180ms ease,
      transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .tab-btn:active {
    transform: scale(0.96);
  }

  .tab-btn.active {
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
  }

  .tab-btn.active :global(svg) {
    color: var(--accent-red, #ff453a);
  }

  @media (hover: hover) and (pointer: fine) {
    .tab-btn:not(.active):hover {
      color: var(--text, #f2f2ee);
    }
  }

  .tab-count {
    font-size: 12px;
    padding: 1px 6px;
    border-radius: 9px;
    background: rgba(242, 242, 238, 0.07);
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
  }

  .tab-btn.active .tab-count {
    color: var(--accent-red, #ff453a);
  }

  .list-card {
    border-radius: 16px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    padding: 4px;
    overflow: hidden;
  }

  .track-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 56px;
    padding: 6px 10px;
    border-radius: 12px;
    cursor: pointer;
    animation: rise 320ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 28ms);
    transition: background-color 140ms linear, transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .track-row:active {
    background: var(--recessed, #030303);
    transform: scale(0.99);
  }

  @media (hover: hover) and (pointer: fine) {
    .track-row:hover {
      background: #202020;
    }
  }

  .track-row.active-track {
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
  }

  .track-index {
    width: 24px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
  }

  .active-track .track-index {
    color: var(--accent-red, #ff453a);
  }

  .track-art {
    width: 38px;
    height: 38px;
    border-radius: 10px;
    overflow: hidden;
    flex-shrink: 0;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
  }

  .track-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .track-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .track-title {
    font-size: 17px;
    font-weight: 700;
    line-height: 1.1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .track-artist {
    font-size: 13px;
    color: var(--text-2, #8c8c87);
    line-height: 1.15;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .track-source {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.4px;
    padding: 2px 5px;
    border-radius: 6px;
    background: var(--recessed, #030303);
    color: var(--text-2, #8c8c87);
    flex-shrink: 0;
  }

  .track-duration {
    font-size: 12px;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
  }

  .row-play {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .load-more {
    display: block;
    width: 100%;
    min-height: 46px;
    margin-top: 10px;
    border: none;
    border-radius: 23px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
    font-size: 14px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), color 140ms ease;
  }

  .load-more:active {
    transform: scale(0.98);
    color: var(--accent-red, #ff453a);
  }

  .state-box {
    padding: 28px 18px;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text-2, #8c8c87);
    text-align: center;
    font-size: 15px;
    line-height: 1.3;
  }

  .state-box.error {
    color: var(--accent-red, #ff453a);
  }

  .card-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 12px;
  }

  .media-card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    padding: 10px;
    border: none;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
    text-align: left;
    cursor: pointer;
    animation: rise 340ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 35ms);
    transition: transform 140ms cubic-bezier(0.2, 0, 0, 1), box-shadow 180ms ease;
  }

  .media-card:active {
    transform: scale(0.975);
    box-shadow: var(--shadow-dn);
  }

  @media (hover: hover) and (pointer: fine) {
    .media-card:hover {
      transform: translateY(-2px);
    }
  }

  .card-cover {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 12px;
    overflow: hidden;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    margin-bottom: 9px;
    display: block;
  }

  .card-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .cover-placeholder {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
  }

  .card-count {
    position: absolute;
    left: 6px;
    bottom: 6px;
    padding: 3px 7px;
    border-radius: 9px;
    background: rgba(0, 0, 0, 0.62);
    color: var(--text, #f2f2ee);
    font-size: 11px;
    font-weight: 700;
  }

  .card-info {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding: 0 2px 2px;
  }

  .card-title {
    font-size: 17px;
    font-weight: 700;
    line-height: 1.1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .card-artist {
    font-size: 14px;
    color: var(--text-2, #8c8c87);
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .artist-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
    gap: 12px;
  }

  .artist-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 12px 8px;
    border: none;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    color: var(--text, #f2f2ee);
    cursor: pointer;
    animation: rise 340ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
    animation-delay: calc(var(--i, 0) * 35ms);
    transition: transform 140ms cubic-bezier(0.2, 0, 0, 1);
  }

  .artist-card:active {
    transform: scale(0.96);
  }

  @media (hover: hover) and (pointer: fine) {
    .artist-card:hover {
      transform: translateY(-2px);
    }
  }

  .artist-thumb {
    width: 84px;
    height: 84px;
    border-radius: 50%;
    overflow: hidden;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
  }

  .artist-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .artist-name {
    font-size: 15px;
    font-weight: 700;
    text-align: center;
    line-height: 1.15;
    max-width: 100%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .detail-view,
  .search-results,
  .tracks-view,
  .playlists-view,
  .artists-view,
  .albums-view {
    animation: rise 260ms var(--ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  }

  .detail-head,
  .sub-head {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px;
    margin-bottom: 12px;
    border-radius: 20px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
  }

  .back-btn {
    width: 44px;
    height: 44px;
    border: none;
    border-radius: 22px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    cursor: pointer;
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), color 140ms ease;
  }

  .back-btn:active {
    transform: scale(0.9);
    color: var(--accent-red, #ff453a);
  }

  .detail-art {
    width: 72px;
    height: 72px;
    border-radius: 16px;
    overflow: hidden;
    flex-shrink: 0;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
  }

  .detail-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .detail-copy,
  .sub-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .detail-copy h2,
  .sub-copy h2 {
    margin: 0;
    font-size: 22px;
    font-weight: 700;
    line-height: 1.1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .detail-copy p,
  .sub-copy p {
    margin: 0;
    font-size: 14px;
    color: var(--text-2, #8c8c87);
    line-height: 1.25;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .detail-desc {
    white-space: normal !important;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  .play-all-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 18px;
    border: none;
    border-radius: 22px;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    font-size: 16px;
    font-weight: 700;
    cursor: pointer;
    flex-shrink: 0;
    box-shadow: var(--shadow-knob);
    transition: transform 120ms cubic-bezier(0.2, 0, 0, 1), background-color 160ms ease;
  }

  .play-all-btn:active {
    transform: scale(0.95);
  }

  @media (hover: hover) and (pointer: fine) {
    .play-all-btn:hover {
      background: #ffffff;
    }
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 6px;
    padding: 32px 20px;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
  }

  .empty-icon {
    width: 52px;
    height: 52px;
    border-radius: 26px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-2, #8c8c87);
    margin-bottom: 4px;
  }

  .empty-text {
    font-size: 18px;
    font-weight: 700;
  }

  .empty-hint {
    font-size: 14px;
    color: var(--text-2, #8c8c87);
    max-width: 300px;
    line-height: 1.3;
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

  @media (min-width: 720px) {
    .library-view {
      padding: 12px 28px 220px;
    }
  }
</style>
