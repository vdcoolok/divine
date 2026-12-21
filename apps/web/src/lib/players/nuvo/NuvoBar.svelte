<script lang="ts">
  // Nuvo's Bar from Karaoke.tsx: pointer capture, drag preview, arrow steps.
  let {
    label,
    value = 0,
    valueNow = 0,
    valueMax = 100,
    valueText = "",
    className = "",
    onChange,
    onStep,
  }: {
    label: string;
    value?: number;
    valueNow?: number;
    valueMax?: number;
    valueText?: string;
    className?: string;
    onChange: (fraction: number, final: boolean) => void;
    onStep: (direction: 1 | -1) => void;
  } = $props();

  let drag = $state<number | null>(null);
  let element: HTMLDivElement;

  const shown = $derived(Math.min(1, Math.max(0, drag ?? value)));

  function fractionAt(clientX: number): number {
    const box = element?.getBoundingClientRect();
    if (!box || box.width <= 0) return 0;
    return Math.min(1, Math.max(0, (clientX - box.left) / box.width));
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    event.currentTarget instanceof HTMLElement && event.currentTarget.setPointerCapture?.(event.pointerId);
    const next = fractionAt(event.clientX);
    drag = next;
    onChange(next, false);
  }

  function onPointerMove(event: PointerEvent) {
    if (drag === null) return;
    const next = fractionAt(event.clientX);
    drag = next;
    onChange(next, false);
  }

  function onPointerUp(event: PointerEvent) {
    if (drag === null) return;
    drag = null;
    onChange(fractionAt(event.clientX), true);
  }

  function onKeyDown(event: KeyboardEvent) {
    const direction =
      event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
    if (direction === 0) return;
    event.preventDefault();
    onStep(direction as 1 | -1);
  }
</script>

<div
  bind:this={element}
  role="slider"
  tabindex="0"
  aria-label={label}
  aria-valuemin={0}
  aria-valuemax={valueMax}
  aria-valuenow={valueNow}
  aria-valuetext={valueText}
  class="nv-bar {className}"
  style="--fraction: {shown}"
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={() => (drag = null)}
  onkeydown={onKeyDown}
>
  <span class="nv-track"><span class="nv-fill"></span></span>
</div>
