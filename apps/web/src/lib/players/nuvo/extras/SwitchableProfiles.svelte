<script lang="ts">
  // Port of Nuvo's profile picker (src/ui/shell/profiles/ProfilePicker.tsx,
  // Mosaic.tsx, ProfilePicker.module.css) and profilesStore.ts.
  // Persistence uses localStorage instead of window.nuvoShell.setMainSetting.
  import {
    MAIN_PROFILE,
    MAX_PROFILES,
    MAX_PROFILE_NAME,
    CHOSEN_HOLD_MS,
    CONFIRM_MS,
    CARD,
    activeProfile,
    createProfile,
    loadProfiles,
    profileName,
    removeProfile,
    renameProfile,
    saveProfiles,
    selectProfile,
    setAskAtStart,
    trackCover,
    updateProfileSettings,
  } from "./helpers.ts";
  import type { NuvoProfileEntry, NuvoProfileSettings, NuvoProfilesSettings, NuvoTrack } from "../types.ts";

  let {
    open = false,
    activeId,
    currentSettings,
    queue = [],
    onClose,
    onSelect,
    onProfilesChange,
  }: {
    open?: boolean;
    activeId?: string;
    currentSettings?: NuvoProfileSettings;
    queue?: NuvoTrack[];
    onClose?: () => void;
    onSelect?: (profile: NuvoProfileEntry) => void;
    onProfilesChange?: (settings: NuvoProfilesSettings) => void;
  } = $props();

  let profiles = $state<NuvoProfilesSettings>(loadProfiles());
  let managing = $state(false);
  let chosen = $state<string | null>(null);
  let renaming = $state<string | null>(null);
  let renamingDraft = $state("");
  let creating = $state(false);
  let creatingDraft = $state("");
  let confirming = $state<string | null>(null);
  let confirmTimer = 0;
  let chooseTimer = 0;

  function focusOnMount(node: HTMLInputElement) {
    node.focus();
  }

  const active = $derived(activeProfile(profiles));
  const tiles = $derived(queue.map((track) => trackCover(track)).filter(Boolean).slice(0, 8));

  $effect(() => {
    if (!open) {
      managing = false;
      chosen = null;
      renaming = null;
      creating = false;
      confirming = null;
      return;
    }
    profiles = loadProfiles();
    if (activeId && profiles.list.some((entry) => entry.id === activeId) && profiles.active !== activeId) {
      profiles = { ...profiles, active: activeId };
    }
  });

  $effect(() => () => {
    window.clearTimeout(confirmTimer);
    window.clearTimeout(chooseTimer);
  });

  function commit(next: NuvoProfilesSettings) {
    profiles = next;
    saveProfiles(next);
    onProfilesChange?.(next);
  }

  function choose(entry: NuvoProfileEntry) {
    if (managing) {
      startRename(entry);
      return;
    }
    if (chosen) return;
    chosen = entry.id;
    window.clearTimeout(chooseTimer);
    chooseTimer = window.setTimeout(() => {
      const next = selectProfile(profiles, entry.id, tiles, currentSettings);
      commit(next);
      const selected = next.list.find((candidate) => candidate.id === entry.id) ?? entry;
      onSelect?.(selected);
      chosen = null;
      onClose?.();
    }, CHOSEN_HOLD_MS);
  }

  function startRename(entry: NuvoProfileEntry) {
    renaming = entry.id;
    renamingDraft = entry.name;
    creating = false;
  }

  function commitRename() {
    if (renaming === null) return;
    commit(renameProfile(profiles, renaming, renamingDraft));
    renaming = null;
  }

  function startCreate() {
    creating = true;
    creatingDraft = "";
    renaming = null;
  }

  function commitCreate() {
    if (!creating) return;
    const result = createProfile(profiles, creatingDraft, currentSettings);
    if (result.id) commit(result.settings);
    creating = false;
    creatingDraft = "";
  }

  function askRemove(entry: NuvoProfileEntry) {
    if (entry.id === MAIN_PROFILE) return;
    if (confirming === entry.id) {
      commit(removeProfile(profiles, entry.id));
      confirming = null;
      window.clearTimeout(confirmTimer);
      return;
    }
    confirming = entry.id;
    window.clearTimeout(confirmTimer);
    confirmTimer = window.setTimeout(() => (confirming = null), CONFIRM_MS);
  }

  function keydown(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === "Escape") {
      if (renaming !== null || creating) {
        renaming = null;
        creating = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onClose?.();
      return;
    }
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    if (/^[1-8]$/.test(event.key)) {
      const entry = profiles.list[Number(event.key) - 1];
      if (entry && !managing) {
        event.preventDefault();
        choose(entry);
      }
    }
  }
</script>

<svelte:window onkeydown={keydown} />

