<script lang="ts">
  import NuclearIcon from './NuclearIcon.svelte';
  import {
    advancedThemeJsonTemplate,
    NUCLEAR_BASIC_THEMES,
    parseAdvancedThemeJson,
  } from './themes';
  import type { NuclearAdvancedTheme, NuclearOptions, NuclearRepeatMode, NuclearThemeVars } from './types';

  let {
    options,
    onchange,
    onclose,
  }: {
    options: NuclearOptions;
    onchange: (next: NuclearOptions) => void;
    onclose?: () => void;
  } = $props();

  let advancedText = $state(
    options.advancedTheme ? JSON.stringify(options.advancedTheme, null, 2) : '',
  );
  let customVarsText = $state(JSON.stringify(options.customVars ?? {}, null, 2));
  let advancedError = $state('');
  let advancedOk = $state('');
  let customVarsError = $state('');

  function updateLyrics(patch: Partial<NuclearOptions['lyrics']>) {
    onchange({ ...options, lyrics: { ...options.lyrics, ...patch } });
  }

  function updatePlayback(patch: Partial<NuclearOptions['playback']>) {
    onchange({ ...options, playback: { ...options.playback, ...patch } });
  }

  function setOption<K extends keyof NuclearOptions>(key: K, value: NuclearOptions[K]) {
    onchange({ ...options, [key]: value });
  }

  function selectTheme(themeId: string) {
    onchange({ ...options, theme: themeId });
  }

  function applyAdvanced() {
    if (advancedText.trim().length === 0) {
      advancedError = '';
      advancedOk = '';
      onchange({ ...options, advancedTheme: null });
      return;
    }
    try {
      const parsed: NuclearAdvancedTheme = parseAdvancedThemeJson(advancedText);
      advancedError = '';
      advancedOk = `Applied "${parsed.name}".`;
      onchange({ ...options, advancedTheme: parsed });
    } catch (error) {
      advancedOk = '';
      advancedError = error instanceof Error ? error.message : String(error);
    }
  }

  function loadTemplate() {
    advancedText = advancedThemeJsonTemplate();
    advancedError = '';
    advancedOk = '';
  }

  function clearAdvanced() {
    advancedText = '';
    advancedError = '';
    advancedOk = '';
    onchange({ ...options, advancedTheme: null });
  }

  function applyCustomVars() {
    try {
      const parsed = JSON.parse(customVarsText || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Custom variables must be a JSON object of name -> value.');
      }
      const vars: NuclearThemeVars = {};
      for (const [rawKey, rawValue] of Object.entries(parsed as Record<string, unknown>)) {
        const key = rawKey.replace(/^--/, '');
        if (!/^[a-z0-9][a-z0-9-]*$/.test(key)) throw new Error(`Invalid variable name "${rawKey}".`);
        if (typeof rawValue !== 'string' || /[{};]/.test(rawValue)) {
          throw new Error(`Invalid value for "${rawKey}".`);
        }
        vars[key] = rawValue;
      }
      customVarsError = '';
      onchange({ ...options, customVars: vars });
    } catch (error) {
      customVarsError = error instanceof Error ? error.message : String(error);
    }
  }

  const repeatOptions: Array<{ value: NuclearRepeatMode; label: string }> = [
    { value: 'off', label: 'Off' },
    { value: 'all', label: 'All' },
    { value: 'one', label: 'One' },
  ];
</script>

