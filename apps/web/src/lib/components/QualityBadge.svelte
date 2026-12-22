<script lang="ts">
  import { streamQualityState, servedLabel, servedDetails } from "../streamQuality.svelte.ts";

  let { compact = false } = $props();

  let rootEl: HTMLSpanElement | undefined = $state();
  let badgeEl: HTMLSpanElement | undefined = $state();
  let visible = $state(false);
  let pinned = $state(false);
  let placement = $state<"above" | "below">("above");
  let left = $state(0);
  let anchorTop = $state(0);

  const info = $derived(streamQualityState.info);
  const label = $derived(servedLabel(info));
  const details = $derived(servedDetails(info));
  const ariaLabel = $derived(label ? `Playing ${label} from ${details[0]?.[1] ?? "Auto"}` : "Stream quality");

  function place() {
    if (!badgeEl || typeof window === "undefined") return;
    const rect = badgeEl.getBoundingClientRect();
    const width = 232;
    left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8));
    if (rect.top > 170) {
      placement = "above";
      anchorTop = rect.top - 8;
    } else {
      placement = "below";
      anchorTop = rect.bottom + 8;
    }
  }

  function show() {
    if (!label) return;
    place();
    visible = true;
  }

  function hide() {
    if (pinned) return;
    visible = false;
  }

  function toggle() {
    if (!label) return;
    pinned = !pinned || !visible;
    if (pinned) {
      place();
      visible = true;
    } else {
      pinned = false;
      visible = false;
    }
  }

  function onWindowPointerDown(event: PointerEvent) {
    if (!pinned) return;
    if (rootEl && event.target instanceof Node && rootEl.contains(event.target)) return;
    pinned = false;
    visible = false;
  }

  function onWindowScroll() {
    if (visible) place();
  }

  $effect(() => {
    // Close the popover if the stream info clears mid-track.
    if (!label) {
      visible = false;
      pinned = false;
    }
  });
</script>

<svelte:window onpointerdown={onWindowPointerDown} onscroll={onWindowScroll} onresize={onWindowScroll} />

{#if label}
  <span
    bind:this={rootEl}
    class="divine-quality-wrap"
    class:compact
  >
    <span
      bind:this={badgeEl}
      class="quality-badge quality-hires served-quality-badge"
      class:compact
      role="button"
      tabindex="0"
      aria-label={ariaLabel}
      aria-expanded={visible}
      onpointerenter={show}
      onpointerleave={hide}
      onfocus={show}
      onblur={hide}
      onclick={(event) => {
        event.stopPropagation();
        toggle();
      }}
      onkeydown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          toggle();
        } else if (event.key === "Escape") {
          pinned = false;
          visible = false;
        }
      }}
    >
      {label}
    </span>
    {#if visible}
      <span
        class="stream-info-tooltip visible"
        class:above={placement === "above"}
        class:below={placement === "below"}
        role="tooltip"
        style="left:{left}px; top:{anchorTop}px;"
      >
        {#each details as [name, value] (name)}
          <span class="stream-info-row">
            <span>{name}</span>
            <span>{value}</span>
          </span>
        {/each}
      </span>
    {/if}
  </span>
{/if}

<style>
  .divine-quality-wrap {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    vertical-align: middle;
  }

  .served-quality-badge {
    display: inline-flex;
    align-items: center;
    margin-left: 0.5rem;
    padding: 0.15rem 0.3rem;
    border: 1px solid var(--border, var(--secondary, rgba(255, 255, 255, 0.18)));
    border-radius: 4px;
    background: transparent;
    color: var(--text-2, var(--muted-foreground, #a3a3a3));
    font-size: 0.6rem;
    font-weight: 700;
    line-height: 1;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    cursor: default;
    user-select: none;
    white-space: nowrap;
    vertical-align: middle;
  }

  .served-quality-badge.compact {
    margin-left: 0.35rem;
    padding: 0.12rem 0.25rem;
    font-size: 0.54rem;
  }

  .served-quality-badge:focus-visible {
    outline: 2px solid var(--accent-red, #ff453a);
    outline-offset: 2px;
  }

  .divine-quality-wrap.compact {
    max-width: 100%;
  }

  .stream-info-tooltip {
    position: fixed;
    min-width: 200px;
    max-width: 280px;
    width: 232px;
    padding: 0.6rem 0.75rem;
    border-radius: 12px;
    border: 1px solid var(--border, #2a2a2a);
    background: var(--surface, var(--card, #171717));
    color: var(--text, var(--card-foreground, #f2f2ee));
    box-shadow: var(--shadow-float, 0 12px 32px rgba(0, 0, 0, 0.5));
    z-index: 100000;
    font-size: 0.78rem;
    line-height: 1.35;
    text-align: left;
    pointer-events: none;
    opacity: 0;
    visibility: hidden;
    transform: translateY(5px) scale(0.96);
    transition:
      opacity 0.14s ease,
      transform 0.18s cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  .stream-info-tooltip.above {
    transform-origin: bottom center;
    margin-top: -1px;
    translate: 0 -100%;
  }

  .stream-info-tooltip.below {
    transform-origin: top center;
    translate: 0 0;
  }

  .stream-info-tooltip.visible {
    opacity: 1;
    visibility: visible;
    transform: translateY(0) scale(1);
  }

  .stream-info-row {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.12rem 0;
  }

  .stream-info-row > span:first-child {
    color: var(--text-2, var(--muted-foreground, #8c8c87));
  }

  .stream-info-row > span:last-child {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
</style>