{#if open}
  <div
    class="npr-layer"
    role="dialog"
    aria-modal="true"
    aria-labelledby="nuvo-profiles-title"
    tabindex="-1"
    onclick={(event) => event.target === event.currentTarget && onClose?.()}
    onkeydown={(event) => {
      if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        onClose?.();
      }
    }}
  >
    <header class="npr-head">
      <h2 id="nuvo-profiles-title">Who is listening?</h2>
      <p>Pick a profile to listen as</p>
    </header>

    <div class="npr-row">
      {#each profiles.list as entry, index (entry.id)}
        <div class="npr-card" style="--npr-delay:{index * 55}ms">
          <div class="npr-cover" data-dimmed={chosen !== null && chosen !== entry.id ? "" : undefined}>
            <button
              type="button"
              class="npr-pick"
              data-profile-card=""
              data-active={entry.id === profiles.active ? "" : undefined}
              aria-label={profileName(entry)}
              aria-current={entry.id === profiles.active ? "true" : undefined}
              onclick={() => choose(entry)}
            >
              <span class="npr-mosaic" style="--npr-card:{CARD}px;--npr-radius:26px">
                {#each [0, 1, 2, 3] as slot}
                  {#if entry.tiles.length > 0}
                    <img src={entry.tiles[slot % entry.tiles.length]} alt="" draggable="false" />
                  {:else if entry.id === profiles.active && tiles.length > 0}
                    <img src={tiles[slot % tiles.length]} alt="" draggable="false" />
                  {:else}
                    <span class="npr-empty"></span>
                  {/if}
                {/each}
              </span>
              {#if managing}
                <span class="npr-badge" aria-hidden="true">✎</span>
              {/if}
            </button>
            {#if managing && entry.id !== MAIN_PROFILE}
              <button
                type="button"
                class="npr-remove"
                data-confirming={confirming === entry.id ? "" : undefined}
                aria-label={confirming === entry.id ? "Tap again to remove" : `Remove ${profileName(entry)}`}
                onclick={() => askRemove(entry)}
              >
                {confirming === entry.id ? "✓" : "✕"}
              </button>
            {/if}
          </div>
          {#if renaming === entry.id}
            <input
              class="npr-nameField"
              aria-label="Profile name"
              bind:value={renamingDraft}
              maxlength={MAX_PROFILE_NAME}
              placeholder="Name"
              use:focusOnMount
              onblur={commitRename}
              onkeydown={(event) => {
                if (event.key === "Enter") commitRename();
                if (event.key === "Escape") {
                  event.stopPropagation();
                  renaming = null;
                }
              }}
            />
          {:else}
            <span class="npr-name">{profileName(entry)}</span>
          {/if}
          <span class="npr-note">{entry.id === profiles.active ? "Listening now" : " "}</span>
        </div>
      {/each}

      {#if profiles.list.length < MAX_PROFILES}
        <div class="npr-card" style="--npr-delay:{profiles.list.length * 55}ms">
          <div class="npr-cover">
            <button type="button" class="npr-pick" data-profile-card="" aria-label="New profile" onclick={startCreate}>
              <span class="npr-mosaic" style="--npr-card:{CARD}px;--npr-radius:26px">
                <span class="npr-blank">+</span>
              </span>
            </button>
          </div>
          {#if creating}
            <input
              class="npr-nameField"
              aria-label="Profile name"
              bind:value={creatingDraft}
              maxlength={MAX_PROFILE_NAME}
              placeholder="Name"
              use:focusOnMount
              onblur={commitCreate}
              onkeydown={(event) => {
                if (event.key === "Enter") commitCreate();
                if (event.key === "Escape") {
                  event.stopPropagation();
                  creating = false;
                }
              }}
            />
          {:else}
            <span class="npr-name">New profile</span>
          {/if}
          <span class="npr-note">Start from a few favourites</span>
        </div>
      {/if}
    </div>

    <footer class="npr-foot">
      <button type="button" class="npr-chip" data-active={managing ? "" : undefined} onclick={() => (managing = !managing)}>
        {managing ? "Done" : "Manage profiles"}
      </button>
      {#if managing}
        <button
          type="button"
          class="npr-chip"
          data-active={profiles.askAtStart ? "" : undefined}
          onclick={() => commit(setAskAtStart(profiles, !profiles.askAtStart))}
        >
          Ask at start
        </button>
      {/if}
      <span class="npr-count">{profiles.list.length} of {MAX_PROFILES}</span>
    </footer>
  </div>
{/if}

<style>
  .npr-layer {
    --npr-ink: var(--n-ink, #f4f7ff);
    --npr-ink-2: var(--n-ink-2, rgba(244, 247, 255, 0.72));
    --npr-deep: var(--n-deep, #0b0e1a);
    --npr-tint: var(--n-tint, rgba(244, 247, 255, 0.06));
    --npr-hair: var(--n-hair, rgba(244, 247, 255, 0.1));
    --npr-font: var(--n-font, -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable", system-ui, sans-serif);
    position: absolute;
    inset: 0;
    z-index: 6;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 46px;
    padding: 36px;
    box-sizing: border-box;
    overflow: auto;
    color: var(--npr-ink);
    background: color-mix(in srgb, var(--npr-deep) 66%, transparent);
    backdrop-filter: blur(46px) saturate(1.5);
    font-family: var(--npr-font);
    user-select: none;
    animation: npr-fade 420ms cubic-bezier(0.22, 0.61, 0.36, 1) both;
  }

  @keyframes npr-fade {
    from { opacity: 0; }
  }

  .npr-head {
    text-align: center;
    animation: npr-rise 420ms cubic-bezier(0.22, 0.61, 0.36, 1) both;
  }

  .npr-head h2 {
    margin: 0;
    font-size: clamp(28px, 4vw, 40px);
    font-weight: 700;
    letter-spacing: -0.02em;
  }

  .npr-head p {
    margin: 8px 0 0;
    font-size: 15px;
    color: var(--npr-ink-2);
  }

  @keyframes npr-rise {
    from { opacity: 0; transform: translateY(8px); }
  }

  .npr-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 30px;
    max-width: 1100px;
  }

  .npr-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    width: 200px;
    animation: npr-rise 420ms cubic-bezier(0.22, 0.61, 0.36, 1) both;
    animation-delay: var(--npr-delay, 0ms);
  }

  .npr-cover {
    position: relative;
    margin-bottom: 8px;
  }

  .npr-cover[data-dimmed] {
    opacity: 0.35;
    transition: opacity 260ms cubic-bezier(0.22, 0.61, 0.36, 1);
  }

  .npr-pick {
    position: relative;
    display: block;
    padding: 4px;
    border: 0;
    border-radius: 30px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    transition: background-color 140ms ease, transform 140ms ease;
  }

  .npr-pick:hover,
  .npr-pick:focus-visible {
    outline: none;
    background: var(--npr-tint);
  }

  .npr-pick:active {
    transform: scale(0.97);
  }

  .npr-pick[data-active] {
    background: color-mix(in srgb, var(--npr-ink) 14%, transparent);
  }

  .npr-mosaic {
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: 1fr 1fr;
    gap: 3px;
    width: var(--npr-card, 192px);
    height: var(--npr-card, 192px);
    overflow: hidden;
    border-radius: var(--npr-radius, 26px);
    background: color-mix(in srgb, var(--npr-ink) 8%, transparent);
  }

  .npr-mosaic img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .npr-empty {
    display: block;
    width: 100%;
    height: 100%;
    background: color-mix(in srgb, var(--npr-ink) 6%, transparent);
  }

  .npr-blank {
    grid-column: 1 / -1;
    grid-row: 1 / -1;
    display: grid;
    place-items: center;
    font-size: 44px;
    font-weight: 300;
    color: var(--npr-ink-2);
  }

  .npr-badge {
    position: absolute;
    inset: 4px;
    display: grid;
    place-items: center;
    border-radius: 26px;
    background: rgba(0, 0, 0, 0.45);
    color: #fff;
    font-size: 26px;
  }

  .npr-remove {
    position: absolute;
    top: -6px;
    right: -6px;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--npr-deep);
    color: var(--npr-ink);
    font-size: 13px;
    cursor: pointer;
    box-shadow: inset 0 0 0 1px var(--npr-hair);
  }

  .npr-remove[data-confirming] {
    background: var(--npr-ink);
    color: var(--npr-deep);
  }

  .npr-name {
    max-width: 100%;
    overflow: hidden;
    font-size: 17px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .npr-nameField {
    box-sizing: border-box;
    width: 168px;
    padding: 3px 8px;
    border: 0;
    border-radius: 10px;
    background: color-mix(in srgb, var(--npr-ink) 10%, transparent);
    color: inherit;
    font: inherit;
    font-size: 17px;
    font-weight: 600;
    text-align: center;
    outline: none;
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--npr-ink) 40%, transparent);
  }

  .npr-note {
    font-size: 13px;
    color: var(--npr-ink-2);
  }

  .npr-foot {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
    animation: npr-rise 420ms cubic-bezier(0.22, 0.61, 0.36, 1) 220ms both;
  }

  .npr-chip {
    height: 32px;
    padding: 0 16px;
    border: 0;
    border-radius: 999px;
    background: var(--npr-tint);
    color: var(--npr-ink-2);
    font: inherit;
    font-size: 13px;
    font-weight: 550;
    cursor: pointer;
  }

  .npr-chip[data-active] {
    background: color-mix(in srgb, var(--npr-ink) 16%, transparent);
    color: var(--npr-ink);
  }

  .npr-count {
    font-size: 12px;
    color: var(--npr-ink-2);
  }

  @media (max-width: 760px) {
    .npr-layer {
      justify-content: flex-start;
      gap: 24px;
      padding: 20px 14px 32px;
    }

    .npr-row {
      gap: 14px;
    }

    .npr-card {
      width: 136px;
    }

    .npr-mosaic {
      --npr-card: 132px;
      --npr-radius: 18px;
    }

    .npr-name {
      font-size: 14px;
    }

    .npr-badge {
      border-radius: 18px;
      font-size: 20px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .npr-layer,
    .npr-head,
    .npr-card,
    .npr-foot {
      animation: none;
    }
    .npr-cover[data-dimmed],
    .npr-pick {
      transition: none;
    }
  }
</style>
