<script lang="ts">
  import { tick } from 'svelte';
  import NuclearIcon from './NuclearIcon.svelte';
  import {
    nuclearFormatOffset,
    nuclearTrackTitle,
    type NuclearLyricSource,
    type NuclearLyrics,
    type NuclearLyricsLine,
    type NuclearLyricsSegment,
    type NuclearLyricsType,
    type NuclearOptions,
    type NuclearTrack,
  } from './types';

  let {
    track = null,
    positionMs = 0,
    lyrics = null,
    lyricsSources = [],
    selectedLyricsSourceId = '',
    hasLyricsProviders = true,
    isLoading = false,
    lyricsOptions,
    onseek,
    onselectlyricssource,
    onbrowseplugins,
    onoffsetchange,
    ontextsizechange,
    onautoscrollchange,
  }: {
    track?: NuclearTrack | null;
    positionMs?: number;
    lyrics?: NuclearLyrics | null;
    lyricsSources?: NuclearLyricSource[];
    selectedLyricsSourceId?: string;
    hasLyricsProviders?: boolean;
    isLoading?: boolean;
    lyricsOptions: NuclearOptions['lyrics'];
    onseek?: (positionMs: number) => void;
    onselectlyricssource?: (sourceId: string) => void;
    onbrowseplugins?: () => void;
    onoffsetchange?: (offsetMs: number) => void;
    ontextsizechange?: (size: 0 | 1 | 2) => void;
    onautoscrollchange?: (enabled: boolean) => void;
  } = $props();

  let scrollEl = $state<HTMLDivElement | null>(null);
  let lineEls = $state<Record<number, HTMLButtonElement | null>>({});
  let sourceMenuOpen = $state(false);
  let currentPillDirection = $state<'up' | 'down' | 'none'>('none');

  const textSizeClass = $derived(
    lyricsOptions.textSize === 0 ? 'nuc-size-0' : lyricsOptions.textSize === 2 ? 'nuc-size-2' : 'nuc-size-1',
  );

  const rawSections = $derived.by(() => {
    if (!lyrics) return [];
    if (lyrics.sections && lyrics.sections.length > 0) return lyrics.sections;
    if (lyrics.lines && lyrics.lines.length > 0) return [{ label: '', lines: lyrics.lines }];
    return [];
  });

  const plainText = $derived(lyrics?.plain ?? lyrics?.text ?? '');

  const rawType = $derived.by<NuclearLyricsType | null>(() => {
    if (!lyrics) return null;
    if (lyrics.type) return lyrics.type;
    const hasTimed = rawSections.some((section) =>
      section.lines.some((line) => typeof line.startMs === 'number' && Number.isFinite(line.startMs)),
    );
    if (hasTimed) return 'lineSynced';
    if (plainText.length > 0) return 'plain';
    return null;
  });

  const isSynced = $derived(rawType === 'lineSynced' || rawType === 'wordSynced');

  const isEmptyLyrics = $derived.by(() => {
    if (!lyrics) return true;
    if (rawSections.some((section) => section.lines.length > 0)) return false;
    if (plainText.trim().length > 0) return false;
    return rawType !== 'instrumental';
  });

  const title = $derived(nuclearTrackTitle(track, ''));

  const effectivePosition = $derived(positionMs - lyricsOptions.offsetMs);

  const vocalists = $derived.by(() => {
    const fromMeta = lyrics?.metadata?.vocalists;
    const list = Array.isArray(fromMeta) ? fromMeta : lyrics?.vocalists ?? [];
    return list as Array<{ id: string; name: string; type?: string }>;
  });

  // Flat synced lines with resolved end times.
  const timedLines = $derived.by(() => {
    const out: Array<{ line: NuclearLyricsLine; startMs: number; endMs: number; index: number }> = [];
    for (const section of rawSections) {
      for (const line of section.lines) {
        if (typeof line.startMs === 'number' && Number.isFinite(line.startMs)) {
          out.push({ line, startMs: line.startMs, endMs: Number.NaN, index: out.length });
        }
      }
    }
    out.sort((a, b) => a.startMs - b.startMs || a.index - b.index);
    for (let i = 0; i < out.length; i += 1) {
      if (typeof out[i].line.endMs === 'number' && Number.isFinite(out[i].line.endMs as number)) {
        out[i].endMs = out[i].line.endMs as number;
      } else if (out[i + 1]) {
        out[i].endMs = out[i + 1].startMs;
      } else {
        out[i].endMs = out[i].startMs + 5000;
      }
      if (out[i].endMs <= out[i].startMs) out[i].endMs = out[i].startMs + 50;
    }
    return out;
  });

  // Items: instrumental breaks (>=5000ms gap) plus lyric lines.
  type SyncedItem =
    | { kind: 'break'; fromMs: number; toMs: number }
    | { kind: 'line'; lineIndex: number };

  const syncedItems = $derived.by(() => {
    const items: SyncedItem[] = [];
    let prevEnd = 0;
    for (let i = 0; i < timedLines.length; i += 1) {
      const tl = timedLines[i];
      if (tl.startMs - prevEnd >= 5000) {
        items.push({ kind: 'break', fromMs: prevEnd, toMs: tl.startMs });
      }
      items.push({ kind: 'line', lineIndex: i });
      prevEnd = tl.endMs;
    }
    return items;
  });

  // Active line = last line whose startMs <= effectivePosition.
  const activeLineIndex = $derived.by(() => {
    let active = -1;
    for (let i = 0; i < timedLines.length; i += 1) {
      if (timedLines[i].startMs <= effectivePosition) active = i;
      else break;
    }
    return active;
  });

  const activeLine = $derived(activeLineIndex >= 0 ? timedLines[activeLineIndex] : null);

  function timingFor(startMs: number, endMs: number) {
    const pos = effectivePosition;
    const isPast = pos >= endMs;
    const hasStarted = pos >= startMs;
    const isActive = !isPast && hasStarted;
    const progress = endMs > startMs ? Math.min(1, Math.max(0, (pos - startMs) / (endMs - startMs))) : 0;
    return { isPast, hasStarted, isActive, progress };
  }

  function breakProgress(fromMs: number, toMs: number): number {
    if (toMs <= fromMs) return 1;
    return Math.min(1, Math.max(0, (effectivePosition - fromMs) / (toMs - fromMs)));
  }

  function breakActive(fromMs: number, toMs: number): boolean {
    return effectivePosition >= fromMs && effectivePosition < toMs;
  }

  function segmentsForLine(line: NuclearLyricsLine): NuclearLyricsSegment[] {
    if (line.segments && line.segments.length > 0) return line.segments;
    if (line.text) return [{ text: line.text }];
    return [];
  }

  function segmentTimings(line: NuclearLyricsLine, lineStart: number, lineEnd: number): Array<{ startMs: number; endMs: number }> {
    const segments = segmentsForLine(line);
    const explicit = segments.map(
      (seg) =>
        typeof seg.startMs === 'number' &&
        typeof seg.endMs === 'number' &&
        Number.isFinite(seg.startMs) &&
        Number.isFinite(seg.endMs),
    );
    if (explicit.every(Boolean)) {
      return segments.map((seg) => ({ startMs: seg.startMs as number, endMs: seg.endMs as number }));
    }
    const totalChars = segments.reduce((sum, seg) => sum + Math.max(1, seg.text.length), 0) || 1;
    let cursor = lineStart;
    const span = Math.max(1, lineEnd - lineStart);
    return segments.map((seg) => {
      const share = Math.max(1, seg.text.length) / totalChars;
      const startMs = typeof seg.startMs === 'number' ? seg.startMs : cursor;
      const endMs = typeof seg.endMs === 'number' ? seg.endMs : Math.max(startMs, cursor + span * share);
      cursor = endMs;
      return { startMs, endMs };
    });
  }

  function scrollLineIntoView(lineIndex: number, smooth = true) {
    const scroller = scrollEl;
    const el = lineEls[lineIndex];
    if (!scroller || !el) return;
    const target = el.offsetTop - scroller.clientHeight * 0.3;
    scroller.scrollTo({ top: Math.max(0, target), behavior: smooth ? 'smooth' : 'auto' });
  }

  function updatePillDirection() {
    const scroller = scrollEl;
    if (!scroller || !activeLine) {
      currentPillDirection = 'none';
      return;
    }
    const el = lineEls[activeLineIndex];
    if (!el) {
      currentPillDirection = 'down';
      return;
    }
    const lineTop = el.offsetTop;
    const lineBottom = lineTop + el.offsetHeight;
    const viewTop = scroller.scrollTop;
    const viewBottom = viewTop + scroller.clientHeight;
    if (lineBottom < viewTop) currentPillDirection = 'up';
    else if (lineTop > viewBottom) currentPillDirection = 'down';
    else currentPillDirection = 'none';
  }

  $effect(() => {
    // Re-run scroll when active line changes, auto-scroll is on, or lyrics source changes.
    const idx = activeLineIndex;
    const sourceKey = lyrics?.providerId ?? lyrics?.source ?? '';
    if (!lyricsOptions.autoScroll || !isSynced || idx < 0) return;
    void sourceKey;
    void tick().then(() => scrollLineIntoView(idx, true));
  });

  $effect(() => {
    // Keep the current-line pill pointing toward the active line as the user scrolls.
    void activeLineIndex;
    void positionMs;
    updatePillDirection();
  });

  function handleLineClick(tl: { startMs: number }) {
    onseek?.(tl.startMs + lyricsOptions.offsetMs);
  }

  function adjustOffset(deltaMs: number) {
    const next = Math.min(30000, Math.max(-30000, lyricsOptions.offsetMs + deltaMs));
    onoffsetchange?.(next);
  }

  function adjustTextSize(delta: 1 | -1) {
    const next = Math.min(2, Math.max(0, lyricsOptions.textSize + delta)) as 0 | 1 | 2;
    ontextsizechange?.(next);
  }

  function handleSourceSelect(source: NuclearLyricSource) {
    onselectlyricssource?.(source.id);
    sourceMenuOpen = false;
  }

  const selectedSource = $derived.by(() => {
    if (lyricsSources.length === 0) {
      if (lyrics?.providerName || lyrics?.providerId || lyrics?.source) {
        return {
          id: lyrics.providerId ?? lyrics.source ?? 'current',
          name: lyrics.providerName ?? lyrics.providerId ?? lyrics.source ?? 'Lyrics',
          type: rawType ?? 'plain',
        } as { id: string; name: string; type: NuclearLyricsType };
      }
      return null;
    }
    return (
      lyricsSources.find((source) => source.id === selectedLyricsSourceId) ??
      lyricsSources.find((source) => source.id === (lyrics?.providerId ?? lyrics?.source)) ??
      lyricsSources[0]
    );
  });

  const badgeType = $derived(rawType ?? 'plain');

  function badgeIcon(type: NuclearLyricsType): string {
    if (type === 'wordSynced') return 'whole-word';
    if (type === 'lineSynced') return 'list';
    return 'align-left';
  }

  function badgeLabel(type: NuclearLyricsType): string {
    if (type === 'wordSynced') return 'Word synced';
    if (type === 'lineSynced') return 'Line synced';
    if (type === 'instrumental') return 'Instrumental';
    return 'Plain';
  }

  function plainSectionHeader(label: string | undefined, vocalistIds: string[] | undefined): string {
    const parts: string[] = [];
    if (label && label.trim().length > 0) parts.push(label.trim());
    if (vocalistIds && vocalistIds.length > 0) {
      const seen = new Set<string>();
      for (const id of vocalistIds) {
        if (seen.has(id)) continue;
        seen.add(id);
        const vocalist = vocalists.find((entry) => entry.id === id);
        if (vocalist?.name && !parts.includes(vocalist.name)) parts.push(vocalist.name);
      }
    }
    return parts.join(' - ');
  }

  const plainSections = $derived.by(() => {
    if (rawSections.length > 0) {
      return rawSections.map((section) => ({
        label: section.label ?? '',
        lines: section.lines,
      }));
    }
    if (plainText.trim().length > 0) {
      return plainText
        .split(/\n{2,}/)
        .map((block) => block.trim())
        .filter(Boolean)
        .map((block) => ({
          label: '',
          lines: block.split('\n').map((text) => ({ text })),
        }));
    }
    return [];
  });

  const providerNames = $derived(
    lyricsSources.length > 0
      ? lyricsSources.map((source) => source.name).join(', ')
      : selectedSource?.name ?? 'The provider',
  );

  const skeletonWidths = [
    ['nuc-w-3-4', 'nuc-w-1-2', 'nuc-w-2-3', 'nuc-w-5-6'],
    ['nuc-w-2-3', 'nuc-w-4-5', 'nuc-w-1-2', 'nuc-w-3-5'],
  ];
