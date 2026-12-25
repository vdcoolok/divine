<script lang="ts">
  import {
    clearAllLogs,
    formatLogText,
    formatLogTime,
    getLogEntries,
    subscribeLogs,
    type LogEntry,
    type LogLevel,
  } from "../logger.ts";
  import { getPlaybackDiagnostics, type PlaybackDiagnostics } from "../player.ts";
  import Icon from "./Icon.svelte";
  import FluidGlassButton from "./FluidGlassButton.svelte";
  import FluidGlassTabs from "./FluidGlassTabs.svelte";
  import { settingsStore } from "../settings.svelte.ts";

  type LevelFilter = "all" | LogLevel;

  const filters: { id: LevelFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "error", label: "Errors" },
    { id: "warn", label: "Warnings" },
    { id: "info", label: "Info" },
    { id: "debug", label: "Debug" },
  ];

  let entries = $state<LogEntry[]>(getLogEntries());
  let levelFilter = $state<LevelFilter>("all");
  let query = $state("");
  let autoScroll = $state(true);
  let copied = $state("");
  let clearing = $state(false);
  let diagnostics = $state<PlaybackDiagnostics>(getPlaybackDiagnostics());
  let listEl = $state<HTMLDivElement | null>(null);
  const fluidTheme = $derived(settingsStore.value?.theme === "fluid");

  $effect(() => {
    entries = getLogEntries();
    const off = subscribeLogs(() => {
      entries = getLogEntries();
      diagnostics = getPlaybackDiagnostics();
    });
    return () => off();
  });

  const counts = $derived.by(() => {
    const result: Record<LevelFilter, number> = { all: entries.length, error: 0, warn: 0, info: 0, debug: 0 };
    for (const entry of entries) result[entry.level] += 1;
    return result;
  });

  const lastError = $derived.by(() => {
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i].level === "error") return entries[i];
    }
    return null;
  });

  const filtered = $derived.by(() => {
    const needle = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (levelFilter !== "all" && entry.level !== levelFilter) return false;
      if (!needle) return true;
      return `${entry.source} ${entry.message} ${entry.detail ?? ""}`.toLowerCase().includes(needle);
    });
  });

  $effect(() => {
    const count = filtered.length;
    if (!autoScroll || !count || !listEl) return;
    listEl.scrollTop = listEl.scrollHeight;
  });

  function levelLabel(level: LogLevel): string {
    if (level === "debug") return "DBG";
    return level.toUpperCase();
  }

  function diagnosticsText(value: PlaybackDiagnostics): string {
    return [
      `Track: ${value.track}`,
      `Stream: ${value.stream}`,
      `Audio element: ${value.audio}`,
      `Playback: ${value.playback}`,
      `Audio graph: ${value.graph}`,
      `Volume: ${value.volume}`,
      `Codecs: ${value.codecs.join(" · ")}`,
      `Environment: ${value.environment}`,
    ].join("\n");
  }

  async function copyText(text: string, label: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
      } catch {}
      area.remove();
    }
    copied = label;
    setTimeout(() => {
      if (copied === label) copied = "";
    }, 1800);
  }

  async function clearLogs(): Promise<void> {
    clearing = true;
    await clearAllLogs();
    entries = getLogEntries();
    diagnostics = getPlaybackDiagnostics();
    copied = "";
    clearing = false;
  }

  function refreshDiagnostics(): void {
    diagnostics = getPlaybackDiagnostics();
  }
</script>

