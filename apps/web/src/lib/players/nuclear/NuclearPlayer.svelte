<script lang="ts">
  import './styles.css';
  import NuclearIcon from './NuclearIcon.svelte';
  import NuclearLyricsView from './NuclearLyricsView.svelte';
  import NuclearPlayerBar from './NuclearPlayerBar.svelte';
  import NuclearQueueView from './NuclearQueueView.svelte';
  import { advancedThemeVars, NUCLEAR_DEFAULT_THEME_ID, varsToStyle } from './themes';
  import {
    mergeNuclearOptions,
    nuclearTrackArtist,
    nuclearTrackArtwork,
    nuclearTrackTitle,
    type NuclearOptions,
    type NuclearSurfaceProps,
  } from './types';

  let {
    track = null,
    isPlaying = false,
    positionMs = 0,
    durationMs = 0,
    queue = [],
    queueIndex = -1,
    lyrics = null,
    lyricsSources = [],
    selectedLyricsSourceId = '',
    isLoading = false,
    isBuffering = false,
    hasLyricsProviders = true,
    panel,
    theme,
    dark,
    advancedTheme,
    options,
    isFavorite = false,
    class: className = '',
    onplay,
    onpause,
    onnext,
    onprev,
    onseek,
    ontoggleplay,
    onvolumechange,
    onshufflechange,
    onrepeatchange,
    ondiscoverychange,
    onselecttrack,
    onremovefromqueue,
    onclearqueue,
    onselectlyricssource,
    onpanelchange,
    onfavorite,
    onbrowseplugins,
    onthemechange,
  }: NuclearSurfaceProps = $props();

  let internalOptions = $state<NuclearOptions>(mergeNuclearOptions(options));
  let localPanel = $state<NonNullable<NuclearSurfaceProps['panel']> | null>(null);
  let localFavorite = $state<boolean | null>(null);
  let leftCollapsed = $state(false);
  let rightCollapsed = $state(false);

  $effect(() => {
    internalOptions = mergeNuclearOptions(options);
  });
  $effect(() => {
    localPanel = panel ?? null;
  });
  $effect(() => {
    localFavorite = null;
  });

  const mergedOptions = $derived(internalOptions);
  const activeTheme = $derived(theme ?? mergedOptions.theme ?? NUCLEAR_DEFAULT_THEME_ID);
  const isDark = $derived(dark ?? mergedOptions.dark ?? false);
  const activePanel = $derived(localPanel ?? mergedOptions.panel ?? 'player');
  const activeAdvancedTheme = $derived(
    advancedTheme === undefined ? mergedOptions.advancedTheme : advancedTheme,
  );
  const favoriteState = $derived(localFavorite ?? isFavorite);

  const inlineStyle = $derived.by(() => {
    const vars = {
      ...advancedThemeVars(activeAdvancedTheme, isDark),
      ...(mergedOptions.customVars ?? {}),
    };
    return varsToStyle(vars);
  });

  const artwork = $derived(nuclearTrackArtwork(track));
  const title = $derived(nuclearTrackTitle(track, 'No track playing'));
  const artist = $derived(nuclearTrackArtist(track));

  function applyOptions(next: NuclearOptions) {
    const previous = internalOptions;
    internalOptions = next;
    if (next.theme !== previous.theme || next.dark !== previous.dark) {
      onthemechange?.(next.theme, next.dark);
    }
  }

  function changePanel(next: NonNullable<NuclearSurfaceProps['panel']>) {
    localPanel = next;
    internalOptions = { ...internalOptions, panel: next };
    onpanelchange?.(next);
  }

  function toggleFavorite() {
    const next = !favoriteState;
    localFavorite = next;
    onfavorite?.(track);
  }
</script>

<div
  class="nuclear-surface {className}"
  data-testid="nuclear-player-surface"
  data-theme-id={activeTheme}
  data-theme={isDark ? 'dark' : 'light'}
  data-panel={activePanel}
  style={inlineStyle}
