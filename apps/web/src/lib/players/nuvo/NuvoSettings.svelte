<script lang="ts">
  import NuvoIcon from "./NuvoIcon.svelte";
  import {
    PRESETS,
    HIGHLIGHT_MODES,
    HIGHLIGHT_MODE_TEXT,
    CONTROLS_MODES,
    clampBlur,
    clampDim,
    type LookFields,
    type PresetId,
    type PresetMode,
    type HighlightMode,
    type ControlsMode,
  } from "./themes.ts";

  let {
    open = false,
    look,
    appearance,
    highlight,
    controls,
    lyricsScale,
    view = "karaoke",
    onClose,
    onLookChange,
    onAppearanceChange,
    onHighlightChange,
    onControlsChange,
    onLyricsScaleChange,
    onViewChange,
  }: {
    open?: boolean;
    look: LookFields;
    appearance: PresetMode;
    highlight: HighlightMode;
    controls: ControlsMode;
    lyricsScale: number;
    view?: "scene" | "karaoke";
    onClose?: () => void;
    onLookChange?: (patch: Partial<LookFields>) => void;
    onAppearanceChange?: (mode: PresetMode) => void;
    onHighlightChange?: (mode: HighlightMode) => void;
    onControlsChange?: (mode: ControlsMode) => void;
    onLyricsScaleChange?: (scale: number) => void;
    onViewChange?: (view: "scene" | "karaoke") => void;
  } = $props();

  let urlDraft = $state("");
  let fileError = $state("");

  function onFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
      fileError = "Use an image or video file.";
      return;
    }
    fileError = "";
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : null;
      if (result) {
        onLookChange?.({ backgroundImage: result });
        urlDraft = "";
      }
    };
    reader.onerror = () => (fileError = "Could not read that file.");
    reader.readAsDataURL(file);
  }

  function applyUrl() {
    const value = urlDraft.trim();
    if (!value) return;
    if (!/^(https?:\/\/|data:image\/|data:video\/)/.test(value)) {
      fileError = "Use an https image/video URL.";
      return;
    }
    fileError = "";
    onLookChange?.({ backgroundImage: value });
    urlDraft = "";
  }

  function keydown(event: KeyboardEvent) {
    if (open && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose?.();
    }
  }
</script>

<svelte:window onkeydown={keydown} />

