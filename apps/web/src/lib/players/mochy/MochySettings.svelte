<script lang="ts">
  import MochyIcon from "./MochyIcon.svelte";
  import { MOCHY_ATTRIBUTION, PLAYER_STYLES, PLAYER_STYLE_META, type MochyOptions, type MochyRomanizeKey } from "./types.ts";

  let {
    options,
    onUpdateOptions,
    onClose,
  }: {
    options: MochyOptions;
    onUpdateOptions: (patch: Partial<MochyOptions>) => void;
    onClose: () => void;
  } = $props();

  type Tab = "player" | "lyrics" | "ipod" | "bedside" | "system";
  let tab = $state<Tab>("player");

  const COVER_STYLES = [
    ["EDGE_TO_EDGE", "Edge to edge"],
    ["SQUARED", "Squared"],
    ["DISC_SMALL_FULL", "Small disc · full art"],
    ["DISC_SMALL_LABEL", "Small disc · label"],
    ["DISC_BIG_FULL", "Big disc · full art"],
    ["DISC_BIG_LABEL", "Big disc · label"],
    ["DISC_ALBUM", "Album disc"],
    ["TURNTABLE", "Turntable record"],
  ] as const;
  const BACKGROUNDS = [
    ["COVER_GRADIENT", "Cover gradient"],
    ["SOLID", "Solid"],
    ["DARK_GRADIENT", "Dark gradient"],
    ["APPLE_MUSIC", "Apple Music mesh"],
    ["AMBIENT", "Ambient drift"],
  ] as const;
  const LYRICS_ANIMATIONS = [
    "NONE", "FADE", "GLOW", "SLIDE", "KARAOKE", "APPLE", "APPLE_V2",
    "MOCHY_1", "LYRICS_V2", "METRO_LYRICS",
  ] as const;
  const ROMANIZE_LANGS: [MochyRomanizeKey, string][] = [
    ["japanese", "Japanese"], ["korean", "Korean"], ["chinese", "Chinese"],
    ["russian", "Russian"], ["ukrainian", "Ukrainian"], ["serbian", "Serbian"],
    ["bulgarian", "Bulgarian"], ["belarusian", "Belarusian"], ["kyrgyz", "Kyrgyz"],
    ["macedonian", "Macedonian"], ["hindi", "Hindi"], ["punjabi", "Punjabi"],
  ];

  function set(patch: Partial<MochyOptions>) {
    onUpdateOptions(patch);
  }

  function setRomanize(key: MochyRomanizeKey, value: boolean) {
    set({ romanize: { ...options.romanize, [key]: value } });
  }
</script>

