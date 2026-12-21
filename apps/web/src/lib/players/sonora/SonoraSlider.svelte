<script lang="ts">
  let {
    value = 0,
    min = 0,
    max = 100,
    step = 1,
    disabled = false,
    ariaLabel = '',
    class: className = '',
    onValueChange,
  }: {
    value?: number;
    min?: number;
    max?: number;
    step?: number;
    disabled?: boolean;
    ariaLabel?: string;
    class?: string;
    onValueChange?: (value: number) => void;
  } = $props();

  let trackEl = $state<HTMLDivElement | null>(null);
  let dragging = $state(false);

  const clamped = $derived(Math.min(max, Math.max(min, Number.isFinite(value) ? value : min)));
  const percent = $derived(max > min ? ((clamped - min) / (max - min)) * 100 : 0);

  function valueFromClientX(clientX: number): number {
    const el = trackEl;
    if (!el) return clamped;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return clamped;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const raw = min + ratio * (max - min);
    const stepped = Math.round((raw - min) / step) * step + min;
    return Math.min(max, Math.max(min, stepped));
  }

  function onPointerDown(event: PointerEvent) {
    if (disabled) return;
    dragging = true;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    onValueChange?.(valueFromClientX(event.clientX));
  }

  function onPointerMove(event: PointerEvent) {
    if (!dragging || disabled) return;
    onValueChange?.(valueFromClientX(event.clientX));
  }

  function onPointerUp(event: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (disabled) return;
    let next = clamped;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = clamped + step;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = clamped - step;
    else if (event.key === 'Home') next = min;
    else if (event.key === 'End') next = max;
    else return;
    event.preventDefault();
    onValueChange?.(Math.min(max, Math.max(min, next)));
  }
</script>

<div
  bind:this={trackEl}
  class="sonora-slider {className}"
  role="slider"
  tabindex={disabled ? -1 : 0}
  aria-label={ariaLabel}
  aria-valuemin={min}
  aria-valuemax={max}
  aria-valuenow={clamped}
  aria-disabled={disabled || undefined}
  style={disabled ? 'opacity:0.4;pointer-events:none' : ''}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={onPointerUp}
  onkeydown={onKeyDown}
>
  <div class="sonora-slider-fill" style="width: {percent}%"></div>
  <div class="sonora-slider-thumb" style="left: {percent}%"></div>
</div>
