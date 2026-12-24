<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { goBack } from "../state.ts";
  import {
    addLocalFiles,
    addTracksToPlaylist,
    getPlaylists,
    importM3uIntoPlaylist,
    pickAudioFolder,
    pickLocalAudioFiles,
    pickPlaylistFile,
    searchTracks,
  } from "../api.ts";
  import type { DivineTrack, DivinePlaylist } from "../api.ts";
  import {
    clearPlaylistTracks,
    isStalePlaylistMeta,
    readPlaylistMeta,
    readPlaylistTracks,
    writePlaylistMeta,
    writePlaylistTracks,
  } from "../cache.ts";
  import Icon from "./Icon.svelte";

  let { playlistId = "" } = $props();

  let meta = $state<DivinePlaylist | null>(null);
  let addText = $state("");
  let addRows = $state<ImportRow[]>([]);
  let addError = $state("");
  let importBusy = $state(false);
  let importToken = 0;
  let importRowSeq = 0;
  let manualRowId = $state<number | null>(null);
  let manualQuery = $state("");
  let manualResults = $state<DivineTrack[]>([]);
  let manualBusy = $state(false);
  let manualError = $state("");
  let manualToken = 0;
  let toast = $state("");
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let localBusy = $state(false);

  type ImportRowStatus = "searching" | "matched" | "added" | "duplicate" | "unmatched" | "error";

  interface ImportRow {
    id: number;
    line: string;
    status: ImportRowStatus;
    track: DivineTrack | null;
    message: string;
  }

  const IMPORT_NOISE = new Set([
    "the", "a", "an", "and", "of", "in", "on", "to", "by", "from", "with",
    "feat", "ft", "featuring", "official", "video", "audio", "lyrics", "lyric",
    "remaster", "remastered", "version", "edit", "mix",
  ]);

  const importAddedCount = $derived(addRows.filter((row) => row.status === "added").length);
  const importDuplicateCount = $derived(addRows.filter((row) => row.status === "duplicate").length);
  const importSearchingCount = $derived(addRows.filter((row) => row.status === "searching").length);
  const importOpenCount = $derived(
    addRows.filter((row) => row.status === "unmatched" || row.status === "error" || row.status === "matched").length,
  );
  const importProgress = $derived(
    addRows.length > 0 ? Math.round(((importAddedCount + importDuplicateCount) / addRows.length) * 100) : 0,
  );

  function applyFetchedMeta(found: DivinePlaylist | undefined) {
    if (!found) return;
    const current = readPlaylistMeta(playlistId) ?? meta;
    if (isStalePlaylistMeta(found, current)) {
      if (current) meta = current;
      return;
    }
    meta = found;
    writePlaylistMeta(found);
  }

  onMount(() => {
    let alive = true;
    void (async () => {
      const cachedMeta = readPlaylistMeta(playlistId);
      if (cachedMeta) meta = cachedMeta;
      try {
        const list = await getPlaylists();
        if (!alive) return;
        applyFetchedMeta((list ?? []).find((playlist) => playlist.id === playlistId));
      } catch {
        if (!alive) return;
        if (!meta) {
          try {
            const list = await getPlaylists();
            if (!alive) return;
            applyFetchedMeta((list ?? []).find((playlist) => playlist.id === playlistId));
          } catch {}
        }
      }
    })();
    return () => { alive = false; };
  });

  onDestroy(() => {
    importToken += 1;
    manualToken += 1;
    if (toastTimer) clearTimeout(toastTimer);
  });

  function errorMessage(e: unknown, fallback: string): string {
    if (typeof e === "string" && e.trim()) return e;
    if (e && typeof e === "object" && "message" in e) {
      const message = (e as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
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

  function backToPlaylist() {
    goBack(`/playlist/${encodeURIComponent(playlistId)}`);
  }

  function normalizeImportText(value: string): string {
    return value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  }

  function importTokens(value: string): string[] {
    return normalizeImportText(value)
      .split(/\s+/)
      .filter((token) => token.length > 0 && !IMPORT_NOISE.has(token));
  }

  function looksLikeImportMatch(line: string, track: DivineTrack): boolean {
    const tokens = importTokens(line);
    if (tokens.length === 0) return false;
    const titleTokens = importTokens(track.title);
    const candidate = new Set([...titleTokens, ...importTokens(track.artist), ...importTokens(track.album)]);
    const matched = tokens.filter((token) => candidate.has(token)).length;
    if (matched === 0) return false;
    const titleHit = tokens.some((token) => titleTokens.includes(token));
    if (!titleHit) return false;
    return matched >= Math.ceil(tokens.length * 0.5);
  }

  function parseImportLines(raw: string): string[] {
    const seen = new Set<string>();
    const lines: string[] = [];
    for (const part of raw.split(/\r?\n/)) {
      const line = part.replace(/^\s*(?:\d+[.)]\s*|[-*•]\s*)/, "").trim();
      if (!line) continue;
      const key = line.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(line);
    }
    return lines;
  }

  function updateImportRow(id: number, patch: Partial<ImportRow>) {
    addRows = addRows.map((row) => (row.id === id ? { ...row, ...patch } : row));
  }

  function applyAddedTracks(added: DivineTrack[], updated: DivinePlaylist | null) {
    if (updated && updated.id === playlistId) {
      meta = updated;
      writePlaylistMeta(updated);
    }
    if (added.length === 0) return;
    const cached = readPlaylistTracks(playlistId);
    if (!cached) return;
    const seen = new Set(cached.map((track) => track.id));
    const additions = added.filter((track) => !seen.has(track.id));
    if (additions.length === 0) return;
    const next = [...cached, ...additions];
    const total = meta?.track_count ?? next.length;
    if (next.length >= total) {
      writePlaylistTracks(playlistId, next);
    } else {
      clearPlaylistTracks(playlistId);
    }
  }

  async function importLocalToPlaylist(folder: boolean) {
    if (localBusy) return;
    localBusy = true;
    try {
      const paths = folder ? await pickAudioFolder() : await pickLocalAudioFiles();
      if (paths.length === 0) return;
      const result = await addLocalFiles(playlistId, paths);
      if (result.playlist && result.playlist.id === playlistId) {
        meta = result.playlist;
        writePlaylistMeta(result.playlist);
      }
      clearPlaylistTracks(playlistId);
      const added = result.added_track_ids.length;
      const skipped = result.skipped.length;
      showToast(
        added === 0
          ? skipped > 0 ? `${skipped} files were skipped` : "Nothing new to add"
          : `Added ${added} ${added === 1 ? "file" : "files"}${skipped > 0 ? ` · ${skipped} skipped` : ""}`,
      );
    } catch (e) {
      showToast(errorMessage(e, "Could not import those files."));
    } finally {
      localBusy = false;
    }
  }

  async function importM3uToPlaylist() {
    if (localBusy) return;
    localBusy = true;
    try {
      const path = await pickPlaylistFile();
      if (!path) return;
      const result = await importM3uIntoPlaylist(playlistId, path);
      if (result.playlist && result.playlist.id === playlistId) {
        meta = result.playlist;
        writePlaylistMeta(result.playlist);
      }
      clearPlaylistTracks(playlistId);
      const added = result.added_track_ids.length;
      const skipped = result.skipped.length;
      showToast(
        added === 0
          ? skipped > 0 ? `${skipped} files were not found` : "Nothing new to add"
          : `Added ${added} ${added === 1 ? "song" : "songs"}${skipped > 0 ? ` · ${skipped} not found` : ""}`,
      );
    } catch (e) {
      showToast(errorMessage(e, "Could not import that playlist file."));
    } finally {
      localBusy = false;
    }
  }

  function resetImportForm() {
    importToken += 1;
    importBusy = false;
    manualToken += 1;
    manualBusy = false;
    manualRowId = null;
    manualResults = [];
    manualError = "";
    addError = "";
    if (addRows.length > 0) addText = addRows.map((row) => row.line).join("\n");
    addRows = [];
  }

  function closeManualSearch() {
    manualToken += 1;
    manualRowId = null;
    manualBusy = false;
    manualResults = [];
    manualError = "";
  }

  async function addResolvedTracks(rowsToAdd: ImportRow[]) {
    const targets = rowsToAdd.filter((row) => row.track);
    if (targets.length === 0) return;
    const token = importToken;
    const ids = new Set(targets.map((row) => row.id));
    if (token === importToken) {
      addRows = addRows.map((row) => (ids.has(row.id) ? { ...row, status: "matched", message: "Adding…" } : row));
    }
    const tracksToAdd = targets.map((row) => row.track as DivineTrack);
    try {
      const result = await addTracksToPlaylist(playlistId, tracksToAdd);
      const addedIds = new Set(result.added_track_ids);
      const newTracks = tracksToAdd.filter((track) => addedIds.has(track.id));
      applyAddedTracks(newTracks, result.playlist);
      if (token !== importToken) return;
      let duplicates = 0;
      addRows = addRows.map((row) => {
        if (!ids.has(row.id)) return row;
        const wasAdded = !!row.track && addedIds.has(row.track.id);
        if (!wasAdded) duplicates += 1;
        return wasAdded
          ? { ...row, status: "added", message: "Added to playlist" }
          : { ...row, status: "duplicate", message: "Already in this playlist" };
      });
      const addedCount = result.added_track_ids.length;
      if (addedCount === 0) {
        showToast("Already in this playlist");
      } else if (duplicates > 0) {
        showToast(`Added ${addedCount} · ${duplicates} already in playlist`);
      } else {
        showToast(addedCount === 1 ? "Added 1 song" : `Added ${addedCount} songs`);
      }
    } catch (e) {
      if (token !== importToken) return;
      const message = errorMessage(e, "Could not add songs.");
      addRows = addRows.map((row) =>
        ids.has(row.id) ? { ...row, status: "error", message } : row,
      );
      showToast(message);
    }
  }

  async function startImport() {
    if (importBusy) return;
    const lines = parseImportLines(addText);
    if (lines.length === 0) {
      addError = "Add at least one song first.";
      return;
    }
    addError = "";
    importBusy = true;
    const token = ++importToken;
    manualRowId = null;
    manualResults = [];
    manualError = "";
    manualBusy = false;
    manualToken += 1;
    addRows = lines.map((line) => ({
      id: ++importRowSeq,
      line,
      status: "searching",
      track: null,
      message: "Looking for a match…",
    }));
    const matched: ImportRow[] = [];
    let cursor = 0;
    const workerCount = Math.min(3, addRows.length);
    const worker = async () => {
      while (true) {
        const index = cursor++;
        if (index >= addRows.length) return;
        if (token !== importToken) return;
        const row = addRows[index];
        if (!row) return;
        try {
          const results = (await searchTracks(row.line, 8)) ?? [];
          if (token !== importToken) return;
          const best = results.find((candidate) => looksLikeImportMatch(row.line, candidate)) ?? null;
          if (best) {
            const resolvedRow: ImportRow = { ...row, track: best, status: "matched", message: `Matched: ${best.title} — ${best.artist}` };
            updateImportRow(row.id, resolvedRow);
            matched.push(resolvedRow);
          } else {
            updateImportRow(row.id, {
              status: "unmatched",
              track: null,
              message: results.length > 0 ? "No confident match. Search for it yourself." : "No results found. Search for it yourself.",
            });
          }
        } catch (e) {
          if (token !== importToken) return;
          updateImportRow(row.id, {
            status: "unmatched",
            track: null,
            message: errorMessage(e, "Search failed. Try searching for it yourself."),
          });
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      if (token !== importToken) return;
      matched.sort((a, b) => a.id - b.id);
      if (matched.length > 0) await addResolvedTracks(matched);
    } finally {
      if (token === importToken) importBusy = false;
    }
  }

  function openManualSearch(row: ImportRow) {
    manualRowId = row.id;
    manualQuery = row.line;
    manualResults = [];
    manualError = "";
    void runManualSearch(row.line);
  }

  async function runManualSearch(rawQuery = manualQuery) {
    const q = rawQuery.trim();
    if (q.length < 2) {
      manualError = "Type at least 2 characters to search.";
      manualResults = [];
      return;
    }
    const token = ++manualToken;
    manualBusy = true;
    manualError = "";
    try {
      const results = (await searchTracks(q, 12)) ?? [];
      if (token !== manualToken) return;
      manualResults = results;
      if (results.length === 0) manualError = "No songs found. Try a shorter query.";
    } catch (e) {
      if (token !== manualToken) return;
      manualResults = [];
      manualError = errorMessage(e, "Search failed. Try again.");
    } finally {
      if (token === manualToken) manualBusy = false;
    }
  }

  async function addManualMatch(row: ImportRow, track: DivineTrack) {
    const token = importToken;
    updateImportRow(row.id, { status: "matched", track, message: "Adding…" });
    try {
      const result = await addTracksToPlaylist(playlistId, [track]);
      const wasAdded = result.added_track_ids.includes(track.id);
      applyAddedTracks(wasAdded ? [track] : [], result.playlist);
      if (token !== importToken) return;
      if (wasAdded) {
        updateImportRow(row.id, { status: "added", track, message: "Added to playlist" });
        showToast(`Added ${track.title}`);
      } else {
        updateImportRow(row.id, { status: "duplicate", track, message: "Already in this playlist" });
        showToast("Already in this playlist");
      }
      if (manualRowId === row.id) closeManualSearch();
    } catch (e) {
      if (token !== importToken) return;
      updateImportRow(row.id, { status: "error", track: null, message: errorMessage(e, "Could not add this song.") });
      showToast(errorMessage(e, "Could not add this song."));
    }
  }

  function onImportKeydown(e: KeyboardEvent) {
    if (e.key !== "Escape" || manualRowId === null) return;
    e.preventDefault();
    closeManualSearch();
  }
</script>

<svelte:window onkeydown={onImportKeydown} />

<div class="import-page">
  <header class="im-head">
    <button type="button" class="back-btn" onclick={backToPlaylist} aria-label="Back to playlist">
      <Icon name="back" size={18} />
      <span>Back</span>
    </button>
    <div class="im-head-copy">
      <span class="im-eyebrow">Import songs</span>
      <h1 class="im-title">{meta?.name ?? "Playlist"}</h1>
      <p class="im-subtitle">
        {#if meta}
          {meta.track_count} {meta.track_count === 1 ? "song" : "songs"} in this playlist
        {:else}
          Match each line and add songs to this playlist
        {/if}
      </p>
    </div>
    {#if addRows.length > 0}
      <div class="im-ring" style="--p:{importProgress}%" aria-label={`${importProgress}% settled`}>
        <span>{importProgress}%</span>
      </div>
    {/if}
  </header>

  {#if addRows.length === 0}
    <section class="im-panel" aria-label="Songs to import">
      <div class="im-panel-head">
        <div>
          <h2>Add songs</h2>
          <p class="im-hint">
            Write one song per line. Artist and title both help the match. Press import and each line is looked up and added; anything it cannot match stays here for you to search yourself.
          </p>
        </div>
      </div>
      <textarea
        class="im-textarea"
        bind:value={addText}
        rows="10"
        spellcheck="false"
        placeholder={"Blinding Lights — The Weeknd\nDreams — Fleetwood Mac\n\nOne song per line"}
        aria-label="Songs, one per line"
      ></textarea>
      {#if addError}
        <p class="im-error" role="alert">{addError}</p>
      {/if}
      <footer class="im-form-foot">
        <button type="button" class="im-btn ghost" onclick={backToPlaylist}>Cancel</button>
        <button type="button" class="im-btn primary" onclick={() => void startImport()} disabled={importBusy}>
          {importBusy ? "Looking up…" : "Import"}
        </button>
      </footer>
    </section>

    <section class="im-panel im-local" aria-label="Add local music">
      <div class="im-panel-head">
        <div>
          <h2>Local music</h2>
          <p class="im-hint">
            Add FLAC, WAV, MP3 and other files from this computer, or pull paths from an .m3u playlist file.
          </p>
        </div>
      </div>
      <div class="im-local-actions">
        <button type="button" class="im-btn" onclick={() => void importLocalToPlaylist(false)} disabled={localBusy}>
          <Icon name="music" size={16} />
          <span>Choose files</span>
        </button>
        <button type="button" class="im-btn" onclick={() => void importLocalToPlaylist(true)} disabled={localBusy}>
          <Icon name="folder" size={16} />
          <span>Choose folder</span>
        </button>
        <button type="button" class="im-btn" onclick={() => void importM3uToPlaylist()} disabled={localBusy}>
          <Icon name="list" size={16} />
          <span>Import .m3u file</span>
        </button>
      </div>
    </section>
  {:else}
    <section class="im-summary" aria-label="Import summary">
      <div class="im-summary-bar"><span style="width:{importProgress}%"></span></div>
      <div class="im-summary-stats">
        <div class="im-metric done"><strong>{importAddedCount}</strong><span>Added</span></div>
        <div class="im-metric"><strong>{importDuplicateCount}</strong><span>In playlist</span></div>
        <div class="im-metric active"><strong>{importSearchingCount}</strong><span>Searching</span></div>
        <div class="im-metric pending"><strong>{importOpenCount}</strong><span>Open</span></div>
      </div>
    </section>

    <section class="im-list" aria-label="Import matches" aria-live="polite">
      {#each addRows as row, index (row.id)}
        <article class="im-row" class:added={row.status === "added" || row.status === "duplicate"} class:missing={row.status === "unmatched" || row.status === "error"}>
          <span class="im-row-no">{String(index + 1).padStart(2, "0")}</span>
          <div class="im-row-body">
            <div class="im-original">{row.line}</div>
            {#if row.track}
              <div class="im-match">
                <span class="im-art">
                  {#if row.track.thumbnail}
                    <img src={row.track.thumbnail} alt="" draggable="false" />
                  {:else}
                    <Icon name="music" size={16} />
                  {/if}
                </span>
                <span class="im-match-copy">
                  <strong>{row.track.title}</strong>
                  <small>{row.track.artist}</small>
                </span>
                {#if row.status === "added"}
                  <span class="im-badge ok">Added</span>
                {:else if row.status === "duplicate"}
                  <span class="im-badge dup">Already in playlist</span>
                {:else if row.status === "matched"}
                  <span class="im-badge pending">Adding…</span>
                {/if}
              </div>
            {:else if row.status === "searching"}
              <div class="im-row-status"><span class="im-spinner"></span>Looking for a match…</div>
            {:else if row.status === "error"}
              <div class="im-row-msg">{row.message || "Could not add this song."}</div>
            {:else if row.status === "unmatched"}
              <div class="im-row-status">{row.message || "No confident match — search for it below."}</div>
            {/if}
            {#if manualRowId === row.id}
              <div class="im-manual">
                <form
                  class="im-search-form"
                  onsubmit={(e) => { e.preventDefault(); void runManualSearch(); }}
                >
                  <input
                    class="im-search-input"
                    bind:value={manualQuery}
                    type="search"
                    placeholder="Search title or artist"
                    aria-label={`Search for ${row.line}`}
                    enterkeyhint="search"
                  />
                  <button class="im-btn small" type="submit" disabled={manualBusy}>
                    {manualBusy ? "…" : "Search"}
                  </button>
                </form>
                {#if manualError}
                  <p class="im-error" role="alert">{manualError}</p>
                {/if}
                {#if manualBusy && manualResults.length === 0}
                  <div class="im-row-status">Searching…</div>
                {:else if manualResults.length > 0}
                  <div class="im-results">
                    {#each manualResults as result (result.id)}
                      <button
                        type="button"
                        class="im-result"
                        disabled={importBusy}
                        onclick={() => void addManualMatch(row, result)}
                      >
                        <span class="im-art small">
                          {#if result.thumbnail}
                            <img src={result.thumbnail} alt="" draggable="false" />
                          {:else}
                            <Icon name="music" size={14} />
                          {/if}
                        </span>
                        <span class="im-result-copy">
                          <strong>{result.title}</strong>
                          <small>{result.artist}</small>
                        </span>
                        <span class="im-result-pick">Add</span>
                      </button>
                    {/each}
                  </div>
                {/if}
                <button type="button" class="im-link" onclick={closeManualSearch}>Close search</button>
              </div>
            {:else if row.status !== "added" && row.status !== "duplicate" && row.status !== "searching" && row.status !== "matched"}
              <button type="button" class="im-search-btn" onclick={() => openManualSearch(row)}>
                <Icon name="search" size={14} />
                <span>Search song</span>
              </button>
            {/if}
          </div>
        </article>
      {/each}
    </section>

    <footer class="im-sticky-foot">
      <span class="im-count">
        {importAddedCount} added{#if importDuplicateCount > 0} · {importDuplicateCount} already in playlist{/if} · {importOpenCount + importSearchingCount} still open
      </span>
      <div class="im-foot-actions">
        <button type="button" class="im-btn ghost" onclick={resetImportForm} disabled={importBusy}>Edit list</button>
        <button type="button" class="im-btn primary" onclick={backToPlaylist}>Done</button>
      </div>
    </footer>
  {/if}

  {#if toast}
    <div class="im-toast" role="status">{toast}</div>
  {/if}
</div>

<style>
  .import-page {
    --im-surface: var(--chrome-fill-soft);
    --im-border: var(--chrome-fill-strong);
    width: 100%;
    max-width: 1180px;
    margin: 0 auto;
    padding: calc(14px + env(safe-area-inset-top, 0px)) clamp(12px, 2.4vw, 28px) 200px;
    color: var(--text, #f2f2ee);
    box-sizing: border-box;
  }

  .im-head {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 10px 0 16px;
  }

  .back-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 38px;
    padding: 0 12px;
    border-radius: 12px;
    border: 1px solid var(--im-border);
    background: var(--im-surface);
    color: inherit;
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    flex-shrink: 0;
  }

  .back-btn:hover { background: var(--chrome-fill-strong); }

  .im-head-copy { flex: 1; min-width: 0; }

  .im-eyebrow {
    display: block;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--ink-muted);
  }

  .im-title {
    margin: 2px 0 0;
    font-size: clamp(22px, 3.4vw, 36px);
    line-height: 1.08;
    letter-spacing: -0.03em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .im-subtitle {
    margin: 5px 0 0;
    font-size: 12px;
    color: var(--ink-soft);
    font-variant-numeric: tabular-nums;
  }

  .im-ring {
    --p: 0%;
    width: 64px;
    height: 64px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: conic-gradient(var(--accent, #f2f2ee) var(--p), rgba(255, 255, 255, 0.09) 0);
    position: relative;
  }

  .im-ring::before {
    content: "";
    position: absolute;
    inset: 5px;
    border-radius: 50%;
    background: var(--bg);
  }

  .im-ring span {
    position: relative;
    font-size: 13px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .im-panel {
    padding: 18px;
    border-radius: 18px;
    border: 1px solid var(--im-border);
    background: linear-gradient(180deg, var(--chrome-fill), var(--chrome-fill-soft));
  }

  .im-panel + .im-panel {
    margin-top: 14px;
  }

  .im-local-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .im-panel-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 14px;
    margin-bottom: 12px;
  }

  .im-panel-head h2 {
    margin: 0;
    font-size: 18px;
    line-height: 1.2;
    letter-spacing: -0.015em;
  }

  .im-hint {
    margin: 5px 0 0;
    max-width: 720px;
    font-size: 12.5px;
    line-height: 1.48;
    color: var(--ink-soft);
  }

  .im-textarea {
    display: block;
    width: 100%;
    min-height: 250px;
    resize: vertical;
    padding: 12px 13px;
    border: 1px solid var(--im-border);
    border-radius: 14px;
    outline: none;
    background: var(--bg);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 14px;
    line-height: 1.65;
    box-sizing: border-box;
  }

  .im-textarea::placeholder {
    color: var(--ink-muted);
  }

  .im-textarea:focus {
    border-color: var(--accent, #f2f2ee);
    box-shadow: 0 0 0 3px var(--chrome-fill-strong);
  }

  .im-error {
    margin: 9px 0 0;
    font-size: 12px;
    font-weight: 700;
    color: var(--danger-text);
  }

  .im-form-foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 14px;
  }

  .im-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 38px;
    padding: 0 16px;
    border-radius: 12px;
    border: 1px solid var(--im-border);
    background: var(--chrome-fill);
    color: inherit;
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
  }

  .im-btn:hover:not(:disabled) { background: var(--chrome-fill-stronger); }
  .im-btn.primary { background: var(--accent, #f2f2ee); color: var(--on-accent, #0a0a0a); border-color: transparent; }
  .im-btn.ghost { background: transparent; }
  .im-btn.small { min-height: 32px; padding: 0 12px; font-size: 11px; border-radius: 10px; }
  .im-btn:disabled { opacity: 0.38; cursor: default; }
  .im-btn:not(:disabled):active { transform: scale(0.97); }

  .im-summary {
    padding: 14px 16px;
    border-radius: 18px;
    border: 1px solid var(--im-border);
    background: linear-gradient(180deg, var(--chrome-fill), var(--chrome-fill-soft));
  }

  .im-summary-bar {
    height: 7px;
    border-radius: 999px;
    background: var(--chrome-fill-strong);
    overflow: hidden;
  }

  .im-summary-bar span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--accent, #f2f2ee), rgba(255, 255, 255, 0.72));
    transition: width 240ms ease;
  }

  .im-summary-stats {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    margin-top: 12px;
  }

  .im-metric {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 8px 10px;
    border-radius: 12px;
    background: var(--chrome-fill-soft);
  }

  .im-metric strong { font-size: 18px; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .im-metric span { font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-muted); }
  .im-metric.done strong { color: var(--ok-text); }
  .im-metric.active strong { color: var(--info-text); }
  .im-metric.pending strong { color: var(--warn-text); }

  .im-list {
    display: flex;
    flex-direction: column;
    gap: 5px;
    margin-top: 14px;
    border-radius: 18px;
    border: 1px solid var(--im-border);
    background: var(--im-surface);
    padding: 6px;
  }

  .im-row {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 11px 10px;
    border-radius: 13px;
    border: 1px solid transparent;
    transition: background-color 120ms ease, border-color 120ms ease;
  }

  .im-row:hover { background: var(--chrome-fill); }
  .im-row.added { background: rgba(134, 239, 172, 0.05); border-color: rgba(134, 239, 172, 0.13); }
  .im-row.missing { background: rgba(251, 191, 36, 0.035); border-color: rgba(251, 191, 36, 0.11); }

  .im-row-no {
    width: 28px;
    flex-shrink: 0;
    padding-top: 2px;
    font-size: 11px;
    font-weight: 800;
    color: var(--ink-muted);
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .im-row-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .im-original {
    font-size: 14px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--text, #f2f2ee);
    overflow-wrap: anywhere;
  }

  .im-row.added .im-original { color: var(--ink-soft); }

  .im-row-status,
  .im-row-msg {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    line-height: 1.35;
    color: var(--ink-soft);
  }

  .im-row-msg { color: var(--danger-text); }

  .im-spinner {
    width: 13px;
    height: 13px;
    border-radius: 50%;
    border: 2px solid var(--chrome-fill-stronger);
    border-top-color: var(--accent, #f2f2ee);
    animation: imSpin 800ms linear infinite;
    flex-shrink: 0;
  }

  .im-match {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border: 1px solid var(--im-border);
    border-radius: 12px;
    background: var(--chrome-fill);
  }

  .im-art {
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    border-radius: 10px;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: var(--chrome-fill-strong);
    color: var(--ink-muted);
  }

  .im-art.small { width: 32px; height: 32px; border-radius: 8px; }

  .im-art img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .im-match-copy,
  .im-result-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .im-match-copy strong,
  .im-result-copy strong {
    font-size: 13px;
    font-weight: 700;
    color: var(--text, #f2f2ee);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .im-match-copy small,
  .im-result-copy small {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-soft);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .im-badge {
    flex-shrink: 0;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .im-badge.ok { background: rgba(134, 239, 172, 0.13); color: var(--ok-text); }
  .im-badge.pending { background: rgba(251, 191, 36, 0.14); color: var(--warn-text); }
  .im-badge.dup { background: var(--chrome-fill-strong); color: var(--ink-bright); }

  .im-search-btn {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding: 0 13px;
    border: 1px solid var(--im-border);
    border-radius: 10px;
    background: var(--chrome-fill);
    color: var(--ink-bright);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }

  .im-search-btn:hover { background: var(--chrome-fill-stronger); color: var(--text, #f2f2ee); }
  .im-search-btn:active { transform: scale(0.97); }

  .im-manual {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 11px;
    border: 1px solid var(--im-border);
    border-radius: 13px;
    background: var(--chrome-fill-soft);
  }

  .im-search-form {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .im-search-input {
    flex: 1;
    min-width: 0;
    min-height: 36px;
    padding: 0 11px;
    border: 1px solid var(--im-border);
    border-radius: 10px;
    outline: none;
    background: var(--bg);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 14px;
    box-sizing: border-box;
  }

  .im-search-input:focus {
    border-color: var(--accent, #f2f2ee);
    box-shadow: 0 0 0 3px var(--chrome-fill-strong);
  }

  .im-results {
    display: flex;
    flex-direction: column;
    gap: 5px;
    max-height: 280px;
    overflow-y: auto;
    scrollbar-width: thin;
  }

  .im-result {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 7px 9px;
    border: 1px solid transparent;
    border-radius: 10px;
    background: var(--chrome-fill);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .im-result:hover,
  .im-result:focus-visible {
    background: var(--chrome-fill-stronger);
    border-color: var(--im-border);
    outline: none;
  }

  .im-result:disabled { opacity: 0.5; cursor: default; }

  .im-result-pick {
    flex-shrink: 0;
    padding: 2px 8px;
    border-radius: 999px;
    background: rgba(125, 211, 252, 0.13);
    color: var(--info-text);
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .im-link {
    align-self: flex-start;
    padding: 0;
    border: none;
    background: none;
    color: var(--ink-soft);
    font: inherit;
    font-size: 11.5px;
    font-weight: 700;
    text-decoration: underline;
    cursor: pointer;
  }

  .im-link:hover { color: var(--text, #f2f2ee); }

  .im-sticky-foot {
    position: sticky;
    bottom: calc(12px + env(safe-area-inset-bottom, 0px));
    z-index: 5;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin-top: 14px;
    padding: 10px 12px;
    border-radius: 16px;
    border: 1px solid var(--im-border);
    background: var(--chrome-fill);
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
    box-shadow: 0 14px 40px rgba(0, 0, 0, 0.35);
  }

  .im-count {
    font-size: 12px;
    font-weight: 700;
    color: var(--ink-soft);
    font-variant-numeric: tabular-nums;
  }

  .im-foot-actions {
    display: flex;
    gap: 8px;
  }

  .im-toast {
    position: fixed;
    left: 50%;
    bottom: calc(34px + env(safe-area-inset-bottom, 0px));
    transform: translateX(-50%);
    z-index: 1000;
    padding: 10px 16px;
    border-radius: 999px;
    background: var(--toast-bg);
    border: 1px solid var(--chrome-fill-stronger);
    box-shadow: 0 14px 40px rgba(0, 0, 0, 0.5);
    font-size: 12px;
    font-weight: 700;
  }

  @keyframes imSpin { to { transform: rotate(360deg); } }

  @media (max-width: 760px) {
    .import-page { padding-left: 10px; padding-right: 10px; }
    .im-head { gap: 10px; padding-top: 6px; }
    .back-btn span { display: none; }
    .back-btn { width: 38px; padding: 0; justify-content: center; }
    .im-ring { width: 52px; height: 52px; }
    .im-ring span { font-size: 11px; }
    .im-panel { padding: 14px; border-radius: 16px; }
    .im-textarea { min-height: 210px; font-size: 15px; }
    .im-summary { padding: 12px; }
    .im-summary-stats { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
    .im-metric { padding: 6px 5px; align-items: center; }
    .im-metric strong { font-size: 15px; }
    .im-metric span { font-size: 8px; letter-spacing: 0.02em; }
    .im-row { gap: 8px; padding: 9px 7px; }
    .im-row-no { width: 20px; }
    .im-original { font-size: 13px; }
    .im-match { padding: 7px 8px; gap: 8px; }
    .im-art { width: 36px; height: 36px; border-radius: 9px; }
    .im-badge { display: none; }
    .im-search-btn { width: 100%; justify-content: center; }
    .im-sticky-foot { padding: 9px 10px; }
    .im-foot-actions { flex: 1; justify-content: flex-end; }
  }

  @media (orientation: landscape) and (max-height: 600px) {
    .import-page { max-width: none; padding: 8px 12px 150px; }
    .im-head { padding: 2px 0 10px; }
    .im-title { font-size: 20px; }
    .im-ring { width: 46px; height: 46px; }
    .im-summary { padding: 10px 12px; }
    .im-summary-stats { margin-top: 8px; }
    .im-metric { flex-direction: row; align-items: baseline; gap: 6px; padding: 5px 8px; }
    .im-metric strong { font-size: 14px; }
    .im-textarea { min-height: 160px; }
    .im-sticky-foot { margin-top: 9px; }
  }
</style>