>
  <div class="nuc-mobile-top" data-testid="nuclear-mobile-nav">
    <div class="nuc-mobile-tabs" role="tablist" aria-label="Player views">
      <button
        type="button"
        class="nuc-nav-item nuc-mobile-tab"
        role="tab"
        aria-selected={activePanel === 'player'}
        data-active={activePanel === 'player'}
        onclick={() => changePanel('player')}
      >
        <span class="nuc-nav-icon"><NuclearIcon name="music2" size={16} /></span>
        <span class="nuc-nav-label">Now playing</span>
      </button>
      <button
        type="button"
        class="nuc-nav-item nuc-mobile-tab"
        role="tab"
        aria-selected={activePanel === 'lyrics'}
        data-active={activePanel === 'lyrics'}
        onclick={() => changePanel('lyrics')}
      >
        <span class="nuc-nav-icon"><NuclearIcon name="mic-vocal" size={16} /></span>
        <span class="nuc-nav-label">Lyrics</span>
      </button>
    </div>
    <button
      type="button"
      class="nuc-iconbtn nuc-mobile-queue-btn"
      data-variant={activePanel === 'queue' ? 'default' : 'text'}
      aria-label={queue.length > 0 ? `Queue (${queue.length})` : 'Queue'}
      aria-pressed={activePanel === 'queue'}
      title="Queue"
      onclick={() => changePanel(activePanel === 'queue' ? 'player' : 'queue')}
    >
      <NuclearIcon name="list-music" size={18} />
      {#if queue.length > 0}
        <span class="nuc-mobile-queue-count">{queue.length}</span>
      {/if}
    </button>
  </div>

  <div class="nuc-workspace">
    <aside
      class="nuc-sidebar nuc-sidebar-left nuc-surface-sidebar-left"
      data-collapsed={leftCollapsed}
      data-testid="sidebar-left"
    >
      <div class="nuc-sidebar-top">
        <button
          type="button"
          class="nuc-iconbtn nuc-sidebar-toggle"
          data-variant="default"
          aria-label={leftCollapsed ? 'Expand navigation' : 'Collapse navigation'}
          title={leftCollapsed ? 'Expand navigation' : 'Collapse navigation'}
          onclick={() => (leftCollapsed = !leftCollapsed)}
        >
          <NuclearIcon name="panel-left" size={18} />
        </button>
      </div>
      <nav class="nuc-nav" aria-label="Navigation">
        <button
          type="button"
          class="nuc-nav-item"
          data-active={activePanel === 'player'}
          aria-current={activePanel === 'player' ? 'page' : undefined}
          title={leftCollapsed ? 'Now playing' : undefined}
          onclick={() => changePanel('player')}
        >
          <span class="nuc-nav-icon"><NuclearIcon name="music2" size={16} /></span>
          <span class="nuc-nav-label">Now playing</span>
        </button>
        <button
          type="button"
          class="nuc-nav-item"
          data-active={activePanel === 'lyrics'}
          aria-current={activePanel === 'lyrics' ? 'page' : undefined}
          title={leftCollapsed ? 'Lyrics' : undefined}
          onclick={() => changePanel('lyrics')}
        >
          <span class="nuc-nav-icon"><NuclearIcon name="mic-vocal" size={16} /></span>
          <span class="nuc-nav-label">Lyrics</span>
        </button>
      </nav>
    </aside>

    <main class="nuc-main">
      {#if activePanel === 'lyrics'}
        <NuclearLyricsView
          {track}
          {positionMs}
          {lyrics}
          {lyricsSources}
          {selectedLyricsSourceId}
          {hasLyricsProviders}
          {isLoading}
          lyricsOptions={mergedOptions.lyrics}
          {onseek}
          {onselectlyricssource}
          {onbrowseplugins}
          onoffsetchange={(offsetMs) => applyOptions({ ...mergedOptions, lyrics: { ...mergedOptions.lyrics, offsetMs } })}
          ontextsizechange={(textSize) => applyOptions({ ...mergedOptions, lyrics: { ...mergedOptions.lyrics, textSize } })}
          onautoscrollchange={(autoScroll) => applyOptions({ ...mergedOptions, lyrics: { ...mergedOptions.lyrics, autoScroll } })}
        />
      {:else if activePanel === 'queue'}
        <NuclearQueueView
          {queue}
          {queueIndex}
          {onselecttrack}
          {onremovefromqueue}
          {onclearqueue}
        />
      {:else}
        <div class="nuc-stage" data-testid="nuclear-stage">
          <div class="nuc-stage-cover">
            {#if artwork}
              <img src={artwork} alt={title} />
            {:else}
              <NuclearIcon name="music2" size={64} />
            {/if}
          </div>
          <div class="nuc-stage-info">
            <span class="nuc-stage-kicker">Now playing</span>
            <h1 class="nuc-stage-title">{title}</h1>
            {#if artist}
              <p class="nuc-stage-artist">{artist}</p>
            {/if}
            {#if track?.album}
              <p class="nuc-stage-album">{track.album}</p>
            {/if}
            {#if track?.explicit}
              <div class="nuc-stage-meta">
                <span class="nuc-badge">Explicit</span>
              </div>
            {/if}
          </div>
        </div>
      {/if}
    </main>

    <aside
      class="nuc-sidebar nuc-sidebar-right nuc-surface-sidebar-right"
      data-collapsed={rightCollapsed}
      data-testid="sidebar-right"
    >
      <div class="nuc-sidebar-top">
        <button
          type="button"
          class="nuc-iconbtn nuc-sidebar-toggle"
          data-variant="default"
          aria-label={rightCollapsed ? 'Expand queue' : 'Collapse queue'}
          title={rightCollapsed ? 'Expand queue' : 'Collapse queue'}
          onclick={() => (rightCollapsed = !rightCollapsed)}
        >
          <NuclearIcon name="panel-right" size={18} />
        </button>
        {#if !rightCollapsed && queue.length > 0}
          <button
            type="button"
            class="nuc-iconbtn nuc-sidebar-action"
            data-variant="default"
            data-testid="clear-queue-button"
            aria-label="Clear queue"
            title="Clear queue"
            onclick={() => onclearqueue?.()}
          >
            <NuclearIcon name="trash" size={16} />
          </button>
        {/if}
      </div>
      <div class="nuc-sidebar-body">
        <NuclearQueueView
          {queue}
          {queueIndex}
          {onselecttrack}
          {onremovefromqueue}
          {onclearqueue}
        />
      </div>
    </aside>
  </div>

  <div class="nuc-dock">
    <NuclearPlayerBar
      {track}
      {isPlaying}
      {positionMs}
      {durationMs}
      options={mergedOptions}
      {isBuffering}
      isFavorite={favoriteState}
      {onplay}
      {onpause}
      {ontoggleplay}
      {onnext}
      {onprev}
      {onseek}
      {onvolumechange}
      {onshufflechange}
      {onrepeatchange}
      {ondiscoverychange}
      onfavorite={() => toggleFavorite()}
    />
  </div>

</div>
