<script lang="ts">
  // Lyrics Maker: editor + tap-sync timing stage.
  // Mirrors Nuvo's src/ui/screens/lyrics/TimingStage.tsx (tap/check, word/line,
  // Space/Enter/Arrows/Backspace/R/P keys, export LRC/TTML, save synced) and
  // src/lyrics/tapSync.ts through the pure helpers in ./helpers.ts.
  import {
    HOLD_MS,
    LEAD_IN_MS,
    detectFormat,
    downloadText,
    endLine,
    firstOpen,
    formatDuration,
    formatStamp,
    isComplete,
    lineTimed,
    nudge,
    safeFilename,
    soundingAt,
    startSync,
    tap,
    timedCount,
    toLrc,
    toPlainText,
    toTtml,
    untap,
    wordsTimed,
    type SyncCursor,
    type SyncLine,
    type SyncUnit,
  } from "./helpers.ts";
  import type { NuvoTrack } from "../types.ts";

  type MakerMode = "edit" | "timing";
  type TimingMode = "tap" | "check";

  let {
    open = false,
    track,
    initialText = "",
    initialMode = "edit",
    positionMs = 0,
    durationMs = 0,
    playing = false,
    onClose,
    onSave,
    onSeek,
    onPlayPause,
  }: {
    open?: boolean;
    track: NuvoTrack;
    initialText?: string;
    initialMode?: "edit" | "timing" | "find";
    positionMs?: number;
    durationMs?: number;
    playing?: boolean;
    onClose?: () => void;
    onSave?: (content: string, info: { format: "lrc" | "plain" | "ttml"; synced: boolean; wordTimed: boolean }) => void;
    onSeek?: (ms: number) => void;
    onPlayPause?: () => void;
  } = $props();

  let mode = $state<MakerMode>("edit");
  let sourceText = $state("");
  let lines = $state<SyncLine[]>([]);
  let unit = $state<SyncUnit>("word");
  let timingMode = $state<TimingMode>("tap");
  let cursor = $state<SyncCursor>({ line: 0, word: 0 });
  let pressed = $state(false);
  let pressedAt: number | null = null;
  let listEl: HTMLOListElement | undefined = $state();
  let fileInput: HTMLInputElement | undefined = $state();
  let errorText = $state("");
  let toast = $state("");
  let outputFormat = $state<"lrc" | "ttml" | "plain">("lrc");
  let speed = $state(1);

  const artist = $derived(track.artist ?? track.artists?.join(", ") ?? "");
  const total = $derived(durationMs > 0 ? durationMs : (track.durationMs ?? 0));
  const clockMs = $derived(Math.max(0, positionMs));
  const format = $derived(detectFormat(sourceText));
  const previewSounding = $derived(mode === "edit" ? null : soundingAt(lines, clockMs));
  const count = $derived(timedCount(lines, unit));
  const finished = $derived(cursor.line >= lines.length);
  const complete = $derived(isComplete(lines));
  const focusLine = $derived(
    mode === "timing" && timingMode === "check"
      ? (previewSounding?.line ?? Math.min(cursor.line, Math.max(0, lines.length - 1)))
      : Math.min(cursor.line, Math.max(0, lines.length - 1)),
  );
  const wordTimedOutput = $derived(lines.length > 0 && lines.every((line) => wordsTimed(line) || line.words.length === 0));

  $effect(() => {
    if (!open) return;
    sourceText = initialText ?? "";
    errorText = "";
    toast = "";
    lines = startSync(sourceText);
    unit = "word";
    timingMode = "tap";
    cursor = firstOpen(lines, "word");
    speed = 1;
    mode = initialMode === "timing" ? "timing" : "edit";
  });

  $effect(() => {
    if (!open || mode !== "timing") return;
    const box = listEl;
    const row = box?.children[focusLine] as HTMLElement | undefined;
    if (!box || !row) return;
    box.style.setProperty("--lead", `${Math.max(0, box.clientHeight / 2 - row.offsetHeight / 2)}px`);
    box.scrollTop = row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2;
  });

  function enterTiming() {
    lines = startSync(sourceText.trim() ? sourceText : toPlainText(lines));
    cursor = firstOpen(lines, unit);
    timingMode = "tap";
    mode = "timing";
    const from = lines[cursor.line]?.atMs ?? lines[cursor.line - 1]?.atMs;
    if (from !== null && from !== undefined) onSeek?.(Math.max(0, from - LEAD_IN_MS));
    requestAnimationFrame(() => listEl?.focus());
  }

  function backToEdit() {
    sourceText = format === "lrc" || lines.some(lineTimed) ? toLrc(lines) : sourceText;
    mode = "edit";
  }

  function press() {
    if (mode !== "timing" || timingMode === "check" || pressedAt !== null) return;
    pressed = true;
    if (!playing) {
      onPlayPause?.();
      pressed = false;
      return;
    }
    const ms = positionMs;
    pressedAt = ms;
    const step = tap(lines, cursor, ms, unit);
    lines = step.lines;
    cursor = step.cursor;
  }

  function release() {
    if (!pressed && pressedAt === null) return;
    pressed = false;
    const from = pressedAt;
    pressedAt = null;
    if (from === null) return;
    const lineDone = cursor.word === 0;
    if (lineDone && positionMs - from >= HOLD_MS) lines = endLine(lines, cursor, positionMs);
  }

  function replay() {
    const at = lines[focusLine]?.atMs ?? lines.slice(0, focusLine).reduce((last, line) => line.atMs ?? last, 0);
    onSeek?.(Math.max(0, at - LEAD_IN_MS));
    if (!playing) onPlayPause?.();
  }

  function selectWord(lineIndex: number, wordIndex: number) {
    cursor = { line: lineIndex, word: wordIndex };
    const line = lines[lineIndex];
    const at = line?.words[wordIndex]?.atMs ?? line?.atMs;
    if (at !== null && at !== undefined) onSeek?.(Math.max(0, at - LEAD_IN_MS));
  }

  function target(): SyncCursor {
    if (timingMode === "check") return cursor;
    const at = lines[cursor.line]?.words[cursor.word]?.atMs ?? null;
    if (at !== null) return cursor;
    if (cursor.word > 0) return { line: cursor.line, word: cursor.word - 1 };
    const line = Math.max(0, cursor.line - 1);
    return { line, word: Math.max(0, (lines[line]?.words.length ?? 1) - 1) };
  }

  function stepLine(direction: -1 | 1) {
    cursor = { line: Math.max(0, Math.min(lines.length - 1, cursor.line + direction)), word: 0 };
  }

  function changeUnit(next: SyncUnit) {
    unit = next;
    cursor = firstOpen(lines, next);
  }

  function onKeydown(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose?.();
      return;
    }
    if (mode !== "timing" || event.ctrlKey || event.metaKey || event.altKey) return;
    const inField = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
    if (inField) return;
    const [small, large] = unit === "word" ? [20, 100] : [100, 1000];
    const by = event.shiftKey ? large : small;
    if (event.code === "Space") {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) press();
      return;
    }
    switch (event.code) {
      case "Enter":
        event.preventDefault();
        lines = endLine(lines, cursor, positionMs);
        break;
      case "ArrowUp":
        event.preventDefault();
        stepLine(-1);
        break;
      case "ArrowDown":
        event.preventDefault();
        stepLine(1);
        break;
      case "ArrowLeft":
        event.preventDefault();
        lines = nudge(lines, target(), -by, unit);
            break;
      case "ArrowRight":
        event.preventDefault();
        lines = nudge(lines, target(), by, unit);
            break;
      case "Backspace": {
        event.preventDefault();
        const undone = untap(lines, cursor, unit);
        lines = undone.lines;
        cursor = undone.cursor;
            break;
      }
      case "KeyR":
        event.preventDefault();
        replay();
        break;
      case "KeyP":
        event.preventDefault();
        onPlayPause?.();
        break;
    }
  }

  function onKeyup(event: KeyboardEvent) {
    if (mode !== "timing" || event.code !== "Space") return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    release();
  }

  function importFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      errorText = "This file is too large to be lyrics";
      input.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      sourceText = typeof reader.result === "string" ? reader.result : "";
      lines = startSync(sourceText);
      errorText = "";
      toast = `Loaded ${file.name}`;
      };
    reader.onerror = () => (errorText = "Couldn't read that file");
    reader.readAsText(file);
    input.value = "";
  }

  function save(which: "edit" | "timing") {
    errorText = "";
    if (which === "timing") {
      if (!complete) {
        errorText = "Time at least one line before saving synced lyrics.";
        return;
      }
      const lrc = toLrc(lines);
      sourceText = lrc;
      onSave?.(lrc, { format: "lrc", synced: true, wordTimed: wordTimedOutput });
      toast = "Saved synced lyrics";
      return;
    }
    const trimmed = sourceText.trim();
    if (!trimmed) {
      errorText = "Add some lyrics first.";
      return;
    }
    const kind = detectFormat(trimmed);
    if (kind === "lrc") {
      const parsed = startSync(trimmed);
      const timed = parsed.filter((line) => line.atMs !== null);
      onSave?.(trimmed, {
        format: "lrc",
        synced: timed.length > 0,
        wordTimed: parsed.some((line) => line.words.some((word) => word.atMs !== null)),
      });
    } else {
      onSave?.(trimmed, { format: "plain", synced: false, wordTimed: false });
    }
    toast = "Saved lyrics";
  }

  function exportAs(kind: "lrc" | "ttml" | "plain") {
    const base = safeFilename(track.title, kind === "plain" ? "txt" : kind);
    if (kind === "lrc") {
      const content = mode === "timing" ? toLrc(lines) : format === "lrc" ? sourceText : toLrc(lines);
      downloadText(base, content, "text/plain;charset=utf-8");
    } else if (kind === "ttml") {
      downloadText(base, toTtml(lines, total), "application/ttml+xml;charset=utf-8");
    } else {
      downloadText(base, mode === "timing" ? toPlainText(lines) : sourceText, "text/plain;charset=utf-8");
    }
    toast = `Exported ${kind.toUpperCase()}`;
  }

  function seekFromBar(event: PointerEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    if (total <= 0) return;
    onSeek?.(Math.max(0, Math.min(total, ((event.clientX - box.left) / Math.max(1, box.width)) * total)));
  }

  function formatSpeedLabel(value: number) {
    return `${value}×`;
  }