{#if open}
  <div class="nv-settingsLayer" role="presentation" onclick={(event) => event.target === event.currentTarget && onClose?.()}>
    <div class="nv-settings" role="dialog" aria-modal="true" aria-label="Player settings">
      <header class="nv-settingsHead">
        <h2>Player settings</h2>
        <button type="button" class="nv-small" aria-label="Close settings" style="width:32px;height:32px" onclick={() => onClose?.()}>
          <NuvoIcon name="close" size={18} />
        </button>
      </header>

      <div class="nv-settingsGroup">
        <h3>Look</h3>
        <div class="nv-presets" role="radiogroup" aria-label="Preset">
          {#each PRESETS as preset}
            <button
              type="button"
              class="nv-preset"
              role="radio"
              aria-checked={look.preset === preset.id}
              data-active={look.preset === preset.id ? "" : undefined}
              onclick={() => onLookChange?.({ preset: preset.id as PresetId })}
            >
              <span class="nv-presetDot" style="background:{preset.tokens[appearance]?.["n-accent"] ?? preset.tokens.dark["n-accent"]}"></span>
              {preset.name}
            </button>
          {/each}
        </div>
        <div class="nv-row">
          <span class="nv-rowLabel">Mode</span>
          <div class="nv-segment" role="radiogroup" aria-label="Mode">
            <button type="button" role="radio" aria-checked={appearance === "light"} data-active={appearance === "light" ? "" : undefined} onclick={() => onAppearanceChange?.("light")}>Light</button>
            <button type="button" role="radio" aria-checked={appearance === "dark"} data-active={appearance === "dark" ? "" : undefined} onclick={() => onAppearanceChange?.("dark")}>Dark</button>
          </div>
        </div>
        <div class="nv-row">
          <span class="nv-rowLabel">View</span>
          <div class="nv-segment" role="radiogroup" aria-label="View">
            <button type="button" role="radio" aria-checked={view === "karaoke"} data-active={view === "karaoke" ? "" : undefined} onclick={() => onViewChange?.("karaoke")}>Karaoke</button>
            <button type="button" role="radio" aria-checked={view === "scene"} data-active={view === "scene" ? "" : undefined} onclick={() => onViewChange?.("scene")}>Scene</button>
          </div>
        </div>
      </div>

      <div class="nv-settingsGroup">
        <h3>Cover</h3>
        <div class="nv-row">
          <span class="nv-rowLabel">Cover glow</span>
          <button type="button" class="nv-switch" role="switch" aria-label="Cover glow" aria-checked={look.coverGlow} data-on={look.coverGlow ? "" : undefined} onclick={() => onLookChange?.({ coverGlow: !look.coverGlow })}></button>
        </div>
        <div class="nv-row">
          <span class="nv-rowLabel">Accent from cover</span>
          <button type="button" class="nv-switch" role="switch" aria-label="Accent from cover" aria-checked={look.accentFromCover} data-on={look.accentFromCover ? "" : undefined} onclick={() => onLookChange?.({ accentFromCover: !look.accentFromCover })}></button>
        </div>
      </div>

      <div class="nv-settingsGroup">
        <h3>Background</h3>
        {#if look.backgroundImage}
          <div class="nv-row">
            <span class="nv-rowLabel" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{look.backgroundImage.startsWith("data:") ? "Local file" : look.backgroundImage}</span>
            <button type="button" class="nv-preset" style="height:30px;padding:0 10px" onclick={() => onLookChange?.({ backgroundImage: null })}>Remove</button>
          </div>
        {:else}
          <p class="nv-settingsNote">Add a photo or video. It stays on this computer and plays behind the player.</p>
        {/if}
        <div class="nv-row">
          <span class="nv-rowLabel">Import</span>
          <input type="file" accept="image/*,video/*" aria-label="Background file" style="max-width:200px;color:var(--n-ink-3);font-size:12px" onchange={onFile} />
        </div>
        <div class="nv-row">
          <span class="nv-rowLabel">Or URL</span>
          <input
            type="url"
            aria-label="Background URL"
            placeholder="https://…"
            bind:value={urlDraft}
            style="flex:1;min-width:80px;height:28px;padding:0 8px;border-radius:8px;border:0;background:var(--n-tint);color:var(--n-ink);font-size:12px"
            onkeydown={(event) => event.key === "Enter" && applyUrl()}
          />
          <button type="button" class="nv-preset" style="height:28px;padding:0 10px" onclick={applyUrl}>Use</button>
        </div>
        {#if fileError}<p class="nv-settingsNote" role="alert">{fileError}</p>{/if}
        <div class="nv-row">
          <span class="nv-rowLabel">Blur · {Math.round(look.backgroundBlur)}px</span>
          <input class="nv-range" type="range" min="0" max="30" step="1" aria-label="Background blur" value={look.backgroundBlur} oninput={(event) => onLookChange?.({ backgroundBlur: clampBlur(Number((event.currentTarget as HTMLInputElement).value)) })} />
        </div>
        <div class="nv-row">
          <span class="nv-rowLabel">Dim · {Math.round(look.backgroundDim)}%</span>
          <input class="nv-range" type="range" min="0" max="80" step="1" aria-label="Background dim" value={look.backgroundDim} oninput={(event) => onLookChange?.({ backgroundDim: clampDim(Number((event.currentTarget as HTMLInputElement).value)) })} />
        </div>
        <div class="nv-row">
          <span class="nv-rowLabel">Fit</span>
          <div class="nv-segment" role="radiogroup" aria-label="Background fit">
            <button type="button" role="radio" aria-checked={look.backgroundFit === "cover"} data-active={look.backgroundFit === "cover" ? "" : undefined} onclick={() => onLookChange?.({ backgroundFit: "cover" })}>Cover</button>
            <button type="button" role="radio" aria-checked={look.backgroundFit === "contain"} data-active={look.backgroundFit === "contain" ? "" : undefined} onclick={() => onLookChange?.({ backgroundFit: "contain" })}>Contain</button>
          </div>
        </div>
      </div>

      <div class="nv-settingsGroup">
        <h3>Lyrics</h3>
        <div class="nv-row">
          <span class="nv-rowLabel">Highlight</span>
          <div class="nv-segment" role="radiogroup" aria-label="Highlight">
            {#each HIGHLIGHT_MODES as mode}
              <button type="button" role="radio" aria-checked={highlight === mode} data-active={highlight === mode ? "" : undefined} title={HIGHLIGHT_MODE_TEXT[mode].hint} onclick={() => onHighlightChange?.(mode)}>
                {HIGHLIGHT_MODE_TEXT[mode].label}
              </button>
            {/each}
          </div>
        </div>
        <div class="nv-row">
          <span class="nv-rowLabel">Lyrics size · {Math.round(lyricsScale * 100)}%</span>
          <input class="nv-range" type="range" min="0.75" max="1.5" step="0.05" aria-label="Lyrics size" value={lyricsScale} oninput={(event) => onLyricsScaleChange?.(Number((event.currentTarget as HTMLInputElement).value))} />
        </div>
        <div class="nv-row">
          <span class="nv-rowLabel">Controls</span>
          <div class="nv-segment" role="radiogroup" aria-label="Controls">
            {#each CONTROLS_MODES as mode}
              <button type="button" role="radio" aria-checked={controls === mode} data-active={controls === mode ? "" : undefined} onclick={() => onControlsChange?.(mode)}>
                {mode === "fade" ? "Fade" : "Always"}
              </button>
            {/each}
          </div>
        </div>
      </div>

    </div>
  </div>
{/if}