<div class="nuc-settings-backdrop" role="presentation" onclick={(event) => { if (event.target === event.currentTarget) onclose?.(); }}>
  <div class="nuc-settings" role="dialog" aria-label="Nuclear player settings" data-testid="nuclear-settings">
    <div class="nuc-settings-head">
      <h2 class="nuc-settings-title">Player settings</h2>
      <button type="button" class="nuc-iconbtn" data-variant="text" aria-label="Close settings" title="Close settings" onclick={() => onclose?.()}>
        <NuclearIcon name="x" size={18} />
      </button>
    </div>

    <section class="nuc-settings-group">
      <h3 class="nuc-settings-legend">Appearance</h3>
      <div class="nuc-theme-swatches">
        {#each NUCLEAR_BASIC_THEMES as theme (theme.id)}
          <button
            type="button"
            class="nuc-theme-swatch"
            data-active={options.theme === theme.id}
            onclick={() => selectTheme(theme.id)}
          >
            {#each theme.palette as color}
              <span class="nuc-swatch-dot" style="background: {color}"></span>
            {/each}
            <span>{theme.name}</span>
          </button>
        {/each}
      </div>
      <div class="nuc-settings-row">
        <span>Dark mode</span>
        <button
          type="button"
          class="nuc-toggle"
          role="switch"
          aria-checked={options.dark}
          aria-label="Dark mode"
          data-checked={options.dark}
          onclick={() => setOption('dark', !options.dark)}
        >
          <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
        </button>
      </div>

      <div class="nuc-settings-row">
        <span>Advanced theme JSON (v2)</span>
        <button type="button" class="nuc-btn nuc-btn-tertiary nuc-btn-size-xs" onclick={loadTemplate}>Template</button>
      </div>
      <textarea
        class="nuc-settings-textarea"
        aria-label="Advanced theme JSON"
        spellcheck="false"
        bind:value={advancedText}
        placeholder={'{"version":2,"name":"My Theme","vars":{"primary":"#ff0000"},"dark":{...}}'}
      ></textarea>
      {#if advancedError}<div class="nuc-settings-error" role="alert">{advancedError}</div>{/if}
      {#if advancedOk}<div class="nuc-settings-ok">{advancedOk}</div>{/if}
      <div class="nuc-settings-actions" style="display:flex;gap:0.5rem;flex-wrap:wrap">
        <button type="button" class="nuc-btn nuc-btn-default nuc-btn-size-sm" onclick={applyAdvanced}>Apply theme</button>
        <button type="button" class="nuc-btn nuc-btn-tertiary nuc-btn-size-sm" onclick={clearAdvanced}>Clear advanced</button>
      </div>

      <div class="nuc-settings-row"><span>Custom CSS variables (JSON)</span></div>
      <textarea
        class="nuc-settings-textarea"
        aria-label="Custom CSS variables"
        spellcheck="false"
        bind:value={customVarsText}
      ></textarea>
      {#if customVarsError}<div class="nuc-settings-error" role="alert">{customVarsError}</div>{/if}
      <div>
        <button type="button" class="nuc-btn nuc-btn-tertiary nuc-btn-size-sm" onclick={applyCustomVars}>Apply variables</button>
      </div>
    </section>

    <section class="nuc-settings-group">
      <h3 class="nuc-settings-legend">Lyrics</h3>
      <div class="nuc-settings-row">
        <span>Text size</span>
        <div class="nuc-stepper">
          <button type="button" class="nuc-stepper-btn" aria-label="Smaller lyrics" disabled={options.lyrics.textSize <= 0} onclick={() => updateLyrics({ textSize: Math.max(0, options.lyrics.textSize - 1) as 0 | 1 | 2 })}>
            <NuclearIcon name="a-arrow-down" size={14} />
          </button>
          <span class="nuc-stepper-value">{['Small', 'Medium', 'Large'][options.lyrics.textSize]}</span>
          <button type="button" class="nuc-stepper-btn" aria-label="Larger lyrics" disabled={options.lyrics.textSize >= 2} onclick={() => updateLyrics({ textSize: Math.min(2, options.lyrics.textSize + 1) as 0 | 1 | 2 })}>
            <NuclearIcon name="a-arrow-up" size={14} />
          </button>
        </div>
      </div>
      <div class="nuc-settings-row">
        <span>Auto-scroll</span>
        <button type="button" class="nuc-toggle" role="switch" aria-checked={options.lyrics.autoScroll} aria-label="Auto-scroll" data-checked={options.lyrics.autoScroll} onclick={() => updateLyrics({ autoScroll: !options.lyrics.autoScroll })}>
          <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
        </button>
      </div>
      <div class="nuc-settings-row">
        <span>Offset (ms)</span>
        <div class="nuc-stepper">
          <button type="button" class="nuc-stepper-btn" aria-label="Show lyrics earlier" onclick={() => updateLyrics({ offsetMs: Math.max(-30000, options.lyrics.offsetMs - 100) })}>
            <NuclearIcon name="minus" size={14} />
          </button>
          <span class="nuc-stepper-value">{options.lyrics.offsetMs}</span>
          <button type="button" class="nuc-stepper-btn" aria-label="Show lyrics later" onclick={() => updateLyrics({ offsetMs: Math.min(30000, options.lyrics.offsetMs + 100) })}>
            <NuclearIcon name="plus" size={14} />
          </button>
        </div>
      </div>
      <div class="nuc-settings-row">
        <span>Show toolbar</span>
        <button type="button" class="nuc-toggle" role="switch" aria-checked={options.lyrics.showToolbar} aria-label="Show lyrics toolbar" data-checked={options.lyrics.showToolbar} onclick={() => updateLyrics({ showToolbar: !options.lyrics.showToolbar })}>
          <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
        </button>
      </div>
      <div class="nuc-settings-row">
        <span>Show source picker</span>
        <button type="button" class="nuc-toggle" role="switch" aria-checked={options.lyrics.showSourcePicker} aria-label="Show lyrics source picker" data-checked={options.lyrics.showSourcePicker} onclick={() => updateLyrics({ showSourcePicker: !options.lyrics.showSourcePicker })}>
          <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
        </button>
      </div>
    </section>

    <section class="nuc-settings-group">
      <h3 class="nuc-settings-legend">Playback</h3>
      <div class="nuc-settings-row">
        <span>Shuffle</span>
        <button type="button" class="nuc-toggle" role="switch" aria-checked={options.playback.shuffle} aria-label="Shuffle" data-checked={options.playback.shuffle} onclick={() => updatePlayback({ shuffle: !options.playback.shuffle })}>
          <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
        </button>
      </div>
      <div class="nuc-settings-row">
        <span>Repeat</span>
        <select class="nuc-select" aria-label="Repeat" value={options.playback.repeat} onchange={(event) => updatePlayback({ repeat: (event.currentTarget as HTMLSelectElement).value as NuclearRepeatMode })}>
          {#each repeatOptions as entry}
            <option value={entry.value}>{entry.label}</option>
          {/each}
        </select>
      </div>
      <div class="nuc-settings-row">
        <span>Discovery</span>
        <button type="button" class="nuc-toggle" role="switch" aria-checked={options.playback.discovery} aria-label="Discovery" data-checked={options.playback.discovery} onclick={() => updatePlayback({ discovery: !options.playback.discovery })}>
          <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
        </button>
      </div>
      <div class="nuc-settings-row">
        <span>Discovery variety</span>
        <span style="display:flex;align-items:center;gap:0.5rem;width:11rem">
          <input type="range" min="0" max="1" step="0.05" value={options.playback.discoveryVariety} oninput={(event) => updatePlayback({ discoveryVariety: Number((event.currentTarget as HTMLInputElement).value) })} />
          <span class="nuc-tabular" style="font-size:0.75rem;width:2.25rem;text-align:right">{options.playback.discoveryVariety.toFixed(2)}</span>
        </span>
      </div>
      <div class="nuc-settings-row">
        <span>Volume</span>
        <span style="display:flex;align-items:center;gap:0.5rem;width:11rem">
          <input type="range" min="0" max="1" step="0.01" value={options.playback.volume} oninput={(event) => updatePlayback({ volume: Number((event.currentTarget as HTMLInputElement).value), muted: false })} />
          <span class="nuc-tabular" style="font-size:0.75rem;width:2.25rem;text-align:right">{Math.round(options.playback.volume * 100)}%</span>
        </span>
      </div>
      <div class="nuc-settings-row">
        <span>Muted</span>
        <button type="button" class="nuc-toggle" role="switch" aria-checked={options.playback.muted} aria-label="Muted" data-checked={options.playback.muted} onclick={() => updatePlayback({ muted: !options.playback.muted })}>
          <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
        </button>
      </div>
      <div class="nuc-settings-row">
        <span>Skip seconds</span>
        <input class="nuc-select" style="width:5rem;padding-right:0.5rem" type="number" min="1" max="60" step="1" value={options.playback.skipSeconds} oninput={(event) => updatePlayback({ skipSeconds: Math.max(1, Math.min(60, Number((event.currentTarget as HTMLInputElement).value) || 5)) })} />
      </div>
      <div class="nuc-settings-row">
        <span>Crossfade (ms)</span>
        <input class="nuc-select" style="width:5rem;padding-right:0.5rem" type="number" min="0" max="5000" step="50" value={options.playback.crossfadeMs} oninput={(event) => updatePlayback({ crossfadeMs: Math.max(0, Math.min(5000, Number((event.currentTarget as HTMLInputElement).value) || 0)) })} />
      </div>
    </section>

    <section class="nuc-settings-group">
      <h3 class="nuc-settings-legend">Player bar</h3>
      <div class="nuc-settings-row">
        <span>Show discovery button</span>
        <button type="button" class="nuc-toggle" role="switch" aria-checked={options.showDiscovery} aria-label="Show discovery button" data-checked={options.showDiscovery} onclick={() => setOption('showDiscovery', !options.showDiscovery)}>
          <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
        </button>
      </div>
      <div class="nuc-settings-row">
        <span>Show favorite button</span>
        <button type="button" class="nuc-toggle" role="switch" aria-checked={options.showFavorite} aria-label="Show favorite button" data-checked={options.showFavorite} onclick={() => setOption('showFavorite', !options.showFavorite)}>
          <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
        </button>
      </div>
      <div class="nuc-settings-row">
        <span>Show volume</span>
        <button type="button" class="nuc-toggle" role="switch" aria-checked={options.showVolume} aria-label="Show volume" data-checked={options.showVolume} onclick={() => setOption('showVolume', !options.showVolume)}>
          <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
        </button>
      </div>
      <div class="nuc-settings-row">
        <span>Show lyrics button</span>
        <button type="button" class="nuc-toggle" role="switch" aria-checked={options.showLyricsButton} aria-label="Show lyrics button" data-checked={options.showLyricsButton} onclick={() => setOption('showLyricsButton', !options.showLyricsButton)}>
          <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
        </button>
      </div>
      <div class="nuc-settings-row">
        <span>Show queue button</span>
        <button type="button" class="nuc-toggle" role="switch" aria-checked={options.showQueueButton} aria-label="Show queue button" data-checked={options.showQueueButton} onclick={() => setOption('showQueueButton', !options.showQueueButton)}>
          <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
        </button>
      </div>
      <div class="nuc-settings-row">
        <span>Active panel</span>
        <select class="nuc-select" aria-label="Active panel" value={options.panel} onchange={(event) => setOption('panel', (event.currentTarget as HTMLSelectElement).value as NuclearOptions['panel'])}>
          <option value="player">Player</option>
          <option value="lyrics">Lyrics</option>
          <option value="queue">Queue</option>
        </select>
      </div>
    </section>
  </div>
</div>
