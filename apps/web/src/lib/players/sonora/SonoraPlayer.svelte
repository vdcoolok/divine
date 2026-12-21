<script lang="ts">
  import './styles.css';
  import SonoraFullscreen from './SonoraFullscreen.svelte';
  import SonoraIcon from './SonoraIcon.svelte';
  import SonoraLyrics from './SonoraLyrics.svelte';
  import SonoraMiniPlayer from './SonoraMiniPlayer.svelte';
  import SonoraPlayerBar from './SonoraPlayerBar.svelte';
  import SonoraQueueSheet from './SonoraQueueSheet.svelte';
  import SonoraSettings from './SonoraSettings.svelte';
  import SonoraVisualizer from './SonoraVisualizer.svelte';
  import {
    resolveSonoraTheme,
    SONORA_ROUNDING_RADII,
    SONORA_SEE_THROUGH,
    sonoraPaletteCssVars,
    tintSonoraPalette,
  } from './themes';
  import {
    mergeSonoraOptions,
    sonoraTrackArtist,
    sonoraTrackArtwork,
    sonoraTrackTitle,
    type SonoraAsideTab,
    type SonoraOptions,
    type SonoraRepeatMode,
    type SonoraShellMode,
    type SonoraSurfaceProps,
    type SonoraThemeOverrides,
  } from './types';

  let {
    track = null,
    isPlaying = false,
    positionMs = 0,
    durationMs = 0,
    queue = [],
    queueIndex = -1,
    lyrics = null,
    isLoading = false,
    isBuffering = false,
    liked = false,
    options,
    shell,
    panel,
    artworkTint = null,
    showSettings = false,
    class: className = '',
    themeOverrides = {},
    onplay,
    onpause,
    onnext,
    onprev,
    onseek,
    ontoggleplay,
    onshufflechange,
    onrepeatchange,
    onvolumechange,
    onliketoggle,
    onselecttrack,
    onremovefromqueue,
    onclearqueue,
    onshellchange,
    onpanelchange,
    onoptionschange,
    oncreditsclick,
  }: SonoraSurfaceProps & { themeOverrides?: SonoraThemeOverrides } = $props();

  let internalOptions = $state<SonoraOptions>(mergeSonoraOptions(options));
  let localShell = $state<SonoraShellMode | null>(null);
  let localPanel = $state<SonoraAsideTab | null>(null);
  let localLiked = $state<boolean | null>(null);
  let localOverrides = $state<SonoraThemeOverrides>({});
  let settingsOpen = $state(showSettings);
  let fullscreenLyricsOpen = $state(true);
  let miniLyricsOpen = $state(false);

  $effect(() => {
    internalOptions = mergeSonoraOptions(options);
  });
  $effect(() => {
    localShell = shell ?? null;
  });
  $effect(() => {
    localPanel = panel ?? null;
  });
  $effect(() => {
    localLiked = null;
  });
  $effect(() => {
    settingsOpen = showSettings;
  });

  const merged = $derived(internalOptions);
  const activeShell = $derived<SonoraShellMode>(localShell ?? merged.shell ?? 'workspace');
  const activePanel = $derived<SonoraAsideTab>(localPanel ?? merged.panel ?? 'lyrics');
  const isLiked = $derived(localLiked ?? liked);
  const title = $derived(sonoraTrackTitle(track, 'Nothing playing'));
  const artist = $derived(sonoraTrackArtist(track) || 'Unknown artist');
  const artwork = $derived(sonoraTrackArtwork(track));
  const hasQueue = $derived(queue.length > 0);

  const tint = $derived(artworkTint ?? null);
  const lightThemes = new Set([
    'light',
    'catppuccin-latte',
    'rose-pine-dawn',
    'gruvbox-light',
    'gruvbox-light-hard',
    'solarized-light',
  ]);
  const resolvedTheme = $derived.by(() => {
    const darkMode = !lightThemes.has(merged.theme);
    const base = resolveSonoraTheme(merged.theme, darkMode, merged.rounding, merged.fontSize);
    const palette =
      merged.adaptiveTheme && tint ? tintSonoraPalette(base.palette, tint) : base.palette;
    const overrides = { ...themeOverrides, ...localOverrides };
    const mergedPalette = overrides.colors ? { ...palette, ...overrides.colors } : palette;
    const radius = overrides.radius ?? SONORA_ROUNDING_RADII[merged.rounding] ?? base.radius;
    const fontSize = overrides.fontSize ?? base.fontSize;
    return { palette: mergedPalette, radius, fontSize, dark: base.dark };
  });

  const cssVars = $derived.by(() => {
    const vars = sonoraPaletteCssVars(resolvedTheme);
    const rowHeight =
      merged.rowSize === 'compact' ? '32px' : merged.rowSize === 'spacious' ? '56px' : '44px';
    return {
      ...vars,
      '--sonora-interface-scale': String(merged.interfaceScale),
      '--sonora-row-height': rowHeight,
      '--sonora-page-width': merged.pageWidth === 'wide' ? '100%' : '1080px',
      '--sonora-backdrop-alpha': String(SONORA_SEE_THROUGH.BACKDROP_TRANSPARENCY),
    };
  });

  const inlineStyle = $derived(
    Object.entries(cssVars)
      .map(([key, value]) => `${key}: ${value}`)
      .join('; '),
  );

  function applyOptions(next: SonoraOptions) {
    const previous = internalOptions;
    internalOptions = next;
    onoptionschange?.(next);
    if (next.shell !== previous.shell) {
      localShell = next.shell;
      onshellchange?.(next.shell);
    }
    if (next.panel !== previous.panel) {
      localPanel = next.panel;
      onpanelchange?.(next.panel);
    }
  }

  function changeShell(next: SonoraShellMode) {
    localShell = next;
    internalOptions = { ...internalOptions, shell: next };
    onshellchange?.(next);
  }

  function changePanel(next: SonoraAsideTab) {
    localPanel = next;
    internalOptions = { ...internalOptions, panel: next };
    onpanelchange?.(next);
  }

  function toggleLike() {
    localLiked = !isLiked;
    onliketoggle?.(track);
  }

  function cycleRepeat(next: SonoraRepeatMode) {
    internalOptions = { ...internalOptions, playback: { ...internalOptions.playback, repeat: next } };
    onrepeatchange?.(next);
  }

  function changeShuffle(next: boolean) {
    internalOptions = { ...internalOptions, playback: { ...internalOptions.playback, shuffle: next } };
    onshufflechange?.(next);
  }

  function changeVolume(next: number) {
    internalOptions = { ...internalOptions, playback: { ...internalOptions.playback, volume: next, muted: next === 0 } };
    onvolumechange?.(next);
  }

  const wrapperClass = $derived(
    [
      'sonora-root',
      `sonora-root--${activeShell}`,
      merged.blur ? 'sonora-root--blur' : '',
      merged.playerBar.transparent ? 'sonora-root--transparent' : '',
      className,
    ]
      .filter(Boolean)
      .join(' '),
  );
