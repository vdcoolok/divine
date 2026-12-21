<script lang="ts">
  import './styles.css';
  import NuclearIcon from './NuclearIcon.svelte';
  import NuclearLyricsView from './NuclearLyricsView.svelte';
  import NuclearPlayerBar from './NuclearPlayerBar.svelte';
  import NuclearQueueView from './NuclearQueueView.svelte';
  import NuclearSettings from './NuclearSettings.svelte';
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
  let settingsOpen = $state(false);

  // Resync when the host passes new options/panel values.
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

  const queueHasCurrent = $derived(
    queueIndex >= 0 && queueIndex < queue.length,
  );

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
  <div class="nuc-main">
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
          <div class="nuc-stage-actions">
            {#if track?.explicit}
              <span class="nuc-badge">Explicit</span>
            {/if}
            <button
              type="button"
              class="nuc-btn nuc-btn-tertiary nuc-btn-size-sm"
              onclick={() => changePanel('lyrics')}
            >
              <NuclearIcon name="mic-vocal" size={16} class="nuc-btn-icon" />
              View lyrics
            </button>
            <button
              type="button"
              class="nuc-btn nuc-btn-tertiary nuc-btn-size-sm"
              onclick={() => changePanel('queue')}
            >
              <NuclearIcon name="list-music" size={16} class="nuc-btn-icon" />
              Queue ({queue.length})
            </button>
            {#if activePanel === 'player' && queueHasCurrent}
              <span class="nuc-badge">Track {queueIndex + 1} of {queue.length}</span>
            {/if}
          </div>
          <p style="margin:0.75rem 0 0;font-size:0.7rem;opacity:0.45">
            Surface ported from Nuclear (nukeop/nuclear) · AGPL-3.0-only
          </p>
        </div>
      </div>
    {/if}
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
      panel={activePanel}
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
      onpanelchange={(next) => changePanel(next)}
      onsettings={() => (settingsOpen = true)}
    />
  </div>

  {#if settingsOpen}
    <NuclearSettings
      options={mergedOptions}
      onchange={applyOptions}
      onclose={() => (settingsOpen = false)}
    />
  {/if}
</div>
