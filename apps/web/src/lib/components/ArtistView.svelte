<script lang="ts">
  import { appState, onStateChange, setRoute, toggleLikedTrackId } from "../state.ts";
  import { getArtistDetails, getAlbumDetails, setLiked } from "../api.ts";
  import type { ArtistDetail, DivineAlbum, AlbumDetail, DivineTrack } from "../api.ts";
  import { playNow } from "../player.ts";
  import { openPlayer } from "../transition.ts";
  import { trackMenuAction } from "../trackMenu.svelte.ts";
  import Icon from "./Icon.svelte";

  let { artistName = "" } = $props();

  let detail = $state<ArtistDetail | null>(null);
  let loading = $state(true);
  let error = $state("");
  let likedIds = $state<string[]>(appState.likedTrackIds.slice());
  let activeTrackId = $state<string | null>(appState.currentTrack?.id ?? null);
  let isPlaying = $state(appState.isPlaying);
  let toast = $state("");
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let loadToken = 0;

  let albumOpen = $state(false);
  let albumLoading = $state(false);
  let albumDetail = $state<AlbumDetail | null>(null);
  let albumError = $state("");
  let albumToken = 0;

  const artistId = $derived.by(() => {
    if (typeof window === "undefined") return null;
    return new URLSearchParams(window.location.search).get("id");
  });

  const decodedName = $derived.by(() => {
    try {
      return decodeURIComponent(artistName);
    } catch {
      return artistName;
    }
  });

  const artist = $derived(detail?.artist ?? null);
  const tracks = $derived(detail?.tracks ?? []);
  const albums = $derived(detail?.albums ?? []);
  const isBand = $derived(!!detail?.is_band);
  const members = $derived(detail?.members ?? []);
  const totalMs = $derived(tracks.reduce((sum, t) => sum + (t.duration_ms || 0), 0));
  const topAlbum = $derived.by(() => {
    const counts = new Map<string, number>();
    for (const t of tracks) {
      if (!t.album) continue;
      counts.set(t.album, (counts.get(t.album) ?? 0) + 1);
    }
    let best = { title: "", count: 0 };
    for (const [title, count] of counts) {
      if (count > best.count) best = { title, count };
    }
    return best;
  });

  $effect(() => {
    const sync = () => {
      likedIds = appState.likedTrackIds.slice();
      activeTrackId = appState.currentTrack?.id ?? null;
      isPlaying = appState.isPlaying;
    };
    sync();
    const off = onStateChange(sync);
    return () => {
      off();
      if (toastTimer) clearTimeout(toastTimer);
    };
  });

  $effect(() => {
    void decodedName;
    const name = decodedName;
    if (!name) return;
    const token = ++loadToken;
    loading = true;
    error = "";
    detail = null;
    getArtistDetails(name, artistId)
      .then((res) => {
        if (token !== loadToken) return;
        detail = res;
      })
      .catch((e: any) => {
        if (token !== loadToken) return;
        error = typeof e === "string" ? e : e?.message ?? "Could not load this artist.";
      })
      .finally(() => {
        if (token === loadToken) loading = false;
      });
  });

  $effect(() => {
    if (!albumOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeAlbum();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function errorText(e: unknown, fallback: string) {
    if (typeof e === "string") return e;
    if (e && typeof e === "object" && "message" in e) {
      const m = (e as { message?: unknown }).message;
      if (typeof m === "string" && m.trim()) return m;
    }
    return fallback;
  }

  function showToast(message: string) {
    toast = message;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast = "";
    }, 3200);
  }

  function goBack() {
    if (typeof window !== "undefined" && window.history.length > 1) window.history.back();
    else setRoute("/library");
  }

  function formatTime(ms: number) {
    const total = Math.floor((ms || 0) / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  function formatTotal(ms: number) {
    const minutes = Math.round((ms || 0) / 60000);
    if (minutes <= 0) return "0 min";
    if (minutes < 60) return `${minutes} min`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
  }

  function sourceLabel(source: string) {
    return source === "youtube_music" ? "YouTube Music" : source === "spotify" ? "Spotify" : "Local files";
  }

  function initials(name: string) {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("");
  }

  function playTrack(track: DivineTrack, list: DivineTrack[], index: number, originEl?: Element | null) {
    if (!track) return;
    const queue = list.length ? list : [track];
    const safeIndex = Math.max(0, Math.min(index, queue.length - 1));
    if (originEl) openPlayer(originEl);
    playNow(track, queue, safeIndex).catch((e) => showToast(errorText(e, "Could not play this track.")));
    if (!originEl) openPlayer();
  }

  function playAll(shuffle = false) {
    if (tracks.length === 0) return;
    const index = shuffle ? Math.floor(Math.random() * tracks.length) : 0;
    playTrack(tracks[index], tracks, index);
  }

  function toggleLike(track: DivineTrack) {
    const next = !likedIds.includes(track.id);
    toggleLikedTrackId(track.id, next);
    likedIds = appState.likedTrackIds.slice();
    setLiked(track.id, next).catch(() => {
      toggleLikedTrackId(track.id, !next);
      likedIds = appState.likedTrackIds.slice();
    });
  }

  function openAlbum(album: DivineAlbum) {
    const token = ++albumToken;
    albumOpen = true;
    albumLoading = true;
    albumError = "";
    albumDetail = null;
    getAlbumDetails(album.title, album.artist || decodedName, album.id)
      .then((res) => {
        if (token !== albumToken) return;
        albumDetail = res;
      })
      .catch((e) => {
        if (token !== albumToken) return;
        albumError = errorText(e, "Could not load this album.");
      })
      .finally(() => {
        if (token === albumToken) albumLoading = false;
      });
  }

  function closeAlbum() {
    albumToken += 1;
    albumOpen = false;
    albumDetail = null;
    albumError = "";
    albumLoading = false;
  }

  function playAlbum(shuffle = false) {
    const list = albumDetail?.tracks ?? [];
    if (list.length === 0) return;
    const index = shuffle ? Math.floor(Math.random() * list.length) : 0;
    closeAlbum();
    playTrack(list[index], list, index);
  }

  function trackOpts(track: DivineTrack, list: DivineTrack[], index: number) {
    return { track, queue: list, index };
  }
</script>

<div class="artist-view">
  <div class="artist-backdrop" aria-hidden="true">
    {#if artist?.thumbnail}
      <div class="artist-backdrop-img" style="background-image:url('{artist.thumbnail.replace(/'/g, "\\'")}')"></div>
    {/if}
    <div class="artist-backdrop-shade"></div>
  </div>

  <div class="artist-inner">
  <header class="artist-topbar">
    <button class="back-btn" aria-label="Go back" onclick={goBack}>
      <Icon name="chevron-left" size={20} />
      <span>Back</span>
    </button>
  </header>

  {#if loading}
    <div class="artist-skeleton" aria-live="polite">
      <div class="sk-avatar"></div>
      <div class="sk-lines">
        <span class="sk-pill"></span>
        <span class="sk-title"></span>
        <span class="sk-sub"></span>
      </div>
    </div>
    <div class="artist-skeleton-list">
      {#each Array(6) as _, i}
        <div class="sk-row" style="animation-delay:{i * 55}ms">
          <span class="sk-art"></span>
          <span class="sk-copy"><i></i><b></b></span>
          <span class="sk-dur"></span>
        </div>
      {/each}
    </div>
  {:else if error}
    <div class="artist-state error" role="alert">
      <span class="state-icon"><Icon name="user" size={28} /></span>
      <span class="state-title">{error}</span>
      <button class="retry-btn" onclick={() => { detail = null; loading = true; error = ""; getArtistDetails(decodedName, artistId).then((r) => (detail = r)).catch((e) => (error = errorText(e, "Could not load this artist."))).finally(() => (loading = false)); }}>Try again</button>
    </div>
  {:else if detail && artist}
    <section class="artist-hero">
      <div class="hero-avatar" class:no-art={!artist.thumbnail}>
        {#if artist.thumbnail}
          <img src={artist.thumbnail} alt="" draggable="false" />
        {:else}
          <Icon name="user" size={64} />
        {/if}
      </div>
      <div class="hero-copy">
        <span class="hero-eyebrow">Artist</span>
        <h1 class="hero-name">{artist.name}</h1>
        <div class="hero-meta">
          <span class="meta-pill accent">{sourceLabel(artist.source)}</span>
          <span class="meta-pill">{tracks.length} {tracks.length === 1 ? "song" : "songs"}</span>
          <span class="meta-pill">{albums.length} {albums.length === 1 ? "album" : "albums"}</span>
          {#if totalMs > 0}
            <span class="meta-pill">{formatTotal(totalMs)}</span>
          {/if}
        </div>
        <div class="hero-actions">
          <button class="action-btn primary" disabled={tracks.length === 0} onclick={() => playAll(false)}>
            <Icon name="play" size={18} /><span>Play all</span>
          </button>
          <button class="action-btn" disabled={tracks.length === 0} onclick={() => playAll(true)}>
            <Icon name="shuffle" size={18} /><span>Shuffle</span>
          </button>
        </div>
      </div>
    </section>

    {#if isBand}
      <section class="artist-section members-section" aria-label="Band members">
        <div class="section-head">
          <h2>Members</h2>
          <span class="section-count">{members.length}</span>
        </div>
        {#if members.length > 0}
          <div class="members-row">
            {#each members as member, i (member.name + ":" + i)}
              <div class="member-chip" class:former={!member.current} title={member.current ? "Current member" : "Former member"}>
                <span class="member-avatar" aria-hidden="true">{initials(member.name)}</span>
                <span class="member-copy">
                  <span class="member-name">{member.name}</span>
                  <span class="member-role">
                    {member.roles.join(", ")}{member.years ? ` · ${member.years}` : ""}{member.current ? "" : " · former"}
                  </span>
                </span>
              </div>
            {/each}
          </div>
        {:else}
          <div class="artist-empty">Members are not listed for this band.</div>
        {/if}
      </section>
    {/if}

    {#if albums.length > 0}
      <section class="artist-section" aria-label="Albums">
        <div class="section-head">
          <h2>Albums</h2>
          <span class="section-count">{albums.length}</span>
        </div>
        <div class="album-grid">
          {#each albums as album, i (album.id + ":" + i)}
            <button class="album-card" onclick={() => openAlbum(album)} aria-label={`Open ${album.title}`}>
              <span class="album-art" class:no-art={!album.thumbnail}>
                {#if album.thumbnail}
                  <img src={album.thumbnail} alt="" draggable="false" loading="lazy" />
                {:else}
                  <Icon name="disc" size={34} />
                {/if}
                <span class="album-play" aria-hidden="true"><Icon name="play" size={16} /></span>
              </span>
              <span class="album-title">{album.title}</span>
              <span class="album-sub">{album.year ? `${album.year} · ` : ""}{album.artist || artist.name}</span>
            </button>
          {/each}
        </div>
      </section>
    {/if}

    <section class="artist-section" aria-label="Songs">
      <div class="section-head">
        <h2>Songs</h2>
        <span class="section-count">{tracks.length}</span>
      </div>
      {#if tracks.length === 0}
        <div class="artist-empty">No songs found for this artist yet.</div>
      {:else}
        <div class="song-list">
          {#each tracks as track, i (track.id + ":" + i)}
            <div
              class="song-row"
              class:active={activeTrackId === track.id}
              use:trackMenuAction={() => trackOpts(track, tracks, i)}
              style="--i:{Math.min(i, 14)}"
            >
              <button
                class="song-main"
                aria-label={`Play ${track.title} by ${track.artist}`}
                onclick={(e) => playTrack(track, tracks, i, e.currentTarget.querySelector(".song-art"))}
              >
                <span class="song-art" data-mini-origin>
                  {#if track.thumbnail}
                    <img src={track.thumbnail} alt="" draggable="false" loading="lazy" />
                  {:else}
                    <Icon name="music" size={18} />
                  {/if}
                  {#if activeTrackId === track.id && isPlaying}
                    <span class="playing-badge" aria-hidden="true"><Icon name="play" size={11} /></span>
                  {/if}
                </span>
                <span class="song-copy">
                  <span class="song-title">{track.title}</span>
                  <span class="song-sub">{track.album || artist.name}</span>
                </span>
                <span class="song-dur">{formatTime(track.duration_ms)}</span>
              </button>
              <button
                class="like-btn"
                class:on={likedIds.includes(track.id)}
                aria-label={likedIds.includes(track.id) ? `Unlike ${track.title}` : `Like ${track.title}`}
                aria-pressed={likedIds.includes(track.id)}
                onclick={() => toggleLike(track)}
              >
                <Icon name="heart" size={18} filled={likedIds.includes(track.id)} />
              </button>
            </div>
          {/each}
        </div>
      {/if}
    </section>

    <section class="artist-section" aria-label="About">
      <div class="section-head">
        <h2>About</h2>
      </div>
      <div class="about-card">
        <div class="about-row">
          <span class="about-label">Artist</span>
          <span class="about-value">{artist.name}</span>
        </div>
        <div class="about-row">
          <span class="about-label">Source</span>
          <span class="about-value">{sourceLabel(artist.source)}</span>
        </div>
        <div class="about-row">
          <span class="about-label">Catalog here</span>
          <span class="about-value">{tracks.length} songs across {albums.length} albums</span>
        </div>
        {#if topAlbum.title}
          <div class="about-row">
            <span class="about-label">Most represented album</span>
            <span class="about-value">{topAlbum.title} ({topAlbum.count} {topAlbum.count === 1 ? "song" : "songs"})</span>
          </div>
        {/if}
        {#if totalMs > 0}
          <div class="about-row">
            <span class="about-label">Total runtime</span>
            <span class="about-value">{formatTotal(totalMs)}</span>
          </div>
        {/if}
      </div>
    </section>
  {/if}
  </div>

  {#if toast}
    <div class="artist-toast" role="status">{toast}</div>
  {/if}

  {#if albumOpen}
    <div class="album-sheet-backdrop" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) closeAlbum(); }}>
      <div class="album-sheet" role="dialog" aria-modal="true" aria-label={albumDetail?.album.title ?? "Album"}>
        <div class="sheet-handle" aria-hidden="true"></div>
        {#if albumLoading}
          <div class="album-sheet-loading" aria-live="polite">
            {#each Array(5) as _, i}
              <div class="sk-row"><span class="sk-art"></span><span class="sk-copy"><i></i><b></b></span><span class="sk-dur"></span></div>
            {/each}
          </div>
        {:else if albumError}
          <div class="artist-state error">
            <span>{albumError}</span>
            <button class="sheet-close" onclick={closeAlbum}>Close</button>
          </div>
        {:else if albumDetail}
          <div class="album-sheet-head">
            <span class="album-sheet-art" class:no-art={!albumDetail.album.thumbnail}>
              {#if albumDetail.album.thumbnail}
                <img src={albumDetail.album.thumbnail} alt="" draggable="false" />
              {:else}
                <Icon name="disc" size={30} />
              {/if}
            </span>
            <div class="album-sheet-copy">
              <span class="sheet-eyebrow">Album</span>
              <span class="album-sheet-title">{albumDetail.album.title}</span>
              <span class="album-sheet-sub">{albumDetail.album.artist || artist?.name}{albumDetail.album.year ? ` · ${albumDetail.album.year}` : ""} · {albumDetail.tracks.length} songs</span>
              <div class="album-sheet-actions">
                <button class="action-btn primary small" disabled={albumDetail.tracks.length === 0} onclick={() => playAlbum(false)}>
                  <Icon name="play" size={15} /><span>Play album</span>
                </button>
                <button class="action-btn small" disabled={albumDetail.tracks.length === 0} onclick={() => playAlbum(true)}>
                  <Icon name="shuffle" size={15} /><span>Shuffle</span>
                </button>
              </div>
            </div>
            <button class="sheet-close icon-only" aria-label="Close album" onclick={closeAlbum}>
              <Icon name="close" size={18} />
            </button>
          </div>
          {#if albumDetail.tracks.length === 0}
            <div class="artist-empty">No tracks found for this album.</div>
          {:else}
            <div class="song-list album-track-list">
              {#each albumDetail.tracks as track, i (track.id + ":" + i)}
                <div
                  class="song-row"
                  class:active={activeTrackId === track.id}
                  use:trackMenuAction={() => trackOpts(track, albumDetail?.tracks ?? [], i)}
                >
                  <button
                    class="song-main"
                    aria-label={`Play ${track.title}`}
                    onclick={(e) => {
                      const list = albumDetail?.tracks ?? [];
                      const idx = i;
                      closeAlbum();
                      playTrack(track, list, idx, e.currentTarget.querySelector(".song-art"));
                    }}
                  >
                    <span class="song-index">{String(i + 1).padStart(2, "0")}</span>
                    <span class="song-copy">
                      <span class="song-title">{track.title}</span>
                      <span class="song-sub">{track.artist}</span>
                    </span>
                    <span class="song-dur">{formatTime(track.duration_ms)}</span>
                  </button>
                  <button
                    class="like-btn"
                    class:on={likedIds.includes(track.id)}
                    aria-label={likedIds.includes(track.id) ? `Unlike ${track.title}` : `Like ${track.title}`}
                    aria-pressed={likedIds.includes(track.id)}
                    onclick={() => toggleLike(track)}
                  >
                    <Icon name="heart" size={18} filled={likedIds.includes(track.id)} />
                  </button>
                </div>
              {/each}
            </div>
          {/if}
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .artist-view {
    position: relative;
    min-height: 100%;
    padding: 0;
    color: #f2f2ee;
  }

  .artist-inner {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 1640px;
    margin: 0 auto;
    padding: calc(8px + env(safe-area-inset-top, 0px)) clamp(16px, 2.6vw, 44px) 220px;
  }

  .artist-backdrop {
    position: absolute;
    top: -20px;
    left: 0;
    right: calc(-1 * var(--dock-gutter, 0px));
    height: 460px;
    overflow: hidden;
    pointer-events: none;
    z-index: 0;
    border-radius: 0 0 44px 44px;
    mask-image: linear-gradient(to bottom, #000 55%, transparent 100%);
    -webkit-mask-image: linear-gradient(to bottom, #000 55%, transparent 100%);
  }

  .artist-backdrop-img {
    position: absolute;
    inset: 0;
    background-size: cover;
    background-position: center;
    filter: blur(46px) saturate(130%);
    opacity: 0.5;
    transform: scale(1.2);
  }

  .artist-backdrop-shade {
    position: absolute;
    inset: 0;
    background: radial-gradient(ellipse at 30% 20%, rgba(124, 58, 237, 0.25), transparent 60%),
      linear-gradient(to bottom, rgba(12, 12, 13, 0.25), rgba(12, 12, 13, 0.92));
  }

  .artist-topbar,
  .artist-hero,
  .artist-section,
  .artist-state,
  .artist-skeleton,
  .artist-skeleton-list {
    position: relative;
    z-index: 1;
  }

  .artist-topbar {
    display: flex;
    align-items: center;
    padding: 4px 0 12px;
  }

  .back-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 8px 14px 8px 8px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    color: #f2f2ee;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
  }

  .back-btn:hover {
    background: rgba(255, 255, 255, 0.12);
  }

  .artist-hero {
    display: flex;
    align-items: flex-end;
    gap: 26px;
    padding: 18px 4px 30px;
  }

  .hero-avatar {
    width: 188px;
    height: 188px;
    flex: 0 0 188px;
    border-radius: 50%;
    overflow: hidden;
    border: 1px solid rgba(255, 255, 255, 0.16);
    box-shadow: 0 26px 70px rgba(0, 0, 0, 0.55);
    background: linear-gradient(145deg, #2a2a2d, #151517);
    display: grid;
    place-items: center;
    color: rgba(255, 255, 255, 0.5);
  }

  .hero-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .hero-copy {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    padding-bottom: 4px;
  }

  .hero-eyebrow {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 1.6px;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.55);
  }

  .hero-name {
    margin: 0;
    font-size: clamp(34px, 5.4vw, 64px);
    line-height: 1.02;
    font-weight: 800;
    letter-spacing: -0.02em;
    overflow-wrap: anywhere;
  }

  .hero-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .meta-pill {
    padding: 5px 10px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.08);
    font-size: 12px;
    color: rgba(255, 255, 255, 0.75);
  }

  .meta-pill.accent {
    background: rgba(242, 242, 238, 0.92);
    color: #141416;
    font-weight: 650;
    border-color: transparent;
  }

  .hero-actions {
    display: flex;
    gap: 10px;
    margin-top: 8px;
  }

  .action-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 11px 22px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: rgba(255, 255, 255, 0.08);
    color: #f2f2ee;
    font: inherit;
    font-size: 14px;
    font-weight: 650;
    cursor: pointer;
    transition: transform 140ms ease, background 140ms ease;
  }

  .action-btn:hover {
    background: rgba(255, 255, 255, 0.14);
  }

  .action-btn:active {
    transform: scale(0.965);
  }

  .action-btn:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .action-btn.primary {
    background: #f2f2ee;
    color: #121214;
    border-color: transparent;
    padding-inline: 28px;
  }

  .action-btn.small {
    padding: 8px 14px;
    font-size: 12.5px;
  }

  .artist-section {
    margin-top: 26px;
  }

  .section-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-bottom: 12px;
    padding: 0 4px;
  }

  .section-head h2 {
    margin: 0;
    font-size: 20px;
    font-weight: 750;
    letter-spacing: -0.01em;
  }

  .section-count {
    font-size: 12.5px;
    color: rgba(255, 255, 255, 0.45);
  }

  .members-section {
    margin-top: 18px;
  }

  .members-row {
    display: flex;
    gap: 10px;
    overflow-x: auto;
    padding: 2px 4px 8px;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .members-row::-webkit-scrollbar {
    display: none;
  }

  .member-chip {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 16px 9px 9px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid rgba(255, 255, 255, 0.08);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
  }

  .member-chip.former {
    opacity: 0.62;
  }

  .member-avatar {
    width: 38px;
    height: 38px;
    flex: 0 0 38px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: linear-gradient(145deg, rgba(255, 255, 255, 0.18), rgba(255, 255, 255, 0.06));
    border: 1px solid rgba(255, 255, 255, 0.12);
    font-size: 12.5px;
    font-weight: 750;
    letter-spacing: 0.3px;
    color: #f2f2ee;
  }

  .member-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .member-name {
    font-size: 13px;
    font-weight: 650;
    white-space: nowrap;
  }

  .member-role {
    font-size: 11.5px;
    color: rgba(255, 255, 255, 0.52);
    white-space: nowrap;
  }

  .album-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(152px, 1fr));
    gap: 14px;
  }

  .album-card {
    display: flex;
    flex-direction: column;
    text-align: left;
    gap: 4px;
    padding: 10px;
    border-radius: 18px;
    border: 1px solid rgba(255, 255, 255, 0.06);
    background: rgba(255, 255, 255, 0.04);
    color: inherit;
    font: inherit;
    cursor: pointer;
    transition: background 160ms ease, transform 160ms ease;
  }

  .album-card:hover {
    background: rgba(255, 255, 255, 0.08);
  }

  .album-card:active {
    transform: scale(0.975);
  }

  .album-art {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 12px;
    overflow: hidden;
    margin-bottom: 8px;
    background: linear-gradient(145deg, #27272b, #18181b);
    display: grid;
    place-items: center;
    color: rgba(255, 255, 255, 0.45);
  }

  .album-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .album-play {
    position: absolute;
    right: 8px;
    bottom: 8px;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: #f2f2ee;
    color: #121214;
    display: grid;
    place-items: center;
    opacity: 0;
    transform: translateY(6px) scale(0.9);
    transition: opacity 160ms ease, transform 160ms ease;
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.45);
  }

  .album-card:hover .album-play,
  .album-card:focus-visible .album-play {
    opacity: 1;
    transform: translateY(0) scale(1);
  }

  .album-title {
    font-size: 13.5px;
    font-weight: 650;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .album-sub {
    font-size: 11.5px;
    color: rgba(255, 255, 255, 0.5);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .song-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px;
    border-radius: 20px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.05);
  }

  .song-row {
    display: flex;
    align-items: center;
    border-radius: 14px;
    transition: background 140ms ease;
  }

  .song-row:hover {
    background: rgba(255, 255, 255, 0.06);
  }

  .song-row.active {
    background: rgba(255, 255, 255, 0.09);
  }

  .song-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 10px;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .song-art {
    position: relative;
    width: 46px;
    height: 46px;
    flex: 0 0 46px;
    border-radius: 10px;
    overflow: hidden;
    background: rgba(255, 255, 255, 0.07);
    display: grid;
    place-items: center;
    color: rgba(255, 255, 255, 0.45);
  }

  .song-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .playing-badge {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: rgba(0, 0, 0, 0.45);
    color: #f2f2ee;
  }

  .song-index {
    width: 28px;
    flex: 0 0 28px;
    text-align: center;
    font-size: 12px;
    color: rgba(255, 255, 255, 0.45);
    font-variant-numeric: tabular-nums;
  }

  .song-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 2px;
    flex: 1;
  }

  .song-title,
  .song-sub {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .song-title {
    font-size: 14px;
    font-weight: 600;
  }

  .song-row.active .song-title {
    color: #ffffff;
  }

  .song-sub {
    font-size: 12px;
    color: rgba(255, 255, 255, 0.5);
  }

  .song-dur {
    font-size: 12px;
    color: rgba(255, 255, 255, 0.45);
    font-variant-numeric: tabular-nums;
    flex: 0 0 auto;
  }

  .like-btn {
    width: 42px;
    height: 42px;
    flex: 0 0 42px;
    margin-right: 6px;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: rgba(255, 255, 255, 0.55);
    display: grid;
    place-items: center;
    cursor: pointer;
  }

  .like-btn:hover {
    background: rgba(255, 255, 255, 0.08);
    color: #ffffff;
  }

  .like-btn.on {
    color: #ff5a5f;
  }

  .about-card {
    padding: 8px 18px;
    border-radius: 20px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid rgba(255, 255, 255, 0.06);
  }

  .about-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 18px;
    padding: 13px 0;
    border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  }

  .about-row:last-child {
    border-bottom: none;
  }

  .about-label {
    font-size: 12.5px;
    color: rgba(255, 255, 255, 0.5);
    flex: 0 0 auto;
  }

  .about-value {
    font-size: 13.5px;
    font-weight: 550;
    text-align: right;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .artist-empty {
    padding: 24px;
    border-radius: 18px;
    background: rgba(255, 255, 255, 0.03);
    color: rgba(255, 255, 255, 0.55);
    font-size: 13.5px;
    text-align: center;
  }

  .artist-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 70px 20px;
    text-align: center;
  }

  .state-icon {
    width: 62px;
    height: 62px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: rgba(255, 255, 255, 0.07);
    color: rgba(255, 255, 255, 0.55);
  }

  .state-title {
    font-size: 15px;
    font-weight: 600;
  }

  .retry-btn {
    padding: 10px 18px;
    border-radius: 999px;
    border: none;
    background: #f2f2ee;
    color: #121214;
    font: inherit;
    font-size: 13px;
    font-weight: 650;
    cursor: pointer;
  }

  .artist-toast {
    position: fixed;
    left: 50%;
    bottom: calc(108px + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    z-index: 1400;
    padding: 10px 16px;
    border-radius: 999px;
    background: rgba(24, 24, 26, 0.96);
    border: 1px solid rgba(255, 255, 255, 0.12);
    font-size: 12.5px;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
    max-width: 86vw;
  }

  .artist-skeleton {
    display: flex;
    align-items: flex-end;
    gap: 26px;
    padding: 18px 4px 30px;
  }

  .sk-avatar {
    width: 188px;
    height: 188px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.07);
    animation: pulse 1.2s ease-in-out infinite;
  }

  .sk-lines {
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: 1;
  }

  .sk-pill,
  .sk-title,
  .sk-sub {
    display: block;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.07);
    animation: pulse 1.2s ease-in-out infinite;
  }

  .sk-pill { width: 70px; height: 20px; border-radius: 999px; }
  .sk-title { width: min(360px, 70%); height: 48px; }
  .sk-sub { width: min(240px, 50%); height: 18px; }

  .artist-skeleton-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    border-radius: 20px;
    background: rgba(255, 255, 255, 0.03);
  }

  .sk-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px;
  }

  .sk-art {
    width: 46px;
    height: 46px;
    flex: 0 0 46px;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.07);
    animation: pulse 1.2s ease-in-out infinite;
  }

  .sk-copy {
    display: flex;
    flex-direction: column;
    gap: 7px;
    flex: 1;
  }

  .sk-copy i,
  .sk-copy b {
    display: block;
    height: 11px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.07);
    animation: pulse 1.2s ease-in-out infinite;
  }

  .sk-copy i { width: 42%; }
  .sk-copy b { width: 26%; opacity: 0.7; }

  .sk-dur {
    width: 36px;
    height: 11px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.07);
  }

  .album-sheet-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1100;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    background: rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    padding: 12px;
    padding-bottom: calc(12px + env(safe-area-inset-bottom, 0px));
  }

  .album-sheet {
    width: min(720px, 100%);
    max-height: min(82vh, 760px);
    overflow-y: auto;
    border-radius: 26px;
    padding: 10px 14px 18px;
    background: #171719;
    border: 1px solid rgba(255, 255, 255, 0.1);
    box-shadow: 0 30px 80px rgba(0, 0, 0, 0.65);
    animation: sheet-in 220ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .sheet-handle {
    width: 42px;
    height: 4px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.22);
    margin: 2px auto 12px;
  }

  .album-sheet-head {
    display: flex;
    gap: 16px;
    align-items: center;
    padding: 4px 4px 16px;
  }

  .album-sheet-art {
    width: 98px;
    height: 98px;
    flex: 0 0 98px;
    border-radius: 14px;
    overflow: hidden;
    background: linear-gradient(145deg, #2a2a2d, #18181a);
    display: grid;
    place-items: center;
    color: rgba(255, 255, 255, 0.45);
  }

  .album-sheet-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .album-sheet-copy {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    flex: 1;
  }

  .sheet-eyebrow {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 1.4px;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.45);
  }

  .album-sheet-title {
    font-size: 20px;
    font-weight: 750;
    line-height: 1.15;
    overflow-wrap: anywhere;
  }

  .album-sheet-sub {
    font-size: 12px;
    color: rgba(255, 255, 255, 0.55);
  }

  .album-sheet-actions {
    display: flex;
    gap: 8px;
    margin-top: 8px;
    flex-wrap: wrap;
  }

  .sheet-close {
    flex: 0 0 auto;
    padding: 8px 14px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: rgba(255, 255, 255, 0.06);
    color: #f2f2ee;
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .sheet-close.icon-only {
    width: 36px;
    height: 36px;
    padding: 0;
    display: grid;
    place-items: center;
    align-self: flex-start;
  }

  .album-track-list {
    background: rgba(255, 255, 255, 0.035);
  }

  .album-sheet-loading {
    padding: 8px 4px;
  }

  @keyframes pulse {
    0%, 100% { opacity: 0.55; }
    50% { opacity: 1; }
  }

  @keyframes sheet-in {
    from { opacity: 0; transform: translateY(24px) scale(0.98); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }

  @media (min-width: 1024px) {
    .artist-inner {
      padding-top: calc(14px + env(safe-area-inset-top, 0px));
    }

    .artist-hero {
      gap: 32px;
      padding: 24px 6px 36px;
    }

    .hero-avatar,
    .sk-avatar {
      width: 224px;
      height: 224px;
      flex-basis: 224px;
    }

    .hero-name {
      font-size: clamp(40px, 4.4vw, 76px);
    }

    .hero-meta {
      gap: 8px;
    }

    .meta-pill {
      font-size: 13px;
      padding: 6px 12px;
    }

    .artist-section {
      margin-top: 30px;
    }

    .section-head h2 {
      font-size: 22px;
    }

    .members-row {
      flex-wrap: wrap;
      overflow-x: visible;
      padding-bottom: 2px;
    }

    .album-grid {
      grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
      gap: 16px;
    }

    .album-title {
      font-size: 14.5px;
    }

    .song-list {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px 12px;
      padding: 10px;
    }

    .song-row {
      min-width: 0;
    }

    .song-main {
      padding: 9px 10px;
      gap: 13px;
    }

    .song-art {
      width: 50px;
      height: 50px;
      flex-basis: 50px;
    }

    .song-title {
      font-size: 14.5px;
    }

    .about-card {
      padding: 10px 22px;
    }
  }

  @media (max-width: 720px) {
    .artist-inner {
      padding: calc(6px + env(safe-area-inset-top, 0px)) 14px 200px;
    }

    .artist-hero {
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 16px;
      padding-top: 8px;
    }

    .hero-avatar,
    .sk-avatar {
      width: 136px;
      height: 136px;
      flex-basis: 136px;
    }

    .hero-meta,
    .hero-actions {
      justify-content: center;
    }

    .artist-skeleton {
      flex-direction: column;
      align-items: center;
    }

    .sk-lines {
      align-items: center;
      width: 100%;
    }

    .album-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }

    .song-art {
      width: 42px;
      height: 42px;
      flex-basis: 42px;
    }

    .about-row {
      flex-direction: column;
      gap: 4px;
    }

    .about-value {
      text-align: left;
    }

    .album-sheet {
      max-height: 88vh;
      border-radius: 22px;
    }

    .album-sheet-head {
      align-items: flex-start;
      flex-wrap: wrap;
    }

    .album-sheet-art {
      width: 76px;
      height: 76px;
      flex-basis: 76px;
    }
  }
</style>