</script>

<div
  class={wrapperClass}
  data-testid="sonora-player-surface"
  data-theme-id={merged.theme}
  data-theme={resolvedTheme.dark ? 'dark' : 'light'}
  data-shell={activeShell}
  data-panel={activePanel}
  data-rounding={merged.rounding}
  style={inlineStyle}
>
  {#if activeShell === 'fullscreen'}
    <SonoraFullscreen
      {track}
      {lyrics}
      {positionMs}
      {durationMs}
      {isPlaying}
      {isBuffering}
      isLiked={isLiked}
      options={merged}
      hasAside={merged.lyrics.enabled}
      lyricsOpen={fullscreenLyricsOpen}
      playMode="fullscreen"
      onclose={() => changeShell('workspace')}
      {onplay}
      {onpause}
      {ontoggleplay}
      {onnext}
      {onprev}
      {onseek}
      {onvolumechange}
      {onshufflechange}
      {onrepeatchange}
      onliketoggle={toggleLike}
      ontogglelyrics={() => (fullscreenLyricsOpen = !fullscreenLyricsOpen)}
      onthemeopen={() => (settingsOpen = true)}
    />
  {:else if activeShell === 'mini'}
    <div class="sonora-mini-frame">
      <SonoraMiniPlayer
        {track}
        {lyrics}
        {positionMs}
        {durationMs}
        {isPlaying}
        isLiked={isLiked}
        options={merged}
        lyricsOpen={miniLyricsOpen}
        onplay={onplay}
        onpause={onpause}
        ontoggleplay={ontoggleplay}
        onnext={onnext}
        onprev={onprev}
        onseek={onseek}
        onvolumechange={changeVolume}
        onshufflechange={changeShuffle}
        onrepeatchange={cycleRepeat}
        onliketoggle={toggleLike}
        ontogglelyrics={() => (miniLyricsOpen = !miniLyricsOpen)}
        onclose={() => changeShell('workspace')}
        onshowmain={() => changeShell('workspace')}
      />
    </div>
  {:else}
    <div class="sonora-workspace">
      <div class="sonora-workspace-page">
        <div class="sonora-workspace-stage">
          <div class="sonora-workspace-cover" data-empty={!artwork}>
            {#if artwork}
              <img src={artwork} alt={title} />
            {:else}
              <SonoraIcon name="disc" size={56} />
            {/if}
          </div>
          <div class="sonora-workspace-meta">
            <div class="sonora-workspace-kicker">Now playing</div>
            <h1 class="sonora-workspace-title">{title}</h1>
            <p class="sonora-workspace-artist">{artist}</p>
            {#if track?.album}
              <p class="sonora-workspace-album">{track.album}</p>
            {/if}
            <div class="sonora-workspace-actions">
              <button type="button" class="sonora-workspace-btn" onclick={() => changeShell('fullscreen')}>
                <SonoraIcon name="maximize" size={16} />
                Now playing
              </button>
              <button type="button" class="sonora-workspace-btn" onclick={() => changePanel('lyrics')}>
                <SonoraIcon name="mic" size={16} />
                Lyrics
              </button>
              <button type="button" class="sonora-workspace-btn" onclick={() => changePanel('queue')}>
                <SonoraIcon name="list-music" size={16} />
                Queue{hasQueue ? ` (${queue.length})` : ''}
              </button>
              <button type="button" class="sonora-workspace-btn" onclick={() => changeShell('mini')}>
                <SonoraIcon name="picture" size={16} />
                Mini player
              </button>
            </div>
            {#if merged.visualizer.enabled && merged.visualizer.style !== 'none'}
              <div class="sonora-workspace-visualizer">
                <SonoraVisualizer
                  style={merged.visualizer.style}
                  enabled={merged.visualizer.enabled}
                  playing={isPlaying}
                  {positionMs}
                  variant="stage"
                />
              </div>
            {/if}
          </div>
        </div>
        <p class="sonora-attribution">
          Surface ported from Sonora (github.com/sonorahq/sonora) · GPL-3.0-or-later
        </p>
      </div>

      <aside class="sonora-workspace-aside" data-panel={activePanel}>
        <div class="sonora-workspace-aside-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            class="sonora-workspace-tab"
            aria-selected={activePanel === 'lyrics'}
            data-active={activePanel === 'lyrics'}
            onclick={() => changePanel('lyrics')}
          >
            Lyrics
          </button>
          <button
            type="button"
            role="tab"
            class="sonora-workspace-tab"
            aria-selected={activePanel === 'queue'}
            data-active={activePanel === 'queue'}
            onclick={() => changePanel('queue')}
          >
            Queue
            {#if hasQueue}
              <span class="sonora-workspace-tab-count">{queue.length}</span>
            {/if}
          </button>
          <div class="sonora-workspace-aside-spacer"></div>
          <button
            type="button"
            class="sonora-iconbtn"
            aria-label="Settings"
            title="Settings"
            onclick={() => (settingsOpen = true)}
          >
            <SonoraIcon name="settings" size={16} />
          </button>
        </div>
        <div class="sonora-workspace-aside-body">
          {#if activePanel === 'queue'}
            <SonoraQueueSheet
              {track}
              {positionMs}
              {durationMs}
              {queue}
              {queueIndex}
              {isLoading}
              {isPlaying}
              options={merged}
              {onseek}
              {onselecttrack}
              {onremovefromqueue}
              {onclearqueue}
            />
          {:else}
            <SonoraLyrics
              {track}
              {lyrics}
              {positionMs}
              {durationMs}
              lyricsOptions={merged.lyrics}
              {isLoading}
              variant="panel"
              playing={isPlaying}
              {onseek}
              oncredit={(credits) => oncreditsclick?.(credits)}
            />
          {/if}
        </div>
      </aside>
    </div>

    <div class="sonora-workspace-dock">
      <SonoraPlayerBar
        {track}
        {isPlaying}
        {positionMs}
        {durationMs}
        options={merged}
        {isBuffering}
        isLiked={isLiked}
        showVisualizer={merged.visualizer.enabled && merged.visualizer.style !== 'none'}
        onplay={onplay}
        onpause={onpause}
        ontoggleplay={ontoggleplay}
        onnext={onnext}
        onprev={onprev}
        onseek={onseek}
        onvolumechange={changeVolume}
        onshufflechange={changeShuffle}
        onrepeatchange={cycleRepeat}
        onliketoggle={toggleLike}
        onfullscreen={() => changeShell('fullscreen')}
        onsettings={() => (settingsOpen = true)}
      />
    </div>
  {/if}

  {#if settingsOpen}
    <SonoraSettings
      options={merged}
      overrides={themeOverrides}
      dark={resolvedTheme.dark}
      onchange={applyOptions}
      onoverrideschange={(next) => (localOverrides = next)}
      onclose={() => (settingsOpen = false)}
    />
  {/if}
</div>