<div class="logs-view">
  <section class="logs-section">
    <h3 class="group-title">Playback Diagnostics</h3>
    <div class="diag-card">
      {#if lastError}
        <div class="issue-banner" role="alert">
          <div class="issue-head">
            <span class="issue-dot" aria-hidden="true"></span>
            <span class="issue-title">Last issue</span>
            <span class="issue-meta">{lastError.source} · {formatLogTime(lastError.ts)}</span>
          </div>
          <div class="issue-message">{lastError.message}</div>
          {#if lastError.detail}
            <pre class="issue-detail">{lastError.detail}</pre>
          {/if}
        </div>
      {:else}
        <div class="ok-banner">
          <span class="ok-dot" aria-hidden="true"></span>
          <span>No errors captured</span>
        </div>
      {/if}

      <div class="diag-grid">
        <div class="diag-row">
          <span class="diag-key">Track</span>
          <span class="diag-val">{diagnostics.track}</span>
        </div>
        <div class="diag-row">
          <span class="diag-key">Stream</span>
          <span class="diag-val mono">{diagnostics.stream}</span>
        </div>
        <div class="diag-row">
          <span class="diag-key">Audio element</span>
          <span class="diag-val mono">{diagnostics.audio}</span>
        </div>
        <div class="diag-row">
          <span class="diag-key">Playback</span>
          <span class="diag-val mono">{diagnostics.playback}</span>
        </div>
        <div class="diag-row">
          <span class="diag-key">Audio graph</span>
          <span class="diag-val">{diagnostics.graph}</span>
        </div>
        <div class="diag-row">
          <span class="diag-key">Volume</span>
          <span class="diag-val">{diagnostics.volume}</span>
        </div>
        <div class="diag-row">
          <span class="diag-key">Codecs</span>
          <span class="diag-val mono">{diagnostics.codecs.join(" · ")}</span>
        </div>
        <div class="diag-row">
          <span class="diag-key">Environment</span>
          <span class="diag-val mono">{diagnostics.environment}</span>
        </div>
      </div>

      <div class="diag-actions">
        {#if fluidTheme}
          <FluidGlassButton
            label="Refresh"
            icon="sync"
            iconPosition="start"
            material="clear"
            size="sm"
            className="logs-fluid-btn"
            onClick={refreshDiagnostics}
          />
          <FluidGlassButton
            label={copied === "diagnostics" ? "Copied" : "Copy diagnostics"}
            icon={copied === "diagnostics" ? "check" : "copy"}
            iconPosition="start"
            material="clear"
            size="sm"
            className="logs-fluid-btn"
            onClick={() => void copyText(diagnosticsText(diagnostics), "diagnostics")}
          />
        {:else}
          <button class="pill-btn" type="button" onclick={refreshDiagnostics}>
            <Icon name="sync" size={15} />
            Refresh
          </button>
          <button class="pill-btn" type="button" onclick={() => copyText(diagnosticsText(diagnostics), "diagnostics")}>
            <Icon name={copied === "diagnostics" ? "check" : "copy"} size={15} />
            {copied === "diagnostics" ? "Copied" : "Copy diagnostics"}
          </button>
        {/if}
      </div>
    </div>
  </section>

  <section class="logs-section">
    <h3 class="group-title">Captured Logs</h3>
    <div class="logs-card">
      <div class="logs-toolbar">
        <div class="filter-pills" role="group" aria-label="Filter logs by level">
          {#if fluidTheme}
            <FluidGlassTabs
              ariaLabel="Filter logs by level"
              value={levelFilter}
              options={filters.map((filter) => ({ value: filter.id, label: `${filter.label} ${counts[filter.id]}` }))}
              onChange={(value) => (levelFilter = value as LevelFilter)}
              size="sm"
            />
          {:else}
            {#each filters as filter (filter.id)}
              <button
                class="filter-pill"
                class:active={levelFilter === filter.id}
                type="button"
                aria-pressed={levelFilter === filter.id}
                onclick={() => (levelFilter = filter.id)}
              >
                <span class="pill-dot" class:error={filter.id === "error"} class:warn={filter.id === "warn"} aria-hidden="true"></span>
                {filter.label}
                <span class="pill-count">{counts[filter.id]}</span>
              </button>
            {/each}
          {/if}
        </div>

        <label class="search-wrap">
          <Icon name="search" size={15} />
          <input type="search" placeholder="Filter logs by source, message, or detail…" bind:value={query} aria-label="Filter log entries" />
        </label>
      </div>

      <div class="logs-actions">
        {#if fluidTheme}
          <FluidGlassButton
            label={copied === "logs" ? "Copied logs" : "Copy visible"}
            icon={copied === "logs" ? "check" : "copy"}
            iconPosition="start"
            material="clear"
            size="sm"
            className="logs-fluid-btn"
            disabled={filtered.length === 0}
            onClick={() => void copyText(formatLogText(filtered), "logs")}
          />
          <FluidGlassButton
            label="Auto-scroll"
            icon="chevron-down"
            iconPosition="start"
            material={autoScroll ? "tinted" : "clear"}
            size="sm"
            className="logs-fluid-btn"
            aria-pressed={autoScroll}
            onClick={() => (autoScroll = !autoScroll)}
          />
          <FluidGlassButton
            label={clearing ? "Clearing…" : "Clear logs"}
            icon="trash"
            iconPosition="start"
            material="clear"
            size="sm"
            className="logs-fluid-btn"
            disabled={clearing || entries.length === 0}
            onClick={() => void clearLogs()}
          />
        {:else}
          <button
            class="pill-btn"
            type="button"
            disabled={filtered.length === 0}
            onclick={() => copyText(formatLogText(filtered), "logs")}
          >
            <Icon name={copied === "logs" ? "check" : "copy"} size={15} />
            {copied === "logs" ? "Copied logs" : "Copy visible"}
          </button>
          <button
            class="pill-btn"
            class:on={autoScroll}
            type="button"
            aria-pressed={autoScroll}
            onclick={() => (autoScroll = !autoScroll)}
          >
            <Icon name="chevron-down" size={15} />
            Auto-scroll
          </button>
          <button
            class="pill-btn danger"
            type="button"
            disabled={clearing || entries.length === 0}
            onclick={clearLogs}
          >
            <Icon name="trash" size={15} />
            {clearing ? "Clearing…" : "Clear logs"}
          </button>
        {/if}
      </div>

      <div class="log-list" bind:this={listEl} role="log" aria-label="Captured logs" aria-live="polite">
        {#if filtered.length === 0}
          <div class="log-empty">
            <span class="empty-icon"><Icon name="terminal" size={22} /></span>
            <span>
              {entries.length === 0
                ? "Nothing logged yet. Playback and native events appear here."
                : "No log entries match this filter."}
            </span>
          </div>
        {:else}
          {#each filtered as entry (entry.id)}
            <div class="log-row level-{entry.level}">
              <span class="log-time">{formatLogTime(entry.ts)}</span>
              <span class="log-badge level-{entry.level}">{levelLabel(entry.level)}</span>
              <span class="log-source" title={entry.source}>{entry.source}</span>
              <span class="log-message">
                {entry.message}
                {#if entry.detail}
                  <details class="log-detail">
                    <summary>details</summary>
                    <pre>{entry.detail}</pre>
                  </details>
                {/if}
              </span>
            </div>
          {/each}
        {/if}
      </div>
    </div>
  </section>
</div>

<style>
  .logs-view {
    --mono: "JetBrains Mono", "SFMono-Regular", ui-monospace, Menlo, Consolas, monospace;
    display: flex;
    flex-direction: column;
    gap: 8px;
    -webkit-user-select: text;
    user-select: text;
  }

  .logs-section {
    display: flex;
    flex-direction: column;
  }

  .group-title {
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 1.6px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
    margin: 10px 4px 8px;
  }

  .logs-section:first-child .group-title {
    margin-top: 0;
  }

  .diag-card,
  .logs-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border-radius: 18px;
    background: var(--surface, #1a1a1a);
    box-shadow: var(--shadow-up);
    overflow: hidden;
  }

  .issue-banner {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px 13px;
    border-radius: 14px;
    border: 1px solid rgba(255, 69, 58, 0.35);
    background: rgba(255, 69, 58, 0.12);
  }

  .issue-head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .issue-dot {
    flex-shrink: 0;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--accent-red, #ff453a);
    box-shadow: 0 0 10px rgba(255, 69, 58, 0.8);
  }

  .issue-title {
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.9px;
    text-transform: uppercase;
    color: var(--danger-text);
  }

  .issue-meta {
    margin-left: auto;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--text-2, #8c8c87);
  }

  .issue-message {
    font-size: 14px;
    font-weight: 700;
    line-height: 1.35;
    color: var(--text, #f2f2ee);
    word-break: break-word;
  }

  .issue-detail {
    margin: 0;
    max-height: 170px;
    overflow: auto;
    padding: 9px 10px;
    border-radius: 10px;
    background: var(--recessed);
    color: var(--danger-text);
    font-family: var(--mono);
    font-size: 11.5px;
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .ok-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 14px;
    background: var(--chrome-fill-soft);
    color: var(--text-2, #8c8c87);
    font-size: 13px;
    font-weight: 700;
  }

  .ok-dot {
    flex-shrink: 0;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #4ade80;
    box-shadow: 0 0 8px rgba(74, 222, 128, 0.55);
  }

  .diag-grid {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 13px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
  }

  .diag-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 9px 12px;
  }

  .diag-row + .diag-row {
    border-top: 1px solid var(--chrome-fill);
  }

  .diag-key {
    flex: 0 0 110px;
    padding-top: 1px;
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 0.8px;
    text-transform: uppercase;
    color: var(--text-2, #8c8c87);
  }

  .diag-val {
    min-width: 0;
    font-size: 12.5px;
    line-height: 1.4;
    color: var(--text, #f2f2ee);
    text-align: right;
    word-break: break-word;
  }

  .diag-val.mono {
    font-family: var(--mono);
    font-size: 11.5px;
  }

  .diag-actions,
  .logs-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .pill-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 38px;
    padding: 0 13px;
    border: none;
    border-radius: 12px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text, #f2f2ee);
    font-size: 12.5px;
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      color 140ms ease,
      background-color 140ms ease,
      opacity 140ms ease;
  }

  .pill-btn:active {
    transform: scale(0.96);
  }

  .pill-btn:disabled {
    opacity: 0.42;
    cursor: default;
  }

  .pill-btn.danger {
    color: var(--accent-red, #ff453a);
  }

  .pill-btn.on {
    color: var(--accent-red, #ff453a);
    background: rgba(255, 69, 58, 0.1);
    box-shadow: var(--shadow-dn), inset 0 0 0 1px rgba(255, 69, 58, 0.3);
  }

  .logs-toolbar {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .filter-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 4px;
    border-radius: 14px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
  }

  .filter-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 0 10px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--text-2, #8c8c87);
    font-size: 12.5px;
    font-weight: 700;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color 150ms ease,
      color 150ms ease,
      box-shadow 150ms ease,
      transform 120ms cubic-bezier(0.2, 0, 0, 1);
  }

  .filter-pill:active {
    transform: scale(0.96);
  }

  .filter-pill.active {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: var(--shadow-knob);
  }

  .pill-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
    opacity: 0.65;
  }

  .pill-dot.error {
    background: var(--accent-red);
    opacity: 1;
  }

  .pill-dot.warn {
    background: var(--warn-text);
    opacity: 1;
  }

  .filter-pill.active .pill-dot {
    background: currentColor;
    opacity: 0.7;
  }

  .pill-count {
    padding: 1px 6px;
    border-radius: 7px;
    background: var(--chrome-fill);
    font-size: 10.5px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .filter-pill.active .pill-count {
    background: var(--on-accent-fill);
  }

  .search-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 42px;
    padding: 0 12px;
    border-radius: 13px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    color: var(--text-2, #8c8c87);
  }

  .search-wrap input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    color: var(--text, #f2f2ee);
    font-size: 13.5px;
    outline: none;
    -webkit-user-select: text;
    user-select: text;
  }

  .search-wrap input::placeholder {
    color: var(--text-2, #8c8c87);
    opacity: 0.8;
  }

  .log-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-height: 220px;
    max-height: 480px;
    overflow-y: auto;
    padding: 6px;
    border-radius: 13px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn);
    scrollbar-width: thin;
    scrollbar-color: var(--chrome-border-strong) transparent;
  }

  .log-list::-webkit-scrollbar {
    width: 8px;
  }

  .log-list::-webkit-scrollbar-track {
    background: transparent;
  }

  .log-list::-webkit-scrollbar-thumb {
    border-radius: 4px;
    background: var(--chrome-border-strong);
  }

  .log-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 7px 9px;
    border-radius: 9px;
    border-left: 2px solid transparent;
    font-family: var(--mono);
    font-size: 11.5px;
    transition: background-color 120ms ease;
  }

  .log-row.level-error {
    border-left-color: var(--accent-red, #ff453a);
    background: rgba(255, 69, 58, 0.07);
  }

  .log-row.level-warn {
    border-left-color: var(--warn-text);
    background: rgba(255, 176, 32, 0.055);
  }

  .log-row.level-info {
    border-left-color: rgba(168, 199, 250, 0.5);
  }

  .log-row.level-debug {
    opacity: 0.78;
  }

  .log-time {
    flex: 0 0 86px;
    color: var(--text-2, #8c8c87);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .log-badge {
    flex: 0 0 auto;
    min-width: 40px;
    padding: 2px 5px;
    border-radius: 5px;
    font-size: 9.5px;
    font-weight: 800;
    letter-spacing: 0.5px;
    text-align: center;
  }

  .log-badge.level-error {
    color: var(--danger-text);
    background: rgba(255, 69, 58, 0.16);
  }

  .log-badge.level-warn {
    color: var(--warn-text);
    background: rgba(255, 176, 32, 0.15);
  }

  .log-badge.level-info {
    color: var(--info-text);
    background: rgba(168, 199, 250, 0.14);
  }

  .log-badge.level-debug {
    color: var(--text-2, #8c8c87);
    background: var(--chrome-fill);
  }

  .log-source {
    flex: 0 0 auto;
    max-width: 148px;
    overflow: hidden;
    color: var(--text-2, #8c8c87);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .log-message {
    flex: 1;
    min-width: 0;
    color: var(--text, #f2f2ee);
    line-height: 1.42;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .log-detail {
    margin-top: 4px;
  }

  .log-detail summary {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--text-2, #8c8c87);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.6px;
    text-transform: uppercase;
    list-style: none;
    cursor: pointer;
  }

  .log-detail summary::-webkit-details-marker {
    display: none;
  }

  .log-detail summary::before {
    content: "▸";
    font-size: 9px;
  }

  .log-detail[open] summary::before {
    content: "▾";
  }

  .log-detail pre {
    margin: 5px 0 0;
    max-height: 220px;
    overflow: auto;
    padding: 8px 9px;
    border-radius: 8px;
    background: var(--recessed);
    color: var(--text-2, #8c8c87);
    font-family: var(--mono);
    font-size: 10.8px;
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .log-empty {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 200px;
    padding: 20px;
    color: var(--text-2, #8c8c87);
    font-family: inherit;
    font-size: 13px;
    text-align: center;
  }

  .empty-icon {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: var(--chrome-fill-soft);
  }

  .pill-btn:focus-visible,
  .filter-pill:focus-visible,
  .search-wrap:focus-within {
    outline: 2px solid var(--accent, #f2f2ee);
    outline-offset: 2px;
  }

  @media (hover: hover) and (pointer: fine) {
    .pill-btn:not(:disabled):hover {
      color: var(--accent-red, #ff453a);
    }
    .filter-pill:not(.active):hover {
      color: var(--text, #f2f2ee);
      background: var(--chrome-fill);
    }
  }

  @media (max-width: 560px) {
    .diag-row {
      flex-direction: column;
      gap: 3px;
    }
    .diag-key {
      flex: none;
    }
    .diag-val {
      text-align: left;
    }
    .log-row {
      flex-wrap: wrap;
      gap: 5px 7px;
    }
    .log-message {
      flex-basis: 100%;
    }
    .log-source {
      max-width: none;
    }
    .log-list {
      max-height: 420px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .pill-btn,
    .filter-pill,
    .log-row {
      transition: none;
    }
  }
  :global(:root[data-theme="fluid"]) .logs-fluid-btn {
    min-height: 40px;
    padding-inline: 18px !important;
    font-size: 13.5px;
    font-weight: 700;
    gap: 8px;
  }
  :global(:root[data-theme="fluid"]) .logs-fluid-btn svg {
    width: 16px;
    height: 16px;
  }
</style>