{#snippet toggle(label: string, checked: boolean, onChange: (value: boolean) => void, hint?: string)}
  <label class="mochy-set__row mochy-set__row--toggle">
    <span class="mochy-set__label">
      <strong>{label}</strong>
      {#if hint}<em>{hint}</em>{/if}
    </span>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      class="mochy-switch"
      class:mochy-switch--on={checked}
      onclick={() => onChange(!checked)}
    >
      <span></span>
    </button>
  </label>
{/snippet}

{#snippet selectRow(label: string, value: string, values: readonly (readonly [string, string])[] | readonly string[], onChange: (value: string) => void)}
  <label class="mochy-set__row">
    <span class="mochy-set__label"><strong>{label}</strong></span>
    <select value={value} onchange={(event) => onChange((event.currentTarget as HTMLSelectElement).value)}>
      {#each values as entry (typeof entry === "string" ? entry : entry[0])}
        {@const key = typeof entry === "string" ? entry : entry[0]}
        {@const text = typeof entry === "string" ? entry : entry[1]}
        <option value={key}>{text}</option>
      {/each}
    </select>
  </label>
{/snippet}

{#snippet rangeRow(label: string, value: number, min: number, max: number, step: number, display: (v: number) => string, onChange: (value: number) => void)}
  <label class="mochy-set__row mochy-set__row--range">
    <span class="mochy-set__label">
      <strong>{label}</strong>
      <em>{display(value)}</em>
    </span>
    <input
      type="range"
      {min}
      {max}
      {step}
      value={value}
      oninput={(event) => onChange(Number((event.currentTarget as HTMLInputElement).value))}
    />
  </label>
{/snippet}

<div class="mochy-settings" role="dialog" aria-label="Mochy player customization">
  <header class="mochy-settings__head">
    <div>
      <span class="mochy-settings__eyebrow">Mochy Studio</span>
      <h2>Player customization</h2>
    </div>
    <button type="button" class="mochy-circle mochy-flagship__glass-btn" aria-label="Close customization" onclick={onClose}>
      <MochyIcon name="close" size={18} />
    </button>
  </header>

  <nav class="mochy-settings__tabs" aria-label="Settings sections">
    {#each [["player", "Player"], ["lyrics", "Lyrics"], ["ipod", "iPod"], ["bedside", "Bedside"], ["system", "System"]] as [id, label] (id)}
      <button type="button" class:mochy-settings__tab--active={tab === id} onclick={() => (tab = id as Tab)}>{label}</button>
    {/each}
  </nav>

  <div class="mochy-settings__body">
    {#if tab === "player"}
      <section class="mochy-set__section">
        <h3>Player style</h3>
        <div class="mochy-set__styles">
          {#each PLAYER_STYLES as style (style)}
            {@const meta = PLAYER_STYLE_META[style]}
            <button
              type="button"
              class="mochy-set__style-card"
              class:mochy-set__style-card--active={options.playerStyle === style}
              onclick={() => set({ playerStyle: style })}
            >
              <span class="mochy-set__style-mark mochy-set__style-mark--{style.toLowerCase()}"></span>
              <strong>{meta.label}</strong>
              <em>{meta.description}</em>
              <span class="mochy-set__style-badge">Portrait · Landscape</span>
            </button>
          {/each}
        </div>
      </section>

      <section class="mochy-set__section">
        <h3>Flagship · cover</h3>
        {@render selectRow("Cover style", options.coverStyle, COVER_STYLES, (v) => set({ coverStyle: v as MochyOptions["coverStyle"] }))}
        {@render selectRow("Disc label", options.discLabelContent, [
          ["CUSTOM", "Custom"],
          ["MUSIC_NAME", "Music name"],
          ["ARTIST_NAME", "Artist name"],
          ["ALBUM_NAME", "Album name"],
          ["MUSIC_AND_ARTIST", "Music and artist"],
          ["NONE", "None"],
        ] as const, (v) => set({ discLabelContent: v as MochyOptions["discLabelContent"] }))}
        {#if options.discLabelContent === "CUSTOM"}
          <label class="mochy-set__row">
            <span class="mochy-set__label"><strong>Custom label</strong></span>
            <input value={options.discName} placeholder="Label text" oninput={(event) => set({ discName: (event.currentTarget as HTMLInputElement).value })} />
          </label>
        {/if}
        {@render toggle("Show big disc styles", options.showBigDiscStyles, (v) => set({ showBigDiscStyles: v }))}
        {@render toggle("Disc rotating animation", options.discRotating, (v) => set({ discRotating: v }))}
        {@render toggle("Disc realistic mode", options.discRealistic, (v) => set({ discRealistic: v }))}
        {@render rangeRow("Cover zoom", options.coverZoom, 0.75, 1.25, 0.01, (v) => `${Math.round(v * 100)}%`, (v) => set({ coverZoom: v }))}
        {@render toggle("Poster visualizer", options.posterVisualizer, (v) => set({ posterVisualizer: v }))}
      </section>

      <section class="mochy-set__section">
        <h3>Background & controls</h3>
        {@render selectRow("Background style", options.backgroundStyle, BACKGROUNDS, (v) => set({ backgroundStyle: v as MochyOptions["backgroundStyle"] }))}
        {@render selectRow("Bottom bar", options.bottomBarStyle, [["STACK", "Stack"], ["VOLUME", "Volume"]] as const, (v) => set({ bottomBarStyle: v as MochyOptions["bottomBarStyle"] }))}
        {@render selectRow("Transport layout", options.transportLayout, [
          ["THREE", "Three buttons"],
          ["TEN_SECONDS", "Ten seconds"],
          ["QUEUE_REPEAT", "Queue and repeat"],
        ] as const, (v) => set({ transportLayout: v as MochyOptions["transportLayout"] }))}
        {@render selectRow("Button style", options.buttonsStyle, [["DEFAULT", "Default"], ["PRIMARY", "Primary"], ["TERTIARY", "Tertiary"]] as const, (v) => set({ buttonsStyle: v as MochyOptions["buttonsStyle"] }))}
        {@render selectRow("End timestamp", options.endTimestamp, [["END_TIME", "End time"], ["TIME_LEFT", "Time left"]] as const, (v) => set({ endTimestamp: v as MochyOptions["endTimestamp"] }))}
        {@render selectRow("Text content", options.textContent, [
          ["MUSIC_NAME", "Music name"],
          ["ALBUM_NAME", "Album name"],
          ["ARTIST_NAME", "Artist name"],
          ["COMBINED", "Combined"],
        ] as const, (v) => set({ textContent: v as MochyOptions["textContent"] }))}
        {@render selectRow("Side button", options.sideButton, [
          ["NONE", "None"], ["QUEUE", "Queue"], ["LYRICS", "Lyrics"], ["VOLUME", "Volume"], ["MENU", "Menu"],
        ] as const, (v) => set({ sideButton: v as MochyOptions["sideButton"] }))}
        {@render selectRow("Title slot", options.titleSlot, [["TOP", "Top"], ["INLINE", "Inline"], ["HIDDEN", "Hidden"]] as const, (v) => set({ titleSlot: v as MochyOptions["titleSlot"] }))}
        {@render selectRow("Subtitle slot", options.subtitleSlot, [["TOP", "Top"], ["INLINE", "Inline"], ["HIDDEN", "Hidden"]] as const, (v) => set({ subtitleSlot: v as MochyOptions["subtitleSlot"] }))}
        {@render rangeRow("Menu slots", options.menuSlots, 1, 6, 1, (v) => String(v), (v) => set({ menuSlots: v }))}
        {@render rangeRow("Controls shift", options.controlsShift, -64, 64, 1, (v) => `${v}px`, (v) => set({ controlsShift: v }))}
        {@render rangeRow("Card growth", options.cardGrowth, 0, 140, 1, (v) => `${v}px`, (v) => set({ cardGrowth: v }))}
      </section>
    {:else if tab === "lyrics"}
      <section class="mochy-set__section">
        <h3>Lyrics surfaces</h3>
        {@render toggle("Show lyrics", options.showLyrics, (v) => set({ showLyrics: v }))}
        {@render toggle("Swipe lyrics", options.swipeLyrics, (v) => set({ swipeLyrics: v }))}
        {@render toggle("Car lyrics", options.carLyrics, (v) => set({ carLyrics: v }))}
        {@render toggle("Notification lyrics", options.notificationLyrics, (v) => set({ notificationLyrics: v }))}
        {@render toggle("Island lyrics", options.islandLyrics, (v) => set({ islandLyrics: v }))}
        {@render rangeRow("Island lyrics lead", options.islandLyricsLeadMs, 0, 600, 10, (v) => `${v}ms`, (v) => set({ islandLyricsLeadMs: v }))}
        {@render toggle("Floating lyrics", options.floatingLyrics, (v) => set({ floatingLyrics: v }))}
        {@render rangeRow("Floating lyrics X", options.floatingLyricsX, 0, 400, 1, (v) => `${v}px`, (v) => set({ floatingLyricsX: v }))}
        {@render rangeRow("Floating lyrics Y", options.floatingLyricsY, 0, 800, 1, (v) => `${v}px`, (v) => set({ floatingLyricsY: v }))}
        {@render toggle("Lyrics thumbnail play/pause", options.lyricsThumbnailPlayPause, (v) => set({ lyricsThumbnailPlayPause: v }))}
        {@render toggle("Click lyric to seek", options.lyricsClick, (v) => set({ lyricsClick: v }))}
      </section>

      <section class="mochy-set__section">
        <h3>Appearance & motion</h3>
        {@render selectRow("Motion style", options.lyricsMotionStyle, [["MOTION", "Motion"], ["LEGACY", "Legacy"], ["BORING", "Boring"], ["PLAIN", "Plain"]] as const, (v) => set({ lyricsMotionStyle: v as MochyOptions["lyricsMotionStyle"] }))}
        {@render selectRow("Animation style", options.lyricsAnimationStyle, LYRICS_ANIMATIONS.map((v) => [v, v.replace(/_/g, " ")] as const), (v) => set({ lyricsAnimationStyle: v as MochyOptions["lyricsAnimationStyle"] }))}
        {@render selectRow("Text position", options.lyricsTextPosition, [["TOP", "Top"], ["CENTER", "Center"], ["BOTTOM", "Bottom"]] as const, (v) => set({ lyricsTextPosition: v as MochyOptions["lyricsTextPosition"] }))}
        {@render rangeRow("Text size", options.lyricsTextSize, 18, 52, 1, (v) => `${v}px`, (v) => set({ lyricsTextSize: v }))}
        {@render rangeRow("Line spacing", options.lyricsLineSpacing, 1, 2.4, 0.05, (v) => v.toFixed(2), (v) => set({ lyricsLineSpacing: v }))}
        {@render toggle("Wave animation", options.lyricsWaveAnimation, (v) => set({ lyricsWaveAnimation: v }))}
        {@render toggle("High bloom", options.lyricsHighBloom, (v) => set({ lyricsHighBloom: v }))}
        {@render toggle("Soft light", options.lyricsSoftLight, (v) => set({ lyricsSoftLight: v }))}
        {@render toggle("Glow effect", options.lyricsGlowEffect, (v) => set({ lyricsGlowEffect: v }))}
        {@render toggle("Apple Music lyrics blur", options.appleMusicLyricsBlur, (v) => set({ appleMusicLyricsBlur: v }))}
        {@render toggle("Standard lyrics blur", options.lyricsStandardBlur, (v) => set({ lyricsStandardBlur: v }))}
        {@render toggle("Scroll follows active line", options.lyricsScroll, (v) => set({ lyricsScroll: v }))}
        {@render toggle("Sync lyrics to video", options.syncLyricsToVideo, (v) => set({ syncLyricsToVideo: v }))}
      </section>

      <section class="mochy-set__section">
        <h3>Translation & romanization</h3>
        {@render toggle("Translate lyrics", options.translateLyrics, (v) => set({ translateLyrics: v }))}
        {@render selectRow("Reading script", options.lyricsReadingScript, [
          ["ORIGINAL", "Original"], ["ROMANIZED", "Romanized"], ["TRANSLATED", "Translated"], ["BOTH", "Both"],
        ] as const, (v) => set({ lyricsReadingScript: v as MochyOptions["lyricsReadingScript"] }))}
        {@render toggle("Romanize as main", options.romanizeAsMain, (v) => set({ romanizeAsMain: v }))}
        {@render toggle("Cyrillic by line", options.transliterateCyrillicByLine, (v) => set({ transliterateCyrillicByLine: v }))}
        <div class="mochy-set__grid2">
          {#each ROMANIZE_LANGS as [key, label] (key)}
            {@render toggle(`Romanize ${label}`, options.romanize[key], (v) => setRomanize(key, v))}
          {/each}
        </div>
      </section>
    {:else if tab === "ipod"}
      <section class="mochy-set__section">
        <h3>iPod body</h3>
        {@render selectRow("Body theme", options.ipodTheme, [["SILVER", "Silver"], ["BLACK", "Black"], ["U2", "U2"], ["TRUE_DARK", "True Dark"]] as const, (v) => set({ ipodTheme: v as MochyOptions["ipodTheme"] }))}
        {@render selectRow("Click wheel colour", options.ipodWheelColor, [["THEME", "Match body"], ["WHITE", "White"], ["BLACK", "Black"], ["RED", "Red"]] as const, (v) => set({ ipodWheelColor: v as MochyOptions["ipodWheelColor"] }))}
        {@render toggle("Tall screen", options.ipodTallScreen, (v) => set({ ipodTallScreen: v }), "Classic 367:486 screen or taller 4:3 canvas")}
        {@render toggle("Drop shadow", options.ipodShadow, (v) => set({ ipodShadow: v }), "Shading around the body")}
      </section>
      <section class="mochy-set__section">
        <h3>iPod pages</h3>
        <p class="mochy-set__note">The click wheel opens Menu, Cover Flow, Lyrics, Songs and Now Playing. A center press plays or selects; the top button toggles the menu back.</p>
      </section>
    {:else if tab === "bedside"}
      <section class="mochy-set__section">
        <h3>Bedside clock</h3>
        {@render selectRow("Clock face", options.bedsideClockFace, [["BIG", "Big"], ["STACKED", "Stacked"], ["ANALOG", "Analog"], ["COVER", "Cover"]] as const, (v) => set({ bedsideClockFace: v as MochyOptions["bedsideClockFace"] }))}
        {@render selectRow("Night tint", options.bedsideNightTint, [["OFF", "Off"], ["ORANGE", "Orange"], ["COVER", "Cover"]] as const, (v) => set({ bedsideNightTint: v as MochyOptions["bedsideNightTint"] }))}
        {@render toggle("Screen saver", options.bedsideScreenSaver, (v) => set({ bedsideScreenSaver: v }), "Dim into the drifting rest state")}
        {@render toggle("Keep awake", options.bedsideKeepAwake, (v) => set({ bedsideKeepAwake: v }))}
        {@render toggle("Lock screen", options.bedsideLockScreen, (v) => set({ bedsideLockScreen: v }))}
      </section>
      <section class="mochy-set__section">
        <h3>Bedside Tiles</h3>
        {@render rangeRow("Music tile page", options.bedsideMusicTilePage, 0, 1, 1, (v) => (v === 0 ? "Cover" : "Card"), (v) => set({ bedsideMusicTilePage: v }))}
        {@render rangeRow("Info tile page", options.bedsideInfoTilePage, 0, 4, 1, (v) => ["Lyrics", "Stacked clock", "Dial", "Clock + bars", "Dial + bars"][v] ?? String(v), (v) => set({ bedsideInfoTilePage: v }))}
      </section>
    {:else}
      <section class="mochy-set__section">
        <h3>System & lock screen</h3>
        {@render selectRow("Lock screen style", options.lockScreenStyle, [["OFF", "Off"], ["FLAGSHIP", "Flagship"], ["TURNTABLE", "Turntable"], ["MODULE", "Module"]] as const, (v) => set({ lockScreenStyle: v as MochyOptions["lockScreenStyle"] }))}
        {@render toggle("Lock screen flagship controls", options.lockScreenFlagshipControls, (v) => set({ lockScreenFlagshipControls: v }))}
        {@render toggle("Lock screen always on", options.lockScreenAlwaysOn, (v) => set({ lockScreenAlwaysOn: v }))}
        {@render toggle("Status bar", options.statusBar, (v) => set({ statusBar: v }))}
        {@render toggle("Navigation bar", options.navBar, (v) => set({ navBar: v }))}
        {@render selectRow("Mini player background", options.miniPlayerBackground, [["FLAGSHIP", "Flagship"], ["SOLID", "Solid"], ["GLASS", "Glass"], ["PURE_BLACK", "Pure black"]] as const, (v) => set({ miniPlayerBackground: v as MochyOptions["miniPlayerBackground"] }))}
      </section>
      <section class="mochy-set__section">
        <h3>Video mode</h3>
        {@render selectRow("Return style", options.videoModeReturnStyle, [["STAY", "Stay"], ["RETURN_TO_PLAYER", "Return to player"], ["RETURN_TO_VIDEO_LIST", "Return to video list"]] as const, (v) => set({ videoModeReturnStyle: v as MochyOptions["videoModeReturnStyle"] }))}
        {@render toggle("Play whole video", options.videoModeWholeVideo, (v) => set({ videoModeWholeVideo: v }))}
      </section>
      <section class="mochy-set__section">
        <h3>Module skins</h3>
        <p class="mochy-set__note">{options.moduleSkins?.length ?? 0} custom skin(s) saved. Pick MODULE and open the editor from the player toolbar to add blocks, panels, flow lyrics, visualizers and queue modules.</p>
        {@render toggle("Open module editor", options.moduleEditorOpen, (v) => set({ moduleEditorOpen: v }))}
      </section>
      <section class="mochy-set__section">
        <h3>About</h3>
        <p class="mochy-set__note">{MOCHY_ATTRIBUTION}</p>
      </section>
    {/if}
  </div>
</div>