</script>

<svelte:window onkeydown={onKeydown} onkeyup={onKeyup} />

{#if open}
  <div class="nlm-layer" role="presentation" onclick={(event) => event.target === event.currentTarget && onClose?.()}>
    <section class="nlm-panel" role="dialog" aria-modal="true" aria-label="Lyrics maker">
      <header class="nlm-head">
        <div class="nlm-names">
          <h2>{track.title}</h2>
          <p>{artist}</p>
        </div>
        <div class="nlm-segment" role="tablist" aria-label="Lyrics tool">
          <button type="button" role="tab" aria-selected={mode === "edit"} data-active={mode === "edit" ? "" : undefined} onclick={() => (mode = "edit")}>Write</button>
          <button type="button" role="tab" aria-selected={mode === "timing"} data-active={mode === "timing" ? "" : undefined} onclick={enterTiming}>Set timing</button>
        </div>
        <button type="button" class="nlm-iconBtn" aria-label="Close" onclick={() => onClose?.()}>✕</button>
      </header>

      {#if mode === "edit"}
        <div class="nlm-edit">
          <div class="nlm-status">
            <span class="nlm-dot" data-kind={format}></span>
            <span>{format === "lrc" ? "Timed lyrics detected (LRC)" : "Plain text: lines have no timing"}</span>
            <span class="nlm-spacer"></span>
            <button type="button" class="nlm-chip" onclick={() => fileInput?.click()}>Load an .lrc file</button>
            <input bind:this={fileInput} type="file" accept=".lrc,.txt,.ttml,.xml,text/plain,application/xml,text/xml" hidden onchange={importFile} />
          </div>
          <textarea
            class="nlm-textarea"
            aria-label="Lyrics text"
            placeholder="Paste the lyrics here&#10;&#10;[00:12.00] First line&#10;[00:18.40] Second line"
            spellcheck="false"
            bind:value={sourceText}
            oninput={() => {
                        lines = startSync(sourceText);
            }}
          ></textarea>
          <div class="nlm-preview">
            <h3>Preview</h3>
            {#if lines.length === 0}
              <p class="nlm-empty">Lines appear here as you type. Add [mm:ss.xx] stamps or use Set timing to tap them along with the song.</p>
            {:else}
              <div class="nlm-previewLines">
                {#each lines as line, index (index)}
                  <p data-timed={line.atMs !== null ? "" : undefined}>
                    {#if line.atMs !== null}<em>{formatStamp(line.atMs).slice(1, -1)}</em>{/if}
                    <span>{line.text || "—"}</span>
                  </p>
                {/each}
              </div>
            {/if}
          </div>
        </div>
        <footer class="nlm-foot">
          {#if errorText}<p class="nlm-err" role="alert">{errorText}</p>{/if}
          {#if toast && !errorText}<p class="nlm-toast">{toast}</p>{/if}
          <span class="nlm-count">{lines.length} lines{sourceText.trim() ? ` · ${sourceText.trim().split(/\\r?\\n/).length} rows` : ""}</span>
          <button type="button" class="nlm-btn" onclick={() => exportAs("plain")}>Export .txt</button>
          <button type="button" class="nlm-btn" onclick={() => exportAs("lrc")} disabled={format !== "lrc" && lines.every((line) => line.atMs === null)}>Export .lrc</button>
          <button type="button" class="nlm-btn" onclick={() => exportAs("ttml")} disabled={lines.every((line) => line.atMs === null)}>Export .ttml</button>
          <button type="button" class="nlm-btn nlm-primary" onclick={enterTiming}>Set timing</button>
          <button type="button" class="nlm-btn nlm-primary" onclick={() => save("edit")}>Save</button>
        </footer>
      {:else}
        <div class="nlm-timingHead">
          <div class="nlm-segment" role="group" aria-label="Time by">
            <button type="button" data-active={unit === "word" ? "" : undefined} aria-pressed={unit === "word"} onclick={() => changeUnit("word")}>Words</button>
            <button type="button" data-active={unit === "line" ? "" : undefined} aria-pressed={unit === "line"} onclick={() => changeUnit("line")}>Lines</button>
          </div>
          <div class="nlm-segment" role="group" aria-label="Timing mode">
            <button type="button" data-active={timingMode === "tap" ? "" : undefined} aria-pressed={timingMode === "tap"} onclick={() => (timingMode = "tap")}>Tap</button>
            <button type="button" data-active={timingMode === "check" ? "" : undefined} aria-pressed={timingMode === "check"} onclick={() => (timingMode = "check")}>Check</button>
          </div>
          <span class="nlm-spacer"></span>
          <div class="nlm-segment" role="group" aria-label="Export format">
            <button type="button" data-active={outputFormat === "lrc" ? "" : undefined} onclick={() => (outputFormat = "lrc")}>LRC</button>
            <button type="button" data-active={outputFormat === "ttml" ? "" : undefined} onclick={() => (outputFormat = "ttml")}>TTML</button>
            <button type="button" data-active={outputFormat === "plain" ? "" : undefined} onclick={() => (outputFormat = "plain")}>Plain</button>
          </div>
        </div>

        <ol
          bind:this={listEl}
          class="nlm-lines"
          tabindex="0"
          data-mode={timingMode}
          data-unit={unit}
          aria-label="Lines to time"
        >
          {#each lines as line, at (at)}
            <li
              class="nlm-row"
              data-current={at === focusLine ? "" : undefined}
              data-near={Math.abs(at - focusLine) === 1 ? "" : undefined}
              aria-current={at === focusLine ? "true" : undefined}
            >
              <span class="nlm-stamp">{line.atMs === null ? "—" : formatStamp(line.atMs).slice(1, -1)}</span>
              <p>
                {#if unit === "word"}
                  {#each line.words as word, wi (wi)}
                    <button
                      type="button"
                      tabindex="-1"
                      class="nlm-word"
                      data-text={word.text.trimEnd()}
                      data-timed={word.atMs !== null ? "" : undefined}
                      data-next={timingMode === "tap" && at === cursor.line && wi === cursor.word ? "" : undefined}
                      data-picked={timingMode === "check" && at === cursor.line && wi === cursor.word ? "" : undefined}
                      data-sung={timingMode === "check" && previewSounding?.line === at && previewSounding?.word === wi ? "" : undefined}
                      onclick={() => selectWord(at, wi)}
                    >{word.text.trimEnd()}</button>
                  {/each}
                {:else}
                  <button
                    type="button"
                    tabindex="-1"
                    class="nlm-word"
                    data-text={line.text}
                    data-timed={line.atMs !== null ? "" : undefined}
                    data-next={timingMode === "tap" && at === cursor.line ? "" : undefined}
                    data-picked={timingMode === "check" && at === cursor.line ? "" : undefined}
                    data-sung={timingMode === "check" && previewSounding?.line === at ? "" : undefined}
                    onclick={() => selectWord(at, 0)}
                  >{line.text}</button>
                {/if}
              </p>
            </li>
          {/each}
        </ol>

        <div class="nlm-transport">
          <button type="button" class="nlm-iconBtn" aria-label={playing ? "Pause" : "Play"} onclick={() => onPlayPause?.()}>{playing ? "❚❚" : "▶"}</button>
          <button type="button" class="nlm-iconBtn" aria-label="Replay this line" onclick={replay}>↺</button>
          <span class="nlm-clock">{formatDuration(clockMs)}</span>
          <div class="nlm-track" role="presentation" onpointerdown={seekFromBar}>
            <span class="nlm-trackRail">
              <span class="nlm-trackPlayed" style="transform:scaleX({total > 0 ? Math.min(1, clockMs / total) : 0})"></span>
              {#each lines as line, at}
                {#if line.atMs !== null && total > 0}
                  <i style="left:{Math.min(100, (line.atMs / total) * 100)}%"></i>
                {/if}
              {/each}
            </span>
          </div>
          <span class="nlm-clock">{formatDuration(total)}</span>
          <div class="nlm-segment" role="group" aria-label="Speed">
            {#each [1, 0.75, 0.5] as option}
              <button type="button" data-active={speed === option ? "" : undefined} aria-pressed={speed === option} onclick={() => (speed = option)}>{formatSpeedLabel(option)}</button>
            {/each}
          </div>
        </div>

        {#if timingMode === "tap"}
          <button
            type="button"
            tabindex="-1"
            class="nlm-pad"
            data-pressed={pressed ? "" : undefined}
            disabled={finished}
            onpointerdown={(event) => {
              event.preventDefault();
              press();
            }}
            onpointerup={release}
            onpointerleave={release}
          >
            {finished ? "Everything is timed" : !playing ? "Press Space or tap here to start" : unit === "word" ? "Tap on every word" : "Tap on every line"}
          </button>
        {/if}

        <footer class="nlm-foot">
          {#if errorText}<p class="nlm-err" role="alert">{errorText}</p>{/if}
          {#if toast && !errorText}<p class="nlm-toast">{toast}</p>{/if}
          <p class="nlm-hint">
            {timingMode === "tap" ? "Hold the last word to end a line. Backspace undoes, ← → move, R replays." : "Click a word, then move it with ← →. R plays the line again."}
          </p>
          <span class="nlm-count">{count.done} of {count.total} timed</span>
          <button type="button" class="nlm-btn" onclick={backToEdit}>Back to text</button>
          <button type="button" class="nlm-btn" disabled={!complete} onclick={() => exportAs(outputFormat)}>Export .{outputFormat === "plain" ? "txt" : outputFormat}</button>
          <button type="button" class="nlm-btn nlm-primary" disabled={!complete} onclick={() => save("timing")}>Save with timing</button>
        </footer>
      {/if}
    </section>
  </div>
{/if}

<style>
  .nlm-layer {
    --nlm-ink: var(--n-ink, #f4f7ff);
    --nlm-ink-2: var(--n-ink-2, rgba(244, 247, 255, 0.72));
    --nlm-ink-3: var(--n-ink-3, rgba(244, 247, 255, 0.56));
    --nlm-raised: var(--n-raised, #171c31);
    --nlm-tint: var(--n-tint, rgba(244, 247, 255, 0.06));
    --nlm-hair: var(--n-hair, rgba(244, 247, 255, 0.1));
    --nlm-accent: var(--n-accent, #afc8f7);
    --nlm-field: var(--n-field, #101320);
    --nlm-font: var(--n-font, -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI Variable", system-ui, sans-serif);
    position: absolute;
    inset: 0;
    z-index: 6;
    display: grid;
    place-items: center;
    padding: 28px;
    box-sizing: border-box;
    background: rgba(5, 6, 10, 0.62);
    backdrop-filter: blur(20px) saturate(1.2);
    color: var(--nlm-ink);
    font-family: var(--nlm-font);
  }

  .nlm-panel {
    display: flex;
    flex-direction: column;
    width: min(920px, 100%);
    height: min(700px, calc(100vh - 56px));
    overflow: hidden;
    border-radius: 22px;
    background: var(--nlm-raised);
    box-shadow: 0 24px 80px -32px rgba(0, 0, 0, 0.7), inset 0 0 0 1px var(--nlm-hair);
  }

  .nlm-head {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 18px 22px 14px;
  }

  .nlm-names {
    flex: 1;
    min-width: 0;
  }

  .nlm-names h2,
  .nlm-names p {
    margin: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .nlm-names h2 {
    font-size: 19px;
    font-weight: 620;
    line-height: 1.25;
  }

  .nlm-names p {
    font-size: 13px;
    color: var(--nlm-ink-2);
  }

  .nlm-segment {
    display: flex;
    gap: 2px;
    padding: 3px;
    border-radius: 999px;
    background: var(--nlm-tint);
  }

  .nlm-segment button {
    height: 28px;
    padding: 0 12px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--nlm-ink-3);
    font: inherit;
    font-size: 12px;
    font-weight: 550;
    cursor: pointer;
  }

  .nlm-segment button[data-active] {
    background: var(--nlm-raised);
    color: var(--nlm-ink);
  }

  .nlm-iconBtn {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border: 0;
    border-radius: 50%;
    background: var(--nlm-tint);
    color: var(--nlm-ink);
    font-size: 14px;
    cursor: pointer;
  }

  .nlm-edit {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
    padding: 0 22px;
  }

  .nlm-status {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--nlm-ink-2);
  }

  .nlm-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--nlm-ink-3);
  }

  .nlm-dot[data-kind="lrc"] {
    background: var(--nlm-accent);
  }

  .nlm-spacer {
    flex: 1;
  }

  .nlm-chip {
    height: 28px;
    padding: 0 12px;
    border: 0;
    border-radius: 999px;
    background: var(--nlm-tint);
    color: var(--nlm-ink);
    font: inherit;
    font-size: 12px;
    font-weight: 550;
    cursor: pointer;
  }

  .nlm-textarea {
    flex: 1;
    min-height: 180px;
    box-sizing: border-box;
    padding: 14px;
    border: 0;
    border-radius: 14px;
    background: var(--nlm-field);
    color: var(--nlm-ink);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 14px;
    line-height: 1.55;
    resize: none;
    outline: none;
    box-shadow: inset 0 0 0 1px var(--nlm-hair);
  }

  .nlm-preview {
    max-height: 160px;
    overflow-y: auto;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--nlm-tint);
  }

  .nlm-preview h3 {
    margin: 0 0 6px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--nlm-ink-3);
  }

  .nlm-previewLines p {
    display: flex;
    gap: 10px;
    margin: 0 0 5px;
    font-size: 14px;
    line-height: 1.4;
    color: var(--nlm-ink-3);
  }

  .nlm-previewLines p[data-timed] {
    color: var(--nlm-ink);
  }

  .nlm-previewLines em {
    min-width: 68px;
    font-style: normal;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: var(--nlm-ink-2);
    padding-top: 2px;
  }

  .nlm-empty {
    margin: 0;
    font-size: 13px;
    color: var(--nlm-ink-2);
  }

  .nlm-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 14px 22px 16px;
  }

  .nlm-hint,
  .nlm-count,
  .nlm-toast,
  .nlm-err {
    margin: 0;
    font-size: 12px;
    color: var(--nlm-ink-3);
  }

  .nlm-hint {
    flex: 1 1 200px;
  }

  .nlm-err {
    color: #ff8a8e;
    flex-basis: 100%;
  }

  .nlm-toast {
    color: var(--nlm-accent);
  }

  .nlm-btn {
    height: 32px;
    padding: 0 14px;
    border: 0;
    border-radius: 999px;
    background: var(--nlm-tint);
    color: var(--nlm-ink);
    font: inherit;
    font-size: 12px;
    font-weight: 550;
    cursor: pointer;
  }

  .nlm-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--nlm-ink) 14%, transparent);
  }

  .nlm-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .nlm-btn.nlm-primary {
    background: var(--nlm-accent);
    color: #04182c;
    font-weight: 650;
  }

  .nlm-timingHead {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 0 22px 10px;
  }

  .nlm-lines {
    position: relative;
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: 0 22px;
    overflow-y: auto;
    scroll-behavior: smooth;
    list-style: none;
    outline: none;
    mask-image: linear-gradient(transparent, #000 28px, #000 86%, transparent);
    -webkit-mask-image: linear-gradient(transparent, #000 28px, #000 86%, transparent);
  }

  .nlm-lines::before,
  .nlm-lines::after {
    content: "";
    display: block;
    height: 28px;
  }

  .nlm-lines::after {
    height: var(--lead, 120px);
  }

  .nlm-row {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr);
    gap: 14px;
    align-items: start;
    padding: 6px 0;
  }

  .nlm-stamp {
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    color: var(--nlm-ink-2);
    line-height: 1.35;
  }

  .nlm-row p {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 0.28em;
    margin: 0;
    font-size: 17px;
    font-weight: 500;
    line-height: 1.35;
    opacity: 0.6;
    transition: opacity 220ms ease, transform 220ms ease;
  }

  .nlm-row[data-near] p {
    opacity: 0.85;
  }

  .nlm-row[data-current] {
    padding: 16px 0;
  }

  .nlm-row[data-current] p {
    font-size: 27px;
    font-weight: 620;
    line-height: 1.28;
    letter-spacing: -0.02em;
    opacity: 1;
  }

  .nlm-word {
    position: relative;
    padding: 0;
    border: 0;
    background: none;
    color: color-mix(in srgb, var(--nlm-ink) 52%, transparent);
    font: inherit;
    letter-spacing: inherit;
    text-align: start;
    cursor: pointer;
    transition: color 140ms ease;
  }

  .nlm-word[data-timed],
  .nlm-word[data-next],
  .nlm-word:hover {
    color: var(--nlm-ink);
  }

  .nlm-row[data-current] .nlm-word:not([data-timed], [data-next]) {
    font-weight: 400;
  }

  .nlm-word::after {
    content: "";
    position: absolute;
    inset: auto 0 -3px;
    height: 2px;
    border-radius: 1px;
    background: var(--nlm-ink);
    opacity: 0;
    transform: scaleX(0.2);
    transform-origin: 0 50%;
    transition: transform 140ms ease, opacity 140ms ease;
  }

  .nlm-word[data-next]::after,
  .nlm-word[data-picked]::after {
    opacity: 1;
    transform: none;
  }

  .nlm-lines[data-mode="check"] .nlm-word[data-sung] {
    color: var(--nlm-accent);
  }

  .nlm-transport {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 22px;
  }

  .nlm-clock {
    min-width: 36px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--nlm-ink-2);
  }

  .nlm-track {
    flex: 1;
    height: 20px;
    display: flex;
    align-items: center;
    cursor: pointer;
  }

  .nlm-trackRail {
    position: relative;
    display: block;
    width: 100%;
    height: 4px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--nlm-ink) 24%, transparent);
  }

  .nlm-trackPlayed {
    position: absolute;
    inset: 0;
    border-radius: 2px;
    background: var(--nlm-ink);
    transform-origin: left;
  }

  .nlm-trackRail i {
    position: absolute;
    top: -2px;
    width: 2px;
    height: 8px;
    border-radius: 1px;
    background: var(--nlm-accent);
    opacity: 0.8;
  }

  .nlm-pad {
    margin: 0 22px;
    height: 54px;
    border: 0;
    border-radius: 14px;
    background: var(--nlm-accent);
    color: #04182c;
    font: inherit;
    font-size: 15px;
    font-weight: 650;
    cursor: pointer;
    transition: transform 90ms ease, filter 90ms ease;
    touch-action: manipulation;
  }

  .nlm-pad[data-pressed] {
    transform: scale(0.985);
    filter: brightness(1.12);
  }

  .nlm-pad:disabled {
    opacity: 0.45;
    cursor: default;
  }

  @media (max-width: 720px) {
    .nlm-layer {
      padding: 0;
      align-items: stretch;
    }

    .nlm-panel {
      width: 100%;
      height: 100%;
      border-radius: 0;
    }

    .nlm-head {
      padding: 14px;
      gap: 8px;
    }

    .nlm-edit,
    .nlm-timingHead,
    .nlm-lines,
    .nlm-transport,
    .nlm-foot {
      padding-left: 14px;
      padding-right: 14px;
    }

    .nlm-pad {
      margin: 0 14px;
    }

    .nlm-row {
      grid-template-columns: 52px minmax(0, 1fr);
      gap: 8px;
    }

    .nlm-row[data-current] p {
      font-size: 22px;
    }

    .nlm-status {
      flex-wrap: wrap;
    }

    .nlm-hint {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .nlm-row p,
    .nlm-word,
    .nlm-word::after,
    .nlm-pad {
      transition: none;
    }

    .nlm-lines {
      scroll-behavior: auto;
    }
  }
</style>
