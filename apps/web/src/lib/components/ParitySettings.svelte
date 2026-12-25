<script lang="ts">
  import {
    getOutputDevices,
    getAudioPipeline,
    negotiateAudioOutput,
    getLyricsProviders,
    exportBackup,
    exportSettingsOnly,
    importBackup,
    importSettingsOnly,
    getScrobbleOutbox,
    flushScrobbleOutbox,
    clearScrobbleOutbox,
    getSourceRegistry,
    getEffectiveProxy,
    validateAddon,
    buildDiscordPresence,
    type AddonSource,
    type OutputDeviceInfo,
    type PipelineSnapshot,
    type NegotiatedOutput,
    type LyricsProviderInfo,
    type ScrobbleEntry,
    type SourceEntry,
    type ProxyConfig,
  } from "../api.ts";
  import { saveSetting, saveSettingsBatch, settingsStore, syncSettings } from "../settings.svelte.ts";
  import { audioDspCapabilities } from "../player.ts";
  import { dropdownState, toggleDropdown } from "../settingDropdown.svelte.ts";
  import Icon from "./Icon.svelte";
  import FluidSwitch from "./FluidSwitch.svelte";
  import FluidGlassSelect from "./FluidGlassSelect.svelte";
  import FluidGlassButton from "./FluidGlassButton.svelte";
  import FluidGlassActionButton from "./FluidGlassActionButton.svelte";
  import FluidSlider from "./FluidSlider.svelte";

  let { tab, subTab = "" }: { tab: string; subTab?: string } = $props();

  const s = $derived(settingsStore.value);
  const fluidTheme = $derived(settingsStore.value?.theme === "fluid");
  const dspCaps = $derived(audioDspCapabilities());
  let note = $state("");
  let error = $state("");

  const sliderSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  function queueSliderSave(key: string, value: number, min: number, max: number) {
    const next = clampedNumber(value, min, max);
    const pending = sliderSaveTimers.get(key);
    if (pending) clearTimeout(pending);
    sliderSaveTimers.set(key, setTimeout(() => {
      sliderSaveTimers.delete(key);
      void save(key, next);
    }, 110));
  }

  async function save(key: string, value: unknown): Promise<boolean> {
    error = "";
    try {
      if (key === "spatial_width" && Number(value) > 0 && settingsStore.value?.spatial_audio !== true) {
        await saveSettingsBatch([["spatial_width", value], ["spatial_audio", true]]);
      } else {
        await saveSetting(key, value);
      }
      note = "";
      return true;
    } catch (e: any) {
      error = typeof e === "string" ? e : e?.message ?? "Could not save setting.";
      return false;
    }
  }

  function val(key: string, fallback: any): any {
    const value = (s as any)?.[key];
    return value === undefined || value === null ? fallback : value;
  }
  function strVal(key: string): string {
    return String(val(key, ""));
  }
  function numVal(key: string, fallback: number): number {
    const n = Number(val(key, fallback));
    return Number.isFinite(n) ? n : fallback;
  }
  function boolVal(key: string, fallback = false): boolean {
    const value = val(key, fallback);
    return typeof value === "boolean" ? value : !!value;
  }
  function inputValue(e: Event): string {
    return (e.currentTarget as HTMLInputElement | HTMLSelectElement).value;
  }
  function inputNumber(e: Event, fallback = 0): number {
    const n = Number((e.currentTarget as HTMLInputElement).value);
    return Number.isFinite(n) ? n : fallback;
  }
  function clampedNumber(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }

  // --- Audio devices / pipeline ---
  let devices = $state<OutputDeviceInfo[]>([]);
  let devicesLoading = $state(false);
  let pipeline = $state<PipelineSnapshot | null>(null);
  let negotiated = $state<NegotiatedOutput | null>(null);
  let pipelineBusy = $state(false);
  let pipelineError = $state("");

  const deviceOptions = $derived([
    { value: "", label: "System default" },
    ...devices.map((device) => ({
      value: device.id || device.name,
      label: `${device.name}${device.is_usb ? " · USB" : ""} · ${Math.round(device.max_sample_rate / 1000)}kHz`,
    })),
  ]);

  async function refreshDevices() {
    devicesLoading = true;
    pipelineError = "";
    try {
      devices = await getOutputDevices();
    } catch (e: any) {
      pipelineError = typeof e === "string" ? e : e?.message ?? "Could not list output devices.";
    } finally {
      devicesLoading = false;
    }
  }

  async function inspectPipeline() {
    pipelineBusy = true;
    pipelineError = "";
    try {
      pipeline = await getAudioPipeline({ device_id: strVal("output_device") || null });
    } catch (e: any) {
      pipelineError = typeof e === "string" ? e : e?.message ?? "Could not inspect pipeline.";
    } finally {
      pipelineBusy = false;
    }
  }

  async function negotiate() {
    pipelineBusy = true;
    pipelineError = "";
    try {
      negotiated = await negotiateAudioOutput(44100, 16, strVal("output_device") || undefined);
    } catch (e: any) {
      pipelineError = typeof e === "string" ? e : e?.message ?? "Could not negotiate output.";
    } finally {
      pipelineBusy = false;
    }
  }

  const EQ_BANDS = [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000];
  const EQ_PRESETS: { value: string; label: string; gains: number[] }[] = [
    { value: "flat", label: "Flat", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { value: "acoustic", label: "Acoustic", gains: [4, 3, 2, 0, 1, 1, 2, 3, 3, 2] },
    { value: "bass_boost", label: "Bass Boost", gains: [6, 5, 4, 2, 0, -1, -2, -1, 0, 0] },
    { value: "bass_cut", label: "Bass Cut", gains: [-5, -4, -3, -1, 0, 1, 2, 1, 0, 0] },
    { value: "vocal", label: "Vocal", gains: [-2, -1, 0, 2, 4, 4, 3, 1, 0, 0] },
    { value: "treble_boost", label: "Treble Boost", gains: [0, 0, 0, 0, 1, 2, 4, 5, 5, 5] },
    { value: "treble_cut", label: "Treble Cut", gains: [0, 0, 0, 0, -1, -2, -4, -5, -5, -5] },
    { value: "loudness", label: "Loudness", gains: [5, 4, 2, 1, 0, -1, -2, -2, -1, 0] },
    { value: "spoken_word", label: "Spoken Word", gains: [-1, 0, 1, 2, 3, 3, 2, 1, 0, 0] },
    { value: "electronic", label: "Electronic", gains: [4, 3, 1, 0, 1, 2, 3, 4, 5, 5] },
    { value: "rock", label: "Rock", gains: [4, 3, 1, -1, -2, 0, 2, 3, 4, 4] },
    { value: "hip_hop", label: "Hip-Hop", gains: [5, 4, 3, 1, 0, -1, 1, 2, 3, 3] },
    { value: "jazz", label: "Jazz", gains: [3, 2, 1, 2, -1, -1, 0, 2, 3, 4] },
    { value: "classical", label: "Classical", gains: [4, 3, 2, 0, -1, 0, 1, 2, 4, 5] },
    { value: "small_speakers", label: "Small Speakers", gains: [5, 4, 3, 2, 1, 0, -2, -3, -4, -4] },
    { value: "late_night", label: "Late Night", gains: [2, 1, 0, 0, -1, -2, -3, -4, -5, -5] },
    { value: "custom", label: "Custom", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  ];
  const eqPresetOptions = EQ_PRESETS.map(({ value, label }) => ({ value, label }));

  let eqWrite: Promise<void> = Promise.resolve();

  function applyPreset(name: string) {
    const preset = EQ_PRESETS.find((p) => p.value === name);
    if (!preset) return;
    for (const pending of eqBandTimers.values()) clearTimeout(pending);
    eqBandTimers.clear();
    eqDraft = {};
    eqWrite = eqWrite.then(async () => {
      if (settingsStore.value?.eq_enabled !== true && !(await save("eq_enabled", true))) return;
      if (!(await save("eq_preset", preset.value))) return;
      if (preset.value !== "custom" && !(await save("eq_gains", preset.gains.slice()))) return;
      note = `EQ preset: ${preset.label}`;
    });
  }

  function setEqBand(index: number, value: number) {
    const gain = clampedNumber(value, -12, 12);
    eqWrite = eqWrite.then(async () => {
      const next = ((settingsStore.value?.eq_gains as number[] | undefined) ?? EQ_BANDS.map(() => 0)).slice();
      while (next.length < EQ_BANDS.length) next.push(0);
      next[index] = gain;
      if (settingsStore.value?.eq_enabled !== true && !(await save("eq_enabled", true))) return;
      if (settingsStore.value?.eq_preset !== "custom" && !(await save("eq_preset", "custom"))) return;
      await save("eq_gains", next);
    });
  }

  let eqDraft = $state<Record<number, number>>({});
  const eqBandTimers = new Map<number, ReturnType<typeof setTimeout>>();
  function eqGain(index: number): number {
    return eqDraft[index] ?? ((s?.eq_gains as number[] | undefined)?.[index] ?? 0);
  }
  function queueEqBand(index: number, value: number) {
    const gain = clampedNumber(value, -12, 12);
    eqDraft = { ...eqDraft, [index]: gain };
    const pending = eqBandTimers.get(index);
    if (pending) clearTimeout(pending);
    eqBandTimers.set(index, setTimeout(() => {
      eqBandTimers.delete(index);
      setEqBand(index, gain);
    }, 140));
  }

  // --- Lyrics providers ---
  let providerCatalog = $state<LyricsProviderInfo[]>([]);
  let providersError = $state("");

  async function refreshProviders() {
    providersError = "";
    try {
      providerCatalog = await getLyricsProviders();
    } catch (e: any) {
      providersError = typeof e === "string" ? e : e?.message ?? "Could not load lyrics providers.";
    }
  }

  const providerLabel = (id: string) =>
    providerCatalog.find((p) => p.id === id)?.label ?? id.replace(/_/g, " ");

  const orderedProviders = $derived.by(() => {
    const order = (s?.lyrics_source_order as string[] | undefined) ?? [];
    const catalogIds = providerCatalog.map((p) => p.id);
    const catalog = new Set(catalogIds);
    const out: string[] = [];
    const push = (id: string) => {
      if (!out.includes(id)) out.push(id);
    };
    if (catalog.size === 0) {
      for (const id of order) push(id);
      return out;
    }
    for (const id of order) if (catalog.has(id)) push(id);
    for (const id of catalogIds) push(id);
    return out;
  });

  const enabledProviders = $derived.by(() => {
    const known = new Set(orderedProviders);
    const raw = (s?.lyrics_sources as string[] | undefined) ?? null;
    if (raw === null) return new Set(orderedProviders);
    const saved = raw.filter((id) => known.has(id));
    if (saved.length === 0 && raw.length > 0) return new Set(orderedProviders);
    return new Set(saved);
  });

  let providerWrite: Promise<void> = Promise.resolve();

  function toggleLyricsSource(id: string) {
    providerWrite = providerWrite.then(async () => {
      const enabled = new Set(enabledProviders);
      if (enabled.has(id)) enabled.delete(id);
      else enabled.add(id);
      const next = orderedProviders.filter((p) => enabled.has(p));
      await save("lyrics_sources", next);
    });
  }

  function moveProvider(id: string, delta: -1 | 1) {
    providerWrite = providerWrite.then(async () => {
      const order = orderedProviders.slice();
      const index = order.indexOf(id);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= order.length) return;
      [order[index], order[target]] = [order[target], order[index]];
      await save("lyrics_source_order", order);
    });
  }

  // --- Sources / proxy ---
  let sources = $state<SourceEntry[]>([]);
  let proxyPreview = $state<ProxyConfig | null>(null);
  let networkError = $state("");
  let newAddon = $state<AddonSource>({
    id: "",
    label: "",
    base_url: "",
    enabled: true,
    allow_downloads: false,
    check_valid_lossless: false,
    quality: "lossless",
    proxy_mode: "inherit",
    proxy_url: "",
    auth_token: "",
  });

  async function refreshSources() {
    networkError = "";
    try {
      sources = await getSourceRegistry();
    } catch (e: any) {
      networkError = typeof e === "string" ? e : e?.message ?? "Could not load sources.";
    }
  }

  async function checkProxy() {
    networkError = "";
    try {
      proxyPreview = await getEffectiveProxy();
    } catch (e: any) {
      proxyPreview = null;
      networkError = typeof e === "string" ? e : e?.message ?? "Invalid proxy configuration.";
    }
  }

  function updateAddon(index: number, patch: Partial<AddonSource>) {
    const list = ((s?.addon_sources as AddonSource[] | undefined) ?? []).map((addon, i) =>
      i === index ? { ...addon, ...patch } : addon,
    );
    void save("addon_sources", list);
  }

  function removeAddon(index: number) {
    const list = ((s?.addon_sources as AddonSource[] | undefined) ?? []).filter((_, i) => i !== index);
    void save("addon_sources", list);
  }

  async function addAddon() {
    networkError = "";
    const candidate: AddonSource = { ...newAddon, id: newAddon.id.trim(), label: newAddon.label.trim(), base_url: newAddon.base_url.trim() };
    try {
      await validateAddon(candidate);
    } catch (e: any) {
      networkError = typeof e === "string" ? e : e?.message ?? "Invalid addon source.";
      return;
    }
    const list = [...((s?.addon_sources as AddonSource[] | undefined) ?? []), candidate];
    await save("addon_sources", list);
    newAddon = {
      id: "", label: "", base_url: "", enabled: true, allow_downloads: false,
      check_valid_lossless: false, quality: "lossless", proxy_mode: "inherit",
      proxy_url: "", auth_token: "",
    };
    await refreshSources();
  }

  // --- Scrobbling / integrations ---
  let outbox = $state<ScrobbleEntry[]>([]);
  let integrationNote = $state("");
  let integrationError = $state("");
  let outboxBusy = $state(false);

  async function refreshOutbox() {
    integrationError = "";
    try {
      outbox = await getScrobbleOutbox();
    } catch (e: any) {
      integrationError = typeof e === "string" ? e : e?.message ?? "Could not load scrobble outbox.";
    }
  }

  async function flushOutbox() {
    outboxBusy = true;
    integrationError = "";
    try {
      const report = await flushScrobbleOutbox();
      integrationNote = report.results.length
        ? `Flushed ${report.results.length} queued ${report.results.length === 1 ? "entry" : "entries"}; ${report.results.filter((r) => r.ok).length} succeeded.`
        : "Outbox is empty.";
      await refreshOutbox();
    } catch (e: any) {
      integrationError = typeof e === "string" ? e : e?.message ?? "Could not flush outbox.";
    } finally {
      outboxBusy = false;
    }
  }

  async function clearOutbox(provider?: string) {
    outboxBusy = true;
    integrationError = "";
    try {
      await clearScrobbleOutbox(provider ?? null);
      integrationNote = provider ? `Cleared ${provider} entries.` : "Outbox cleared.";
      await refreshOutbox();
    } catch (e: any) {
      integrationError = typeof e === "string" ? e : e?.message ?? "Could not clear outbox.";
    } finally {
      outboxBusy = false;
    }
  }

  async function previewDiscordPresence() {
    integrationError = "";
    try {
      const payload = await buildDiscordPresence({
        artist: "Artist",
        title: "Track",
        album: "Album",
        position_ms: 30_000,
        duration_ms: 200_000,
        audio_quality: "FLAC 24/96",
        paused: false,
      });
      integrationNote = `Discord payload: ${JSON.stringify(payload)}`;
    } catch (e: any) {
      integrationError = typeof e === "string" ? e : e?.message ?? "Could not build Discord presence.";
    }
  }

  // --- Backup / system ---
  let systemNote = $state("");
  let systemError = $state("");
  let importing = $state(false);
  let backupInput = $state<HTMLInputElement | null>(null);
  let settingsInput = $state<HTMLInputElement | null>(null);

  function downloadJson(filename: string, data: unknown) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function doExportBackup() {
    systemError = "";
    try {
      const payload = await exportBackup();
      downloadJson("divine-backup.json", payload);
      systemNote = "Backup exported. Secrets stay on this device.";
    } catch (e: any) {
      systemError = typeof e === "string" ? e : e?.message ?? "Could not export backup.";
      throw e;
    }
  }

  async function doExportSettings() {
    systemError = "";
    try {
      const payload = await exportSettingsOnly();
      downloadJson("divine-settings.json", payload);
      systemNote = "Settings exported.";
    } catch (e: any) {
      systemError = typeof e === "string" ? e : e?.message ?? "Could not export settings.";
      throw e;
    }
  }

  async function handleImport(event: Event, settingsOnly: boolean) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    importing = true;
    systemError = "";
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      const next = settingsOnly
        ? await importSettingsOnly(payload)
        : await importBackup(payload);
      syncSettings(next);
      systemNote = settingsOnly ? "Settings imported." : "Backup imported.";
    } catch (e: any) {
      systemError = typeof e === "string" ? e : e?.message ?? "Could not import file.";
    } finally {
      importing = false;
      input.value = "";
    }
  }

  const fallbackSubTab: Record<string, string> = {
    audio: "output",
    lyrics: "lyrics",
    network: "streaming",
    integrations: "lastfm",
    system: "backup",
  };
  const section = $derived(subTab || fallbackSubTab[tab] || "");
  let devicesRequested = false;
  let providersRequested = false;
  let sourcesRequested = false;
  let outboxRequested = false;

  $effect(() => {
    if (tab === "audio" && section === "output" && !devicesRequested) {
      devicesRequested = true;
      void refreshDevices();
    }
  });
  $effect(() => {
    if (tab === "lyrics" && section === "providers" && !providersRequested) {
      providersRequested = true;
      void refreshProviders();
    }
  });
  $effect(() => {
    if (tab === "network" && (section === "addons" || section === "resolved") && !sourcesRequested) {
      sourcesRequested = true;
      void refreshSources();
    }
  });
  $effect(() => {
    if (tab === "integrations" && section === "outbox" && !outboxRequested) {
      outboxRequested = true;
      void refreshOutbox();
    }
  });

  // --- Snippets ---
  const yesNo = (v: boolean) => (v ? "Enabled" : "Off");

  const bitPerfectModes = [
    { value: "off", label: "Off" },
    { value: "usb_direct", label: "USB Direct" },
    { value: "dap_exclusive", label: "DAP Exclusive" },
    { value: "usb_android", label: "USB (Android)" },
  ];
  const pcmModes = [
    { value: "float_32", label: "32-bit float" },
    { value: "pcm_16", label: "16-bit PCM" },
  ];
  const ratePolicies = [
    { value: "native", label: "Native source rate" },
    { value: "device", label: "Device default rate" },
  ];
  const qualityOptions = [
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
    { value: "lossless", label: "Lossless" },
  ];
  const proxyModes = [
    { value: "inherit", label: "Inherit system proxy" },
    { value: "direct", label: "Direct" },
    { value: "custom", label: "Custom proxy URL" },
  ];
  const proxyProtocols = [
    { value: "http", label: "HTTP" },
    { value: "https", label: "HTTPS" },
    { value: "socks5", label: "SOCKS5" },
  ];
  const discordActivityTypes = [
    { value: "listening", label: "Listening" },
    { value: "playing", label: "Playing" },
    { value: "watching", label: "Watching" },
    { value: "competing", label: "Competing" },
  ];
