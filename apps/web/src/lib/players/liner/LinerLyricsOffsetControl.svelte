<script lang="ts">
  import { onDestroy } from "svelte";
  import LinerIcon from "./LinerIcon.svelte";

  // Port of LyricsProviderIsland offset controls (minus / badge / plus, 26px
  // buttons, badge popover with number field, ms/s unit toggle, reset, and
  // +/-50ms or 100ms stepping).
  let {
    offsetMs = 0,
    onOffsetChange,
  }: {
    offsetMs?: number;
    onOffsetChange?: (offsetMs: number) => void;
  } = $props();

  const LIMIT = 60000;
  let open = $state(false);
  let unit = $state<"ms" | "s">("ms");
  let inputValue = $state(String(offsetMs));
  let inputFocused = false;
  let containerEl = $state<HTMLDivElement | null>(null);

  const clampOffset = (value: number) =>
    Math.max(-LIMIT, Math.min(LIMIT, Math.round(value)));

  function adjust(delta: number) {
    onOffsetChange?.(clampOffset(offsetMs + delta));
  }

  function formatOffsetBadge(ms: number): string {
    if (ms === 0) return "0.0s";
    const sign = ms > 0 ? "+" : "";
    const abs = Math.abs(ms);
    if (abs % 100 === 0) return `${sign}${(ms / 1000).toFixed(1)}s`;
    return `${sign}${(ms / 1000).toFixed(2)}s`;
  }

  function syncInput() {
    if (!inputFocused) inputValue = unit === "ms" ? String(offsetMs) : String(offsetMs / 1000);
  }

  $effect(() => {
    offsetMs;
    unit;
    syncInput();
  });

  function commitInput(raw: string) {
    inputValue = raw;
    const parsed = parseFloat(raw);
    if (Number.isNaN(parsed)) return;
    const target = unit === "ms" ? Math.round(parsed) : Math.round(parsed * 1000);
    if (target >= -LIMIT && target <= LIMIT) onOffsetChange?.(target);
  }

  function handleKey(event: KeyboardEvent) {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      adjust(unit === "ms" ? 50 : 100);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      adjust(unit === "ms" ? -50 : -100);
    } else if (event.key === "Enter") {
      (event.target as HTMLInputElement).blur();
    }
  }

  function onDocMouseDown(event: MouseEvent) {
    if (!containerEl) return;
    if (!containerEl.contains(event.target as Node)) open = false;
  }
  function onDocKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") open = false;
  }

  $effect(() => {
    if (!open) return;
    document.addEventListener("mousedown", onDocMouseDown);
    document.addEventListener("keydown", onDocKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocMouseDown);
      document.removeEventListener("keydown", onDocKeyDown);
    };
  });

  onDestroy(() => {
    document.removeEventListener("mousedown", onDocMouseDown);
    document.removeEventListener("keydown", onDocKeyDown);
  });
</script>

<div class="liner-offset" bind:this={containerEl}>
  <div class="liner-offset__row">
    <button
      type="button"
      class="liner-offset__step"
      aria-label="Earlier (-0.1s)"
      title="Earlier (-0.1s)"
      onclick={(event) => {
        event.stopPropagation();
        adjust(-100);
      }}
    >
      <LinerIcon name="minus" size={12} />
    </button>

    <button
      type="button"
      class="liner-offset__badge"
      class:liner-offset__badge--changed={offsetMs !== 0}
      title="Lyrics offset"
      aria-expanded={open}
      onclick={() => (open = !open)}
    >
      <span class="liner-offset__clock" class:liner-offset__clock--changed={offsetMs !== 0}>
        <LinerIcon name="clock" size={12} />
      </span>
      <span>{formatOffsetBadge(offsetMs)}</span>
    </button>

    <button
      type="button"
      class="liner-offset__step"
      aria-label="Later (+0.1s)"
      title="Later (+0.1s)"
      onclick={(event) => {
        event.stopPropagation();
        adjust(100);
      }}
    >
      <LinerIcon name="plus" size={12} />
    </button>
  </div>

  {#if open}
    <div class="liner-offset__popover" role="dialog" aria-label="Lyrics offset">
      <div class="liner-offset__popover-head">
        <div class="liner-offset__popover-title">
          <LinerIcon name="clock" size={14} />
          <span>Lyrics offset</span>
        </div>
        {#if offsetMs !== 0}
          <button
            type="button"
            class="liner-offset__reset"
            onclick={() => onOffsetChange?.(0)}
          >
            <LinerIcon name="refresh" size={11} />
            <span>Reset</span>
          </button>
        {/if}
      </div>

      <div class="liner-offset__editor">
        <button
          type="button"
          class="liner-offset__editor-btn"
          aria-label="Decrease offset"
          onclick={() => adjust(unit === "ms" ? -50 : -100)}
        >
          <LinerIcon name="minus" size={12} />
        </button>

        <input
          class="liner-offset__input"
          type="text"
          inputmode="decimal"
          value={inputValue}
          placeholder="0"
          onfocus={() => (inputFocused = true)}
          onblur={() => {
            inputFocused = false;
            syncInput();
          }}
          oninput={(event) => commitInput((event.currentTarget as HTMLInputElement).value)}
          onkeydown={handleKey}
        />

        <button
          type="button"
          class="liner-offset__editor-btn"
          aria-label="Increase offset"
          onclick={() => adjust(unit === "ms" ? 50 : 100)}
        >
          <LinerIcon name="plus" size={12} />
        </button>

        <div class="liner-offset__unit" role="group" aria-label="Offset unit">
          <button
            type="button"
            class:liner-offset__unit-active={unit === "ms"}
            onclick={() => (unit = "ms")}
          >ms</button>
          <button
            type="button"
            class:liner-offset__unit-active={unit === "s"}
            onclick={() => (unit = "s")}
          >s</button>
        </div>
      </div>
    </div>
  {/if}
</div>