</script>

{#snippet segmentContent(seg: NuclearLyricsSegment)}
  {#if seg.ruby}
    <ruby class="nuc-ruby" data-testid="lyrics-ruby">
      <span data-testid="lyrics-ruby-text">{seg.text}</span>
      <rt class="nuc-ruby-reading" data-testid="lyrics-ruby-reading">{seg.ruby}</rt>
    </ruby>
  {:else}
    {seg.text}
  {/if}
{/snippet}

{#snippet lineExtras(line: NuclearLyricsLine)}
  {#if line.background && line.background.length > 0}
    <span class="nuc-bg-vocal">( {#each line.background as seg, i}<span>
      {#if i > 0}{' '}{/if}{@render segmentContent(seg)}</span>{/each} )</span>
  {/if}
  {#each line.annotations ?? [] as annotation}
    <span
      class="nuc-annotation"
      data-type={annotation.type ?? 'annotation'}
      lang={annotation.language}
    >{annotation.text}</span>
  {/each}
{/snippet}

{#snippet typeBadge(type: NuclearLyricsType, showLabel = true)}
  <span class="nuc-type-badge" data-type={type} data-testid="lyrics-type-badge">
    <span class="nuc-type-badge-icon">
      <NuclearIcon name={badgeIcon(type)} size={14} />
    </span>
    {#if showLabel}{badgeLabel(type)}{/if}
  </span>
{/snippet}

<div class="nuc-lyrics-view" data-testid="lyrics-view">
  {#if !track}
    <div class="nuc-empty" data-testid="lyrics-empty-no-track">
      <span class="nuc-empty-icon"><NuclearIcon name="mic-vocal" size={48} /></span>
      <h2 class="nuc-empty-title">Nothing is playing</h2>
      <p class="nuc-empty-desc">Play a track to see its lyrics here.</p>
    </div>
  {:else if !hasLyricsProviders}
    <div class="nuc-empty" data-testid="lyrics-empty-no-plugins">
      <span class="nuc-empty-icon"><NuclearIcon name="blocks" size={48} /></span>
      <h2 class="nuc-empty-title">No lyrics plugins installed</h2>
      <p class="nuc-empty-desc">Install a lyrics plugin to see lyrics for your music.</p>
      <button type="button" class="nuc-btn nuc-btn-default nuc-btn-size-default" onclick={() => onbrowseplugins?.()}>
        Browse lyrics plugins
      </button>
    </div>
  {:else}
    {#if lyricsOptions.showToolbar}
      <div class="nuc-lyrics-toolbar" data-testid="lyrics-toolbar">
        {#if lyricsOptions.showSourcePicker && selectedSource}
          <div class="nuc-lyrics-source" style="position: relative">
            <button
              type="button"
              class="nuc-lyrics-source-btn"
              aria-haspopup="listbox"
              aria-expanded={sourceMenuOpen}
              onclick={() => (sourceMenuOpen = !sourceMenuOpen)}
            >
              {@render typeBadge(selectedSource.type, false)}
              <span class="nuc-lyrics-source-name">{selectedSource.name}</span>
              <NuclearIcon name="chevron-down" size={14} />
            </button>
            {#if sourceMenuOpen}
              <div class="nuc-lyrics-source-menu" role="listbox">
                {#each lyricsSources.length > 0 ? lyricsSources : [selectedSource] as source (source.id)}
                  <button
                    type="button"
                    class="nuc-lyrics-source-option"
                    role="option"
                    aria-selected={source.id === selectedSource.id}
                    data-selected={source.id === selectedSource.id}
                    onclick={() => handleSourceSelect(source)}
                  >
                    {@render typeBadge(source.type, false)}
                    <span class="nuc-lyrics-source-name">{source.name}</span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        {/if}

        <div class="nuc-lyrics-spacer"></div>

        <div class="nuc-stepper" data-testid="lyrics-text-size-stepper">
          <button
            type="button"
            class="nuc-stepper-btn"
            aria-label="Smaller lyrics"
            title="Smaller lyrics"
            disabled={lyricsOptions.textSize <= 0}
            onclick={() => adjustTextSize(-1)}
          >
            <NuclearIcon name="a-arrow-down" size={15} />
          </button>
          <button
            type="button"
            class="nuc-stepper-btn"
            aria-label="Larger lyrics"
            title="Larger lyrics"
            disabled={lyricsOptions.textSize >= 2}
            onclick={() => adjustTextSize(1)}
          >
            <NuclearIcon name="a-arrow-up" size={15} />
          </button>
        </div>

        {#if isSynced}
          <button
            type="button"
            class="nuc-toggle"
            role="switch"
            aria-checked={lyricsOptions.autoScroll}
            aria-label="Auto-scroll"
            data-checked={lyricsOptions.autoScroll}
            onclick={() => onautoscrollchange?.(!lyricsOptions.autoScroll)}
          >
            <span class="nuc-toggle-track"><span class="nuc-toggle-thumb"></span></span>
            <span>Auto-scroll</span>
          </button>

          <div class="nuc-stepper" data-testid="lyrics-offset-stepper">
            <button
              type="button"
              class="nuc-stepper-btn"
              aria-label="Show lyrics earlier"
              title="Show lyrics earlier"
              onclick={() => adjustOffset(-100)}
            >
              <NuclearIcon name="minus" size={14} />
            </button>
            <span class="nuc-stepper-value">{nuclearFormatOffset(lyricsOptions.offsetMs)}</span>
            <button
              type="button"
              class="nuc-stepper-btn"
              aria-label="Show lyrics later"
              title="Show lyrics later"
              onclick={() => adjustOffset(100)}
            >
              <NuclearIcon name="plus" size={14} />
            </button>
          </div>
        {/if}
      </div>
    {/if}

    {#if isLoading}
      <div class="nuc-lyrics-scroll" data-testid="lyrics-loading">
        <div class="nuc-lyrics-content {textSizeClass}">
          <div class="nuc-lyrics-skeleton">
            {#each skeletonWidths as widths}
              <div class="nuc-lyrics-skeleton-section">
                <div class="nuc-skeleton nuc-lyrics-skeleton-label"></div>
                {#each widths as width}
                  <div class="nuc-skeleton nuc-lyrics-skeleton-line {width}"></div>
                {/each}
              </div>
            {/each}
          </div>
        </div>
      </div>
    {:else if rawType === 'instrumental'}
      <div class="nuc-empty" data-testid="lyrics-empty-instrumental">
        <span class="nuc-empty-icon"><NuclearIcon name="audio-lines" size={48} /></span>
        <h2 class="nuc-empty-title">Instrumental</h2>
        <p class="nuc-empty-desc">This track has no lyrics.</p>
      </div>
    {:else if isEmptyLyrics || rawType === null}
      <div class="nuc-empty" data-testid="lyrics-empty-no-result">
        <span class="nuc-empty-icon"><NuclearIcon name="mic-off" size={48} /></span>
        <h2 class="nuc-empty-title">No lyrics for this track</h2>
        <p class="nuc-empty-desc">{providerNames} returned no results.</p>
      </div>
    {:else if isSynced}
      {#if timedLines.length === 0}
        <div class="nuc-empty" data-testid="lyrics-empty-no-result">
          <span class="nuc-empty-icon"><NuclearIcon name="mic-off" size={48} /></span>
          <h2 class="nuc-empty-title">No lyrics for this track</h2>
          <p class="nuc-empty-desc">{providerNames} returned no results.</p>
        </div>
      {:else}
        <div
          bind:this={scrollEl}
          class="nuc-lyrics-scroll"
          data-testid="lyrics-scroll"
          onscroll={() => updatePillDirection()}
        >
          <div class="nuc-lyrics-content nuc-synced {textSizeClass}">
            <div class="nuc-synced-top-spacer"></div>
            <div class="nuc-synced-inner">
              {#each syncedItems as item, itemIndex (item.kind === 'line' ? `l-${item.lineIndex}` : `b-${item.fromMs}`)}
                {#if item.kind === 'break'}
                  <div
                    class="nuc-instrumental-break"
                    data-testid="lyrics-instrumental-break"
                    data-active={breakActive(item.fromMs, item.toMs)}
                  >
                    {#each [0, 1, 2] as dotIndex}
                      <span
                        class="nuc-instrumental-dot"
                        style="--dot-fill: {Math.min(1, Math.max(0, breakProgress(item.fromMs, item.toMs) * 3 - dotIndex))}"
                      ></span>
                    {/each}
                  </div>
                {:else}
                  {@const tl = timedLines[item.lineIndex]}
                  {@const tm = timingFor(tl.startMs, tl.endMs)}
                  {@const segments = segmentsForLine(tl.line)}
                  {@const segTimings = segmentTimings(tl.line, tl.startMs, tl.endMs)}
                  <button
                    type="button"
                    class="nuc-lyrics-line"
                    data-testid="lyrics-line"
                    data-active={tm.isActive}
                    data-past={tm.isPast}
                    bind:this={lineEls[item.lineIndex]}
                    onclick={() => handleLineClick(tl)}
                  >
                    <span class="nuc-lyrics-line-text">
                      {#if rawType === 'wordSynced' && tm.isActive}
                        {#each segments as seg, segIndex (segIndex)}
                          {@const segTm = timingFor(segTimings[segIndex].startMs, segTimings[segIndex].endMs)}
                          <span
                            class="nuc-word"
                            data-testid="lyrics-word"
                            data-active={segTm.hasStarted}
                            style="--fill-width: {segTm.progress}"
                          >{@render segmentContent(seg)}</span>{#if segIndex < segments.length - 1}{' '}{/if}
                        {/each}
                      {:else if rawType === 'lineSynced'}
                        {#each segments as seg, segIndex (segIndex)}
                          <span
                            class="nuc-line-hl"
                            data-testid="lyrics-highlighter"
                            style="background-size: {tm.isActive ? tm.progress * 100 : tm.isPast ? 100 : 0}% 100%"
                          >{@render segmentContent(seg)}</span>{#if segIndex < segments.length - 1}{' '}{/if}
                        {/each}
                      {:else}
                        {#each segments as seg, segIndex (segIndex)}
                          {@render segmentContent(seg)}{#if segIndex < segments.length - 1}{' '}{/if}
                        {/each}
                      {/if}
                    </span>
                    {@render lineExtras(tl.line)}
                  </button>
                {/if}
              {/each}
            </div>
            <div class="nuc-synced-bottom-spacer"></div>

            {#if activeLine && currentPillDirection !== 'none'}
              <div class="nuc-current-pill">
                <button
                  type="button"
                  class="nuc-btn nuc-btn-secondary nuc-btn-size-sm"
                  aria-label="Current line"
                  data-direction={currentPillDirection}
                  onclick={() => scrollLineIntoView(activeLineIndex, true)}
                >
                  <NuclearIcon name={currentPillDirection === 'up' ? 'arrow-up' : 'arrow-down'} size={16} />
                  <span>Current line</span>
                </button>
              </div>
            {/if}
          </div>
        </div>
      {/if}
    {:else}
      <div class="nuc-lyrics-scroll" data-testid="lyrics-scroll">
        <div class="nuc-lyrics-content nuc-plain {textSizeClass}">
          {#each plainSections as section}
            {#if section.label}
              <div class="nuc-plain-section-label">{section.label}</div>
            {/if}
            {#each section.lines as line}
              {@const header = plainSectionHeader(undefined, line.vocalistIds)}
              {#if header}
                <div class="nuc-plain-section-label">{header}</div>
              {/if}
              <div class="nuc-plain-line" data-testid="lyrics-line">
                <p>
                  {#each segmentsForLine(line) as seg, segIndex (segIndex)}
                    {@render segmentContent(seg)}{#if segIndex < segmentsForLine(line).length - 1}{' '}{/if}
                  {/each}
                  {#if line.background && line.background.length > 0}
                    <span class="nuc-bg-vocal">( {#each line.background as seg, i}<span>{#if i > 0}{' '}{/if}{@render segmentContent(seg)}</span>{/each} )</span>
                  {/if}
                </p>
                {#each line.annotations ?? [] as annotation}
                  <span class="nuc-annotation" data-type={annotation.type ?? 'annotation'} lang={annotation.language}>{annotation.text}</span>
                {/each}
              </div>
            {/each}
          {/each}
        </div>
      </div>
    {/if}
  {/if}
</div>