</script>

{#snippet dropdown(id: string, label: string, current: string, options: { value: string; label: string }[], onPick: (value: string) => void, disabled = false)}
  {@const currentLabel = options.find((option) => option.value === current)?.label ?? current}
  {#if fluidTheme}
    <FluidGlassSelect
      label={label}
      value={current}
      options={options}
      onChange={onPick}
      {disabled}
      width="min(220px, 52vw)"
    />
  {:else}
    <button
      type="button"
      class="field dropdown-trigger"
      aria-haspopup="listbox"
      aria-expanded={dropdownState.current?.id === id}
      aria-label={label}
      disabled={disabled}
      onclick={(event) => {
        toggleDropdown(id, event.currentTarget, { label, current, options, onPick });
      }}
    >
      <span>{currentLabel}</span>
      <Icon name="chevron-down" size={15} strokeWidth={2.4} />
    </button>
  {/if}
{/snippet}

{#snippet toggle(key: string, label: string, hint: string, disabled = false)}
  <div class="row">
    <div class="body">
      <span class="label">{label}</span>
      <span class="hint">{hint}</span>
    </div>
    {#if fluidTheme}
      <FluidSwitch
        checked={boolVal(key)}
        onChange={(next) => void save(key, next)}
        label={label}
        disabled={disabled}
      />
    {:else}
      <button
        type="button"
        class="switch"
        class:on={boolVal(key)}
        role="switch"
        aria-checked={boolVal(key)}
        aria-label={label}
        disabled={disabled}
        onclick={() => save(key, !boolVal(key))}
      >
        <span class="knob"></span>
      </button>
    {/if}
  </div>
{/snippet}

{#snippet selectRow(key: string, label: string, hint: string, options: { value: string; label: string }[], disabled = false)}
  <div class="row">
    <div class="body">
      <span class="label">{label}</span>
      <span class="hint">{hint}</span>
    </div>
    {@render dropdown(`parity-${key}`, label, strVal(key), options, (value) => void save(key, value), disabled)}
  </div>
{/snippet}

{#snippet textRow(key: string, label: string, hint: string, placeholder = "")}
  <div class="row">
    <div class="body">
      <span class="label">{label}</span>
      <span class="hint">{hint}</span>
    </div>
    <input
      type="text"
      class="field text"
      aria-label={label}
      value={strVal(key)}
      {placeholder}
      onchange={(e) => save(key, inputValue(e))}
    />
  </div>
{/snippet}

{#snippet numberRow(key: string, label: string, hint: string, min: number, max: number, step = 1, suffix = "")}
  <div class="row">
    <div class="body">
      <span class="label">{label}</span>
      <span class="hint">{hint}</span>
    </div>
    <input
      type="number"
      class="field number"
      aria-label={label}
      value={numVal(key, min)}
      {min}
      {max}
      {step}
      onchange={(e) => save(key, clampedNumber(inputNumber(e, min), min, max))}
    />
    {#if suffix}<span class="unit">{suffix}</span>{/if}
  </div>
{/snippet}

{#snippet sliderRow(key: string, label: string, hint: string, min: number, max: number, step: number, format: (v: number) => string, disabled = false)}
  <div class="row slider-row">
    <div class="body row">
      <div>
        <span class="label">{label}</span>
        <span class="hint">{hint}</span>
      </div>
      <span class="chip">{format(numVal(key, min))}</span>
    </div>
    {#if fluidTheme}
      <div class="fluid-slider-row parity-fluid-slider">
        <FluidSlider
          value={numVal(key, min)}
          min={min}
          max={max}
          step={step}
          ariaLabel={label}
          {disabled}
          onChange={(value) => queueSliderSave(key, value, min, max)}
        />
      </div>
    {:else}
      <input
        type="range"
        class="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={numVal(key, min)}
        disabled={disabled}
        onchange={(e) => save(key, clampedNumber(inputNumber(e, min), min, max))}
      />
    {/if}
  </div>
{/snippet}

<div class="parity">
  {#if error}
    <div class="banner error" role="alert">{error}</div>
  {/if}
  {#if note}
    <div class="banner" role="status">{note}</div>
  {/if}

  {#if tab === "audio" && !dspCaps.eq && !dspCaps.spatial}
    <div class="banner" role="note">
      {dspCaps.detail || "Equalizer, spatial widening, 8D, and karaoke are unavailable in the current playback backend."}
    </div>
  {/if}

  {#if tab === "audio"}
    {#if section === "output"}
    <section class="settings-group">
      <h3 class="group-title">Output &amp; Bit-Perfect</h3>
      <div class="group">
        {@render selectRow("bit_perfect_mode", "Bit-perfect mode", "Bypass DSP stages and request exclusive direct output.", bitPerfectModes)}
        <div class="row">
          <div class="body">
            <span class="label">Output Device</span>
            <span class="hint">
              {devicesLoading ? "Scanning audio devices…" : `${devices.length} output ${devices.length === 1 ? "device" : "devices"} found`}
            </span>
          </div>
          <div class="row-actions">
            {@render dropdown("parity-output-device", "Output device", strVal("output_device"), deviceOptions, (value) => void save("output_device", value))}
            {#if fluidTheme}
              <FluidGlassButton
                label={devicesLoading ? "Scanning…" : "Refresh"}
                icon="sync"
                iconPosition="start"
                material="clear"
                size="sm"
                className="parity-action-btn"
                onClick={() => void refreshDevices()}
              />
            {:else}
              <button type="button" class="pill-btn" onclick={() => void refreshDevices()}>
                {devicesLoading ? "Scanning…" : "Refresh"}
              </button>
            {/if}
          </div>
        </div>
        {@render selectRow("output_pcm_mode", "Output PCM format", "32-bit float or packed 16-bit PCM.", pcmModes)}
        {@render selectRow("sample_rate_policy", "Sample rate policy", "Follow the source rate or resample to the device rate.", ratePolicies)}
        {@render toggle("prefer_usb_dac", "Prefer USB DAC", "Choose a USB DAC over the system default output when present.")}
        {@render toggle("convert_for_limited_dac", "Convert for limited DAC", "Convert unsupported rates instead of refusing playback.")}
        {@render toggle("usb_allow_fixed_volume", "USB fixed volume", "Allow bit-exact output on DACs with fixed hardware volume.")}
        {@render sliderRow("dac_volume", "DAC volume", "Hardware output level", 0, 100, 1, (v) => `${Math.round(v)}%`)}
        <div class="row">
          <div class="body">
            <span class="label">Pipeline inspector</span>
            <span class="hint">
              {pipeline
                ? pipeline.status_line
                : "Inspect the active source → decoder → DSP → route → output chain."}
            </span>
          </div>
          <div class="row-actions">
            {#if fluidTheme}
              <FluidGlassButton
                label={pipelineBusy ? "Working…" : "Inspect pipeline"}
                material="clear"
                size="sm"
                className="parity-action-btn"
                disabled={pipelineBusy}
                onClick={() => void inspectPipeline()}
              />
              <FluidGlassButton
                label="Negotiate output"
                material="clear"
                size="sm"
                className="parity-action-btn"
                disabled={pipelineBusy}
                onClick={() => void negotiate()}
              />
            {:else}
              <button type="button" class="pill-btn" disabled={pipelineBusy} onclick={() => void inspectPipeline()}>
                {pipelineBusy ? "Working…" : "Inspect pipeline"}
              </button>
              <button type="button" class="pill-btn accent" disabled={pipelineBusy} onclick={() => void negotiate()}>
                Negotiate output
              </button>
            {/if}
          </div>
        </div>
        {#if pipelineError}
          <div class="row"><div class="body"><span class="hint danger-text">{pipelineError}</span></div></div>
        {/if}
        {#if pipeline}
          <div class="row">
            <div class="body">
              <span class="label">{pipeline.bit_exact ? "Bit-exact path" : "Processed path"}</span>
              <span class="hint">
                {pipeline.source_sample_rate} Hz / {pipeline.source_bit_depth}-bit →
                {pipeline.negotiated_sample_rate} Hz / {pipeline.negotiated_bit_depth}-bit
                {pipeline.fallback_reason ? ` · ${pipeline.fallback_reason}` : ""}
              </span>
              <div class="stage-list">
                {#each [pipeline.source, pipeline.decoder, ...pipeline.dsp, pipeline.route, pipeline.output, pipeline.system] as stage (stage.id)}
                  <span class="stage" class:off={stage.status === "bypassed" || stage.status === "off"} class:alter={stage.status === "altering"}>
                    <strong>{stage.label}</strong> · {stage.status}{stage.detail ? ` · ${stage.detail}` : ""}
                  </span>
                {/each}
              </div>
            </div>
          </div>
        {/if}
        {#if negotiated}
          <div class="row">
            <div class="body">
              <span class="label">Negotiated output</span>
              <span class="hint">
                {negotiated.device_name} · {negotiated.sample_rate} Hz · {negotiated.bit_depth}-bit
                {negotiated.sample_format} · {negotiated.pcm_mode}
                {negotiated.bit_exact ? " · bit-exact" : ""}
                {negotiated.fallback_reason ? ` · ${negotiated.fallback_reason}` : ""}
              </span>
            </div>
          </div>
        {/if}
      </div>
    </section>
    {:else if section === "equalizer"}
    <section class="settings-group">
      <h3 class="group-title">Equalizer</h3>
      <div class="group">
        {@render toggle("eq_enabled", "Equalizer", "Apply the 10-band EQ and tone pad to playback.", !dspCaps.eq)}
        {@render selectRow("eq_mode", "EQ mode", "Manual profile or dynamic stage.", [
          { value: "manual", label: "Manual" },
          { value: "dynamic", label: "Dynamic" },
        ], !dspCaps.eq)}
        <div class="row">
          <div class="body">
            <span class="label">EQ preset</span>
            <span class="hint">Load a 10-band profile into the equalizer.</span>
          </div>
          {@render dropdown("parity-eq-preset", "EQ preset", strVal("eq_preset") || "flat", eqPresetOptions, (value) => applyPreset(value), !dspCaps.eq)}
        </div>
        {#if fluidTheme}
          <div class="eq-fluid-grid" role="group" aria-label="10-band equalizer">
            {#each EQ_BANDS as band, i (band)}
              {@const gain = eqGain(i)}
              <div class="eq-fluid-band">
                <div class="eq-fluid-head">
                  <span class="eq-fluid-freq">{band >= 1000 ? `${band / 1000}k` : band} Hz</span>
                  <span class="eq-fluid-value">{gain > 0 ? "+" : ""}{gain.toFixed(1)} dB</span>
                </div>
                <div class="fluid-slider-row parity-fluid-slider eq-fluid-slider">
                  <FluidSlider
                    value={gain}
                    min={-12}
                    max={12}
                    step={0.5}
                    size="sm"
                    ariaLabel={`${band} Hz gain`}
                    disabled={!dspCaps.eq}
                    onChange={(value) => queueEqBand(i, value)}
                  />
                </div>
              </div>
            {/each}
          </div>
        {:else}
          <div class="eq-grid" role="group" aria-label="10-band equalizer">
            {#each EQ_BANDS as band, i (band)}
              <div class="eq-band">
                <span class="eq-value">{((s?.eq_gains as number[] | undefined)?.[i] ?? 0) > 0 ? "+" : ""}{((s?.eq_gains as number[] | undefined)?.[i] ?? 0)} dB</span>
                <input
                  type="range"
                  class="range vertical"
                  aria-label={`${band} Hz gain`}
                  min="-12"
                  max="12"
                  step="0.5"
                  value={(s?.eq_gains as number[] | undefined)?.[i] ?? 0}
                  disabled={!dspCaps.eq}
                  onchange={(e) => setEqBand(i, inputNumber(e, 0))}
                />
                <span class="eq-freq">{band >= 1000 ? `${band / 1000}k` : band}</span>
              </div>
            {/each}
          </div>
        {/if}
        {@render sliderRow("tone_pad_x", "Tone pad · tilt", "Low ↔ high frequency tilt", -5, 5, 0.1, (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`, !dspCaps.eq)}
        {@render sliderRow("tone_pad_y", "Tone pad · mid", "Midrange emphasis", -5, 5, 0.1, (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`, !dspCaps.eq)}
        {@render selectRow("tone_pad_bandwidth", "Tone pad width", "Broad tilt or focused midrange curve.", [
          { value: "broad", label: "Broad" },
          { value: "focused", label: "Focused" },
        ], !dspCaps.eq)}
        {@render sliderRow("balance", "Channel balance", "Left ↔ right", -1, 1, 0.05, (v) => `${v > 0 ? "R" : v < 0 ? "L" : "C"} ${Math.round(Math.abs(v) * 100)}%`, !dspCaps.spatial)}
      </div>
    </section>
    {:else if section === "processing"}
    <section class="settings-group">
      <h3 class="group-title">Playback Processing</h3>
      <div class="group">
        {@render sliderRow("playback_speed", "Playback speed", "Tape-style rate: tempo and pitch change together (0.85× slowed, 1.15× sped up)", 0.25, 4, 0.05, (v) => `${v.toFixed(2)}×`)}
        {@render toggle("spatial_audio", "Spatial audio", "Widen the stereo field.", !dspCaps.spatial)}
        {@render sliderRow("spatial_width", "Spatial width", "Stereo widening amount", 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`, !dspCaps.spatial)}
        {@render toggle("fx8d", "8D audio", "Rotate the mix left and right around the listener.", !dspCaps.fx8d)}
        {@render toggle("sleep_timer_fade", "Sleep timer fade", "Fade out before the sleep timer pauses playback.")}
        {@render sliderRow("sleep_timer_fade_seconds", "Fade duration", "Sleep timer fade length", 0.5, 30, 0.5, (v) => `${v.toFixed(1)}s`)}
        {@render toggle("auto_play_on_bluetooth", "Auto-play on Bluetooth", "Resume playback when a Bluetooth output connects.")}
        {@render toggle("queue_history", "Queue history", "Keep recently played tracks in queue history.")}
        {@render toggle("swipe_to_play_next", "Swipe to play next", "Swipe a queue row to play it next.")}
        {@render toggle("haptic_feedback", "Haptic feedback", "Vibrate on playback controls where supported.")}
        {@render toggle("stats_for_nerds", "Stats for nerds", "Show codec, bitrate, and buffer details.")}
        {@render toggle("show_total_duration", "Show total duration", "Display queue and playlist total durations.")}
        {@render toggle("autoplay_similar", "Autoplay similar", "Continue with similar tracks when the queue ends.")}
        {@render toggle("dont_repeat_suggestions", "Don't repeat suggestions", "Skip tracks already suggested this session.")}
      </div>
    </section>
    {:else if section === "karaoke"}
    <section class="settings-group">
      <h3 class="group-title">Karaoke</h3>
      <div class="group">
        {@render toggle("karaoke_enabled", "Center vocal reduction", "Attenuate center-panned vocals on stereo tracks.", !dspCaps.karaoke)}
        {@render sliderRow("karaoke_vocals", "Center channel level", "0% removes center-panned vocals; 100% leaves the mix unchanged.", 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`, !dspCaps.karaoke)}
      </div>
    </section>
    {/if}
  {/if}

  {#if tab === "lyrics"}
    {#if section === "lyrics"}
    <section class="settings-group">
      <h3 class="group-title">Lyrics</h3>
      <div class="group">
        {@render toggle("synced_lyrics", "Synced lyrics", "Prefer time-synced lyrics when available.")}
        {@render toggle("lyrics_word_by_word", "Word-by-word lyrics", "Highlight each timed word.")}
        {@render toggle("prioritize_syllable_sync", "Prioritize syllable sync", "Prefer syllable or word-timed providers over line-timed sources.")}
        {@render toggle("lyrics_blur", "Lyrics blur", "Blur upcoming lyric lines.")}
        {@render toggle("lyrics_share_logo", "Lyrics share logo", "Include the Divine mark on shared lyric cards.")}
        {@render toggle("background_vocals", "Background vocals", "Show background vocal lines alongside lead lines.")}
        {@render toggle("embedded_lyrics", "Embedded lyrics", "Prefer lyrics embedded in local track tags.")}
        {@render sliderRow("lyrics_offset_ms", "Global lyric offset", "Shifts every song's lyric timing", -10000, 10000, 50, (v) => `${v > 0 ? "+" : ""}${(v / 1000).toFixed(2)}s`)}
        {@render textRow("lyrics_translation_language", "Translation language", "Language code for translated lyrics (empty to disable).", "e.g. es, ja")}
      </div>
    </section>
    {:else if section === "providers"}
    <section class="settings-group">
      <h3 class="group-title">Lyrics Providers</h3>
      <div class="group">
        <div class="row">
          <div class="body">
            <span class="label">Provider order</span>
            <span class="hint">Enabled providers are tried in this order. Syllable-sync preference can promote word-timed results.</span>
          </div>
          {#if fluidTheme}
            <FluidGlassButton label="Refresh" icon="sync" iconPosition="start" material="clear" size="sm" className="parity-action-btn" onClick={() => void refreshProviders()} />
          {:else}
            <button type="button" class="pill-btn" onclick={() => void refreshProviders()}>Refresh</button>
          {/if}
        </div>
        {#if providersError}
          <div class="row"><div class="body"><span class="hint danger-text">{providersError}</span></div></div>
        {/if}
        {#each orderedProviders as id, i (id)}
          {@const enabled = enabledProviders.has(id)}
          {@const info = providerCatalog.find((p) => p.id === id)}
          <div class="row">
            <div class="body">
              <span class="label">{providerLabel(id)}</span>
              <span class="hint">
                {id}{info ? ` · ${info.word_sync ? "word/syllable timing" : "line timing"}` : " · configuration entry"}
              </span>
            </div>
            <div class="row-actions">
              {#if fluidTheme}
                <FluidGlassButton label="↑" material="clear" size="sm" className="parity-fluid-icon" disabled={i === 0} ariaLabel={`Move ${id} up`} onClick={() => moveProvider(id, -1)} />
                <FluidGlassButton label="↓" material="clear" size="sm" className="parity-fluid-icon" disabled={i === orderedProviders.length - 1} ariaLabel={`Move ${id} down`} onClick={() => moveProvider(id, 1)} />
              {:else}
                <button type="button" class="pill-btn" disabled={i === 0} onclick={() => moveProvider(id, -1)} aria-label={`Move ${id} up`}>↑</button>
                <button type="button" class="pill-btn" disabled={i === orderedProviders.length - 1} onclick={() => moveProvider(id, 1)} aria-label={`Move ${id} down`}>↓</button>
              {/if}
              {#if fluidTheme}
                <FluidSwitch
                  checked={enabled}
                  onChange={() => toggleLyricsSource(id)}
                  label={`Enable ${id}`}
                />
              {:else}
                <button
                  type="button"
                  class="switch"
                  class:on={enabled}
                  role="switch"
                  aria-checked={enabled}
                  aria-label={`Enable ${id}`}
                  onclick={() => toggleLyricsSource(id)}
                >
                  <span class="knob"></span>
                </button>
              {/if}
            </div>
          </div>
        {/each}
      </div>
    </section>
    {/if}
  {/if}

  {#if tab === "network"}
    {#if section === "streaming"}
    <section class="settings-group">
      <h3 class="group-title">Streaming</h3>
      <div class="group">
        {@render selectRow("stream_quality_wifi", "Wi-Fi quality", "Preferred stream quality on Wi-Fi.", qualityOptions)}
        {@render toggle("monochrome_streaming", "Monochrome streaming", "Match streaming songs through Monochrome for lossless FLAC when available, falling back to the original source.")}
        {@render toggle("youtube_premium_audio", "YouTube Premium audio", "Request higher-bitrate streams when available.")}
        {@render toggle("jiosaavn_enabled", "JioSaavn", "Enable JioSaavn as a search and playback source.")}
        {@render toggle("youtube_music_enabled", "YouTube Music", "Enable YouTube Music as a source.")}
      </div>
    </section>
    {:else if section === "proxy"}
    <section class="settings-group">
      <h3 class="group-title">Proxy</h3>
      <div class="group">
        {@render toggle("proxy_enabled", "Use proxy", "Route network requests through a proxy.")}
        {@render selectRow("proxy_protocol", "Proxy protocol", "Proxy transport.", proxyProtocols)}
        {@render textRow("proxy_host", "Proxy host", "Hostname or IP address.", "127.0.0.1")}
        {@render numberRow("proxy_port", "Proxy port", "TCP port.", 0, 65535, 1)}
        {@render textRow("proxy_username", "Proxy username", "Optional basic-auth username.")}
        {@render textRow("proxy_password", "Proxy password", "Stored locally and excluded from backups.")}
        <div class="row">
          <div class="body">
            <span class="label">Proxy preview</span>
            <span class="hint">{proxyPreview ? proxyPreview.url : "Check that the current proxy configuration is valid."}</span>
          </div>
          {#if fluidTheme}
            <FluidGlassButton label="Validate" material="clear" size="sm" className="parity-action-btn" onClick={() => void checkProxy()} />
          {:else}
            <button type="button" class="pill-btn" onclick={() => void checkProxy()}>Validate</button>
          {/if}
        </div>
      </div>
    </section>
    {:else if section === "remote"}
    <section class="settings-group">
      <h3 class="group-title">Remote Libraries</h3>
      <div class="group">
        {@render textRow("webdav_url", "WebDAV URL", "Base URL of your WebDAV music folder.", "https://dav.example.com/music")}
        {@render textRow("smb_host", "SMB host", "File server address.", "192.168.1.10")}
        {@render textRow("smb_share", "SMB share", "Share name.")}
        {@render textRow("smb_path", "SMB path", "Optional subfolder inside the share.")}
      </div>
    </section>
    {:else if section === "addons"}
    <section class="settings-group">
      <h3 class="group-title">Addon Sources</h3>
      <div class="group">
        {#if networkError}
          <div class="row"><div class="body"><span class="hint danger-text">{networkError}</span></div></div>
        {/if}
        {#if ((s?.addon_sources as AddonSource[] | undefined) ?? []).length === 0}
          <div class="row"><div class="body"><span class="hint">No addon sources configured.</span></div></div>
        {/if}
        {#each (s?.addon_sources as AddonSource[] | undefined) ?? [] as addon, i (addon.id + i)}
          <div class="row addon-row">
            <div class="body">
              <span class="label">{addon.label || addon.id || "Addon"}</span>
              <span class="hint">{addon.base_url}</span>
              <div class="addon-fields">
                <input class="field text" aria-label="Addon id" value={addon.id} placeholder="id" onchange={(e) => updateAddon(i, { id: inputValue(e) })} />
                <input class="field text" aria-label="Addon label" value={addon.label} placeholder="Label" onchange={(e) => updateAddon(i, { label: inputValue(e) })} />
                <input class="field text" aria-label="Addon base URL" value={addon.base_url} placeholder="https://…" onchange={(e) => updateAddon(i, { base_url: inputValue(e) })} />
                {@render dropdown(`addon-quality-${i}`, "Addon quality", addon.quality, qualityOptions, (value) => updateAddon(i, { quality: value }))}
                {@render dropdown(`addon-proxy-${i}`, "Addon proxy mode", addon.proxy_mode, proxyModes, (value) => updateAddon(i, { proxy_mode: value }))}
                {#if addon.proxy_mode === "custom"}
                  <input class="field text" aria-label="Addon proxy URL" value={addon.proxy_url} placeholder="socks5://127.0.0.1:1080" onchange={(e) => updateAddon(i, { proxy_url: inputValue(e) })} />
                {/if}
              </div>
            </div>
            <div class="row-actions">
              {#if fluidTheme}
                <FluidSwitch
                  checked={addon.enabled}
                  onChange={(next) => updateAddon(i, { enabled: next })}
                  label={`Enable ${addon.id}`}
                />
              {:else}
                <button type="button" class="switch" class:on={addon.enabled} role="switch" aria-checked={addon.enabled} aria-label={`Enable ${addon.id}`} onclick={() => updateAddon(i, { enabled: !addon.enabled })}>
                  <span class="knob"></span>
                </button>
              {/if}
              {#if fluidTheme}
                <FluidGlassButton label="Remove" material="clear" size="sm" className="parity-action-btn" onClick={() => removeAddon(i)} />
              {:else}
                <button type="button" class="pill-btn danger" onclick={() => removeAddon(i)}>Remove</button>
              {/if}
            </div>
          </div>
        {/each}
        <div class="row addon-row">
          <div class="body">
            <span class="label">Add source</span>
            <div class="addon-fields">
              <input class="field text" aria-label="New addon id" placeholder="id" bind:value={newAddon.id} />
              <input class="field text" aria-label="New addon label" placeholder="Label" bind:value={newAddon.label} />
              <input class="field text" aria-label="New addon base URL" placeholder="https://…" bind:value={newAddon.base_url} />
              {@render dropdown("new-addon-quality", "New addon quality", newAddon.quality, qualityOptions, (value) => { newAddon.quality = value; })}
            </div>
          </div>
          {#if fluidTheme}
            <FluidGlassButton label="Add" material="clear" size="sm" className="parity-action-btn" onClick={() => void addAddon()} />
          {:else}
            <button type="button" class="pill-btn accent" onclick={() => void addAddon()}>Add</button>
          {/if}
        </div>
      </div>
    </section>
    {:else if section === "resolved"}
    <section class="settings-group">
      <h3 class="group-title">Resolved Sources</h3>
      <div class="group">
        <div class="row">
          <div class="body">
            <span class="label">Source registry</span>
            <span class="hint">{sources.length} configured sources</span>
          </div>
          {#if fluidTheme}
            <FluidGlassButton label="Refresh" icon="sync" iconPosition="start" material="clear" size="sm" className="parity-action-btn" onClick={() => void refreshSources()} />
          {:else}
            <button type="button" class="pill-btn" onclick={() => void refreshSources()}>Refresh</button>
          {/if}
        </div>
        {#each sources as source (source.id)}
          <div class="row">
            <div class="body">
              <span class="label">{source.label}</span>
              <span class="hint">{source.kind} · {source.quality} · {source.base_url}</span>
            </div>
            <span class="chip">{source.enabled ? "Enabled" : "Off"}</span>
          </div>
        {/each}
      </div>
    </section>
    {/if}
  {/if}

  {#if tab === "integrations"}
    {#if section === "lastfm"}
    <section class="settings-group">
      <h3 class="group-title">Last.fm &amp; Libre.fm</h3>
      <div class="group">
        {@render toggle("lastfm_enabled", "Last.fm", "Enable scrobbling to Last.fm or a compatible API endpoint.")}
        {@render toggle("lastfm_scrobble_enabled", "Scrobble tracks", "Send completed listens to Last.fm.")}
        {@render toggle("lastfm_now_playing", "Now playing", "Update now-playing status when a track starts.")}
        {@render toggle("lastfm_primary_artist_only", "Primary artist only", "Strip featured artists before submitting.")}
        {@render textRow("lastfm_api_key", "API key", "Last.fm application API key.")}
        {@render textRow("lastfm_api_secret", "API secret", "Used to sign API requests; excluded from backups.")}
        {@render textRow("lastfm_session_key", "Session key", "Authorized session key; excluded from backups.")}
        {@render textRow("lastfm_endpoint", "API endpoint", "Defaults to ws.audioscrobbler.com; use https://libre.fm/2.0/ for Libre.fm.", "https://ws.audioscrobbler.com/2.0/")}
      </div>
    </section>
    {:else if section === "listenbrainz"}
    <section class="settings-group">
      <h3 class="group-title">ListenBrainz</h3>
      <div class="group">
        {@render toggle("listenbrainz_enabled", "ListenBrainz", "Submit listens to ListenBrainz.")}
        {@render toggle("listenbrainz_primary_artist_only", "Primary artist only", "Strip featured artists before submitting.")}
        {@render textRow("listenbrainz_token", "User token", "ListenBrainz user token; excluded from backups.")}
      </div>
    </section>
    {:else if section === "resonance"}
    <section class="settings-group">
      <h3 class="group-title">Resonance</h3>
      <div class="group">
        {@render toggle("resonance_enabled", "Resonance", "Submit listens to a Resonance server.")}
        {@render toggle("resonance_primary_artist_only", "Primary artist only", "Strip featured artists before submitting.")}
        {@render textRow("resonance_server", "Server", "Base URL of the Resonance instance.", "https://resonance.example.com")}
        {@render textRow("resonance_username", "Username", "Resonance account name.")}
        {@render textRow("resonance_api_key", "API key", "Bearer token for the Resonance API; excluded from backups.")}
        {@render sliderRow("resonance_threshold_percent", "Scrobble threshold", "Share of the track required before submitting.", 0, 100, 1, (v) => `${Math.round(v)}%`)}
      </div>
    </section>
    {:else if section === "outbox"}
    <section class="settings-group">
      <h3 class="group-title">Scrobble Rules &amp; Outbox</h3>
      <div class="group">
        {@render numberRow("scrobble_min_duration_sec", "Minimum duration", "Tracks shorter than this are never scrobbled.", 0, 3600, 1, "s")}
        {@render sliderRow("scrobble_delay_percent", "Delay share", "Fraction of the track required before scrobbling.", 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
        {@render numberRow("scrobble_delay_seconds", "Delay cap", "Maximum wait before scrobbling (0 = no cap).", 0, 7200, 1, "s")}
        {#if integrationError}
          <div class="row"><div class="body"><span class="hint danger-text">{integrationError}</span></div></div>
        {/if}
        {#if integrationNote}
          <div class="row"><div class="body"><span class="hint">{integrationNote}</span></div></div>
        {/if}
        <div class="row">
          <div class="body">
            <span class="label">Outbox</span>
            <span class="hint">{outbox.length} queued {outbox.length === 1 ? "entry" : "entries"}</span>
          </div>
          <div class="row-actions">
            {#if fluidTheme}
              <FluidGlassButton label="Reload" icon="sync" iconPosition="start" material="clear" size="sm" className="parity-action-btn" onClick={() => void refreshOutbox()} />
              <FluidGlassButton label={outboxBusy ? "Working…" : "Flush now"} material="clear" size="sm" className="parity-action-btn" disabled={outboxBusy} onClick={() => void flushOutbox()} />
              <FluidGlassButton label="Clear all" material="clear" size="sm" className="parity-action-btn" disabled={outboxBusy} onClick={() => void clearOutbox()} />
            {:else}
              <button type="button" class="pill-btn" onclick={() => void refreshOutbox()}>Reload</button>
              <button type="button" class="pill-btn accent" disabled={outboxBusy} onclick={() => void flushOutbox()}>
                {outboxBusy ? "Working…" : "Flush now"}
              </button>
              <button type="button" class="pill-btn danger" disabled={outboxBusy} onclick={() => void clearOutbox()}>Clear all</button>
            {/if}
          </div>
        </div>
        {#each outbox as entry (entry.id)}
          <div class="row">
            <div class="body">
              <span class="label">{entry.title} — {entry.artist}</span>
              <span class="hint">
                {entry.provider} · {entry.album || "No album"} · attempts {entry.attempts}
                {entry.last_error ? ` · ${entry.last_error}` : ""}
              </span>
            </div>
            {#if fluidTheme}
              <FluidGlassButton label={`Clear ${entry.provider}`} material="clear" size="sm" className="parity-action-btn" onClick={() => void clearOutbox(entry.provider)} />
            {:else}
              <button type="button" class="pill-btn" onclick={() => void clearOutbox(entry.provider)}>Clear {entry.provider}</button>
            {/if}
          </div>
        {/each}
      </div>
    </section>
    {:else if section === "discord"}
    <section class="settings-group">
      <h3 class="group-title">Discord Rich Presence</h3>
      <div class="group">
        {@render selectRow("discord_activity_type", "Activity type", "How the activity is labeled.", discordActivityTypes)}
        {@render textRow("discord_activity_name", "Activity name", "Optional custom activity name.")}
        {@render toggle("discord_use_details", "Use details", "Show track — artist in the details line.")}
        {@render toggle("discord_show_audio_quality", "Show audio quality", "Append codec and bit depth to the state line.")}
        {@render toggle("discord_button1_visible", "Show button 1", "Display the first presence button.")}
        {@render textRow("discord_button1_text", "Button 1 label", "Label for the first presence button.", "Listen")}
        {@render toggle("discord_button2_visible", "Show button 2", "Display the second presence button.")}
        {@render textRow("discord_button2_text", "Button 2 label", "Label for the second presence button.", "Library")}
        <div class="row">
          <div class="body">
            <span class="label">Presence payload preview</span>
            <span class="hint">Build the JSON IPC payload for the current Discord options.</span>
          </div>
          {#if fluidTheme}
            <FluidGlassButton label="Build preview" material="clear" size="sm" className="parity-action-btn" onClick={() => void previewDiscordPresence()} />
          {:else}
            <button type="button" class="pill-btn accent" onclick={() => void previewDiscordPresence()}>Build preview</button>
          {/if}
        </div>
      </div>
    </section>
    {/if}
  {/if}

  {#if tab === "system"}
    {#if section === "backup"}
    <section class="settings-group">
      <h3 class="group-title">Backup &amp; Restore</h3>
      <div class="group">
        {#if systemError}
          <div class="row"><div class="body"><span class="hint danger-text">{systemError}</span></div></div>
        {/if}
        {#if systemNote}
          <div class="row"><div class="body"><span class="hint">{systemNote}</span></div></div>
        {/if}
        <div class="row">
          <div class="body">
            <span class="label">Export backup</span>
            <span class="hint">Settings plus listening stats as JSON. Tokens and passwords are stripped.</span>
          </div>
          {#if fluidTheme}
            <FluidGlassActionButton
              label="Export backup"
              pendingLabel="Exporting"
              successLabel="Exported"
              size="lg"
              material="clear"
              resetAfter={2200}
              className="parity-action-btn"
              onAction={() => doExportBackup()}
            />
          {:else}
            <button type="button" class="pill-btn accent" onclick={() => void doExportBackup()}>Export backup</button>
          {/if}
        </div>
        <div class="row">
          <div class="body">
            <span class="label">Export settings only</span>
            <span class="hint">Settings JSON without stats or secrets.</span>
          </div>
          {#if fluidTheme}
            <FluidGlassActionButton
              label="Export settings"
              pendingLabel="Exporting"
              successLabel="Exported"
              size="lg"
              material="clear"
              resetAfter={2200}
              className="parity-action-btn"
              onAction={() => doExportSettings()}
            />
          {:else}
            <button type="button" class="pill-btn" onclick={() => void doExportSettings()}>Export settings</button>
          {/if}
        </div>
        <div class="row">
          <div class="body">
            <span class="label">Import backup</span>
            <span class="hint">Apply a Divine backup file; local secrets are preserved.</span>
          </div>
          <input bind:this={backupInput} type="file" accept="application/json,.json" hidden aria-label="Import backup file" onchange={(e) => void handleImport(e, false)} />
          {#if fluidTheme}
            <FluidGlassButton
              label={importing ? "Importing…" : "Import backup"}
              icon="upload"
              iconPosition="start"
              size="sm"
              material="clear"
              className="parity-action-btn"
              disabled={importing}
              onClick={() => backupInput?.click()}
            />
          {:else}
            <button type="button" class="pill-btn" disabled={importing} onclick={() => backupInput?.click()}>
              {importing ? "Importing…" : "Import backup"}
            </button>
          {/if}
        </div>
        <div class="row">
          <div class="body">
            <span class="label">Import settings only</span>
            <span class="hint">Apply a settings-only file; local secrets are preserved.</span>
          </div>
          <input bind:this={settingsInput} type="file" accept="application/json,.json" hidden aria-label="Import settings file" onchange={(e) => void handleImport(e, true)} />
          {#if fluidTheme}
            <FluidGlassButton
              label={importing ? "Importing…" : "Import settings"}
              icon="upload"
              iconPosition="start"
              size="sm"
              material="clear"
              className="parity-action-btn"
              disabled={importing}
              onClick={() => settingsInput?.click()}
            />
          {:else}
            <button type="button" class="pill-btn" disabled={importing} onclick={() => settingsInput?.click()}>
              {importing ? "Importing…" : "Import settings"}
            </button>
          {/if}
        </div>
      </div>
    </section>
    {:else if section === "performance"}
    <section class="settings-group">
      <h3 class="group-title">Cache &amp; Performance</h3>
      <div class="group">
        {@render toggle("keep_screen_on", "Keep screen on", "Prevent the screen from sleeping while playing.")}
      </div>
    </section>
    {/if}
  {/if}
</div>

<style>
  .parity {
    display: flex;
    flex-direction: column;
    gap: 22px;
    min-width: 0;
    width: 100%;
  }
  .banner {
    padding: 11px 15px;
    border-radius: 16px;
    border: 1px solid var(--chrome-fill);
    background: var(--surface, #1a1a1a);
    box-shadow: var(--raise-shadow, var(--shadow-up));
    color: var(--text, #f2f2ee);
    font-size: 13.5px;
    line-height: 1.4;
  }
  .banner.error {
    color: var(--accent-red, #ff453a);
    border-color: rgba(255, 69, 58, 0.22);
    background: rgba(255, 69, 58, 0.08);
    box-shadow: none;
  }
  .settings-group {
    display: flex;
    flex-direction: column;
    gap: 9px;
    min-width: 0;
  }
  .group-title {
    display: flex;
    align-items: center;
    gap: 7px;
    margin: 2px 8px 0;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 1.5px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }
  .group-title::before {
    content: "";
    width: 5px;
    height: 5px;
    flex: 0 0 5px;
    border-radius: 50%;
    background: var(--accent-red, #ff453a);
    box-shadow: 0 0 8px rgba(255, 69, 58, 0.55);
  }
  .group {
    padding: 5px;
    border-radius: 22px;
    background:
      linear-gradient(180deg, var(--chrome-fill-soft), var(--chrome-fill-soft) 46%),
      var(--surface, #1a1a1a);
    border: 1px solid var(--chrome-fill);
    box-shadow: var(--card-shadow, var(--shadow-up));
    min-width: 0;
  }
  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px 14px;
    min-height: 62px;
    padding: 12px 14px;
    flex-wrap: wrap;
    min-width: 0;
    border-radius: 15px;
    transition: background-color 160ms ease;
  }
  .row + .row {
    box-shadow: inset 0 1px 0 0 var(--chrome-fill);
  }
  .slider-row {
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
    padding-bottom: 15px;
  }
  .body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .row > .body {
    flex: 1 1 150px;
  }
  .slider-row > .body {
    flex: 0 0 auto;
  }
  .body.row {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 8px 10px;
    flex-wrap: wrap;
  }
  .body.row > div {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .label {
    font-size: 15.5px;
    font-weight: 780;
    line-height: 1.22;
    letter-spacing: -0.012em;
    overflow-wrap: break-word;
  }
  .hint {
    font-size: 12.5px;
    line-height: 1.4;
    color: var(--text-2, #8c8c87);
    overflow-wrap: break-word;
  }
  .danger-text {
    color: var(--accent-red, #ff453a);
  }
  .chip {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 28px;
    padding: 3px 11px;
    border-radius: 999px;
    border: 1px solid var(--chrome-fill-soft);
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font-size: 12.5px;
    font-weight: 800;
    line-height: 1;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .row-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    flex-wrap: wrap;
    margin-left: auto;
  }
  .field {
    flex-shrink: 0;
    min-height: 40px;
    max-width: 100%;
    padding: 0 14px;
    border: 1px solid var(--chrome-fill);
    border-radius: 12px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 13.5px;
    font-weight: 650;
  }
  .field.text {
    min-width: 200px;
    font-weight: 500;
  }
  .field.number {
    width: 112px;
  }
  .dropdown-trigger {
    display: inline-flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 10px 0 14px;
    font-weight: 750;
    white-space: nowrap;
    cursor: pointer;
    transition:
      color 140ms ease,
      border-color 160ms ease,
      transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }
  .dropdown-trigger > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dropdown-trigger :global(svg) {
    flex-shrink: 0;
    color: var(--text-2, #8c8c87);
    transition: transform 200ms cubic-bezier(0.2, 0, 0, 1);
  }
  .dropdown-trigger[aria-expanded="true"] :global(svg) {
    transform: rotate(180deg);
  }
  .dropdown-trigger:active {
    transform: scale(0.97);
  }
  .field:focus-visible,
  .dropdown-trigger:focus-visible,
  .range:focus-visible,
  .pill-btn:focus-visible,
  .switch:focus-visible,
  input[type="file"]:focus-visible {
    outline: 2px solid var(--accent, #f2f2ee);
    outline-offset: 2px;
  }
  .range:focus-visible {
    outline-offset: 4px;
  }
  .unit {
    font-size: 12.5px;
    color: var(--text-2, #8c8c87);
    flex-shrink: 0;
  }
  .switch {
    position: relative;
    width: 56px;
    height: 32px;
    flex: 0 0 56px;
    padding: 0;
    border: none;
    border-radius: 999px;
    background: var(--recessed, #030303);
    box-shadow:
      var(--shadow-dn),
      inset 0 0 0 1px var(--chrome-fill-soft);
    cursor: pointer;
    transition:
      background-color 200ms cubic-bezier(0.23, 1, 0.32, 1),
      box-shadow 200ms ease;
  }
  .switch .knob {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: linear-gradient(180deg, #343434, var(--knob, #242424));
    box-shadow: var(--shadow-knob);
    transition:
      transform 260ms var(--ease-spring, cubic-bezier(0.22, 1, 0.36, 1)),
      background-color 200ms ease,
      box-shadow 200ms ease;
  }
  .switch.on {
    background: var(--accent-red, #ff453a);
    box-shadow:
      inset 0 1px 2px rgba(0, 0, 0, 0.25),
      inset 0 0 0 1px var(--chrome-border-strong),
      0 4px 12px -5px rgba(255, 69, 58, 0.65);
  }
  .switch.on .knob {
    transform: translateX(24px);
    background: linear-gradient(180deg, var(--accent), #e9e9e4);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
  }
  .switch:active .knob {
    transform: scale(0.92);
  }
  .switch.on:active .knob {
    transform: translateX(24px) scale(0.92);
  }
  .pill-btn {
    flex-shrink: 0;
    min-height: 42px;
    padding: 0 18px;
    border: 1px solid var(--chrome-fill);
    border-radius: 999px;
    background:
      linear-gradient(180deg, var(--chrome-fill), var(--chrome-fill-soft)),
      var(--surface, #1a1a1a);
    box-shadow: var(--shadow-knob);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 13.5px;
    font-weight: 750;
    line-height: 1;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      opacity 140ms ease,
      background-color 160ms ease,
      border-color 160ms ease,
      color 160ms ease;
  }
  .pill-btn.accent {
    border-color: var(--chrome-border-strong);
    background:
      linear-gradient(180deg, var(--chrome-border-strong), var(--chrome-fill-soft) 58%),
      var(--accent-red, #ff453a);
    color: var(--on-red);
    box-shadow:
      inset 0 1px 0 var(--chrome-border-strong),
      0 6px 14px -8px rgba(255, 69, 58, 0.7);
  }
  .pill-btn.danger {
    color: var(--accent-red, #ff453a);
  }
  .pill-btn:active:not(:disabled) {
    transform: scale(0.96);
  }
  .pill-btn:disabled {
    opacity: 0.45;
    cursor: default;
    pointer-events: none;
  }
  .range {
    width: 100%;
    height: 24px;
    margin: 4px 0 0;
    padding: 0;
    accent-color: var(--accent-red, #ff453a);
    cursor: pointer;
  }
  .eq-grid {
    display: grid;
    grid-template-columns: repeat(10, minmax(0, 1fr));
    gap: 2px;
    padding: 12px 2px 10px;
    border-radius: 16px;
    background: var(--recessed, #030303);
    box-shadow:
      var(--shadow-dn),
      inset 0 0 0 1px var(--chrome-fill-soft);
    overflow: visible;
    min-width: 0;
  }
  .eq-band {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .eq-band .range.vertical {
    writing-mode: vertical-lr;
    direction: rtl;
    width: min(30px, 100%);
    height: 118px;
    margin: 0;
  }
  .eq-value {
    font-size: clamp(8.5px, 0.78vw, 10.5px);
    font-weight: 700;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
    color: var(--text-2, #8c8c87);
    white-space: nowrap;
  }
  .eq-freq {
    font-size: clamp(9px, 0.8vw, 11px);
    font-weight: 750;
    letter-spacing: -0.02em;
  }
  .stage-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 6px;
  }
  .stage {
    padding: 5px 9px;
    border-radius: 10px;
    border: 1px solid var(--chrome-fill-soft);
    background: var(--recessed, #030303);
    color: var(--text-2, #8c8c87);
    font-size: 11px;
    line-height: 1.3;
  }
  .stage.off {
    opacity: 0.55;
  }
  .stage.alter {
    color: var(--accent-red, #ff453a);
  }
  .addon-row {
    align-items: flex-start;
  }
  .addon-fields {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 8px;
    min-width: 0;
  }
  .addon-fields .field {
    flex: 1 1 160px;
    min-width: 0;
    max-width: 100%;
  }
  input[type="file"] {
    min-width: 0;
    max-width: 100%;
    color: var(--text-2, #8c8c87);
    font: inherit;
    font-size: 12.5px;
  }
  input[type="file"]::file-selector-button {
    min-height: 34px;
    margin-right: 10px;
    padding: 0 13px;
    border: 1px solid var(--chrome-fill);
    border-radius: 999px;
    background:
      linear-gradient(180deg, var(--chrome-fill), var(--chrome-fill-soft)),
      var(--surface, #1a1a1a);
    box-shadow: var(--shadow-knob);
    color: var(--text, #f2f2ee);
    font: inherit;
    font-size: 12px;
    font-weight: 750;
    cursor: pointer;
  }
  @media (hover: hover) and (pointer: fine) {
    .row:hover {
      background: var(--chrome-fill-soft);
    }
    .pill-btn.accent:hover:not(:disabled) {
      border-color: var(--chrome-border-strong);
      background:
        linear-gradient(180deg, var(--chrome-border-strong), var(--chrome-fill-soft) 58%),
        var(--accent-red, #ff453a);
    }
    .pill-btn:not(.accent):not(.danger):hover:not(:disabled) {
      border-color: var(--chrome-fill-stronger);
      color: var(--accent-red, #ff453a);
    }
    .pill-btn.danger:hover:not(:disabled) {
      border-color: rgba(255, 69, 58, 0.28);
      background: rgba(255, 69, 58, 0.12);
    }
    .dropdown-trigger:hover,
    .field:hover {
      border-color: var(--chrome-border-strong);
      color: var(--text, #f2f2ee);
    }
    .dropdown-trigger:hover :global(svg) {
      color: var(--text, #f2f2ee);
    }
  }
  @media (orientation: landscape) and (min-width: 1000px) {
    .parity {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      row-gap: 22px;
      align-items: start;
      grid-column: 1 / -1;
      width: 100%;
    }
    .parity > .banner {
      grid-column: 1 / -1;
    }
    .parity > .settings-group {
      min-width: 0;
    }
    .parity .row {
      min-height: 58px;
      padding: 11px 13px;
      gap: 10px 12px;
    }
    .parity .label {
      font-size: 14.5px;
    }
    .parity .hint {
      font-size: 12px;
    }
  }
  @media (max-width: 999px) {
    .switch::before {
      content: "";
      position: absolute;
      inset: -4px -2px;
    }
    input[type="file"]::file-selector-button {
      min-height: 40px;
    }
  }
  .switch:disabled,
  .dropdown-trigger:disabled,
  .range:disabled,
  .eq-grid input:disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }
  /* Fluid glass controls in settings: thicker, roomier, centered content. */
  .parity :global(.settings-fluid-btn),
  .parity :global(.parity-fluid-btn) {
    min-height: 46px;
    padding-inline: 22px !important;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: -0.01em;
    justify-content: center;
    gap: 8px;
  }
  .parity :global(.settings-action-btn),
  .parity :global(.parity-action-btn) {
    font-size: 14px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .parity :global(.settings-fluid-btn .divine-glass-label),
  .parity :global(.parity-fluid-btn .divine-glass-label) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .parity :global(.settings-fluid-btn svg),
  .parity :global(.parity-fluid-btn svg) {
    width: 17px;
    height: 17px;
  }
  .parity :global(.settings-fluid-icon),
  .parity :global(.parity-fluid-icon) {
    min-height: 40px;
    min-width: 40px;
    padding: 0 !important;
    justify-content: center;
  }
  .parity :global(.settings-fluid-compact) {
    min-height: 36px;
    padding-inline: 14px !important;
    font-size: 13px;
  }
  .parity :global(.si-fluid-close) {
    min-height: 38px;
    min-width: 38px;
    padding: 0 !important;
  }

  .eq-fluid-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
    gap: 10px 22px;
    padding: 12px 14px 8px;
  }
  .eq-fluid-band {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .eq-fluid-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  .eq-fluid-freq {
    font-size: 13px;
    font-weight: 750;
    color: var(--text, #f2f2ee);
  }
  .eq-fluid-value {
    font-size: 12px;
    font-weight: 650;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
  }
  .eq-fluid-slider {
    margin: 0 !important;
  }
  .eq-fluid-slider :global(.fluid-range-slider) {
    max-width: none;
  }
</style>
