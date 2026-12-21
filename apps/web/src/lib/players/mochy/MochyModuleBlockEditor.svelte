<script lang="ts">
  import MochyModuleBlockEditorSelf from "./MochyModuleBlockEditor.svelte";
  import type { MochyModuleFlag, MochySkinBlock, MochySkinBlockKind } from "./types.ts";

  let {
    block,
    depth = 0,
    onChange,
    onRemove,
    onMove,
    canMoveUp = true,
    canMoveDown = true,
  }: {
    block: MochySkinBlock;
    depth?: number;
    onChange: (next: MochySkinBlock) => void;
    onRemove: () => void;
    onMove: (delta: number) => void;
    canMoveUp?: boolean;
    canMoveDown?: boolean;
  } = $props();

  const KINDS: MochySkinBlockKind[] = [
    "cover", "artwork", "title", "artist", "album", "progress", "timeline",
    "transport", "volume", "lyrics", "flow", "spacer", "clock", "visualizer",
    "queue", "chip", "panel", "bubble-menu", "size",
  ];
  const FLAGS: MochyModuleFlag[] = [
    "Playing", "Paused", "Liked", "Shuffle", "Repeat", "RepeatOne",
    "Lyrics", "Landscape", "Singing", "HasNext", "HasPrev", "Lossless", "About",
  ];
  const TOKENS = ["Ink", "InkSoft", "Played", "Remaining", "Chip", "Cover", "Accent", "Setting"];

  const colorMode = $derived(
    !block.color ? "" : TOKENS.includes(block.color) ? block.color : "__custom",
  );
  const isPanel = $derived(block.kind === "panel" || block.kind === "size");

  function patch(next: Partial<MochySkinBlock>) {
    onChange({ ...block, ...next });
  }

  function addChild() {
    const children = block.children ?? [];
    patch({
      children: [
        ...children,
        {
          id: `${block.id}-child-${Date.now()}`,
          kind: "title",
          span: 1,
        },
      ],
    });
  }

  function updateChild(index: number, next: MochySkinBlock) {
    const children = [...(block.children ?? [])];
    children[index] = next;
    patch({ children });
  }

  function removeChild(index: number) {
    const children = [...(block.children ?? [])];
    children.splice(index, 1);
    patch({ children });
  }

  function moveChild(index: number, delta: number) {
    const children = [...(block.children ?? [])];
    const target = index + delta;
    if (target < 0 || target >= children.length) return;
    const [item] = children.splice(index, 1);
    children.splice(target, 0, item);
    patch({ children });
  }
</script>

<div class="mochy-module-editor__block" style:--depth={String(depth)}>
  <div class="mochy-module-editor__block-head">
    <span class="mochy-module-editor__badge">{block.kind}</span>
    <input
      class="mochy-module-editor__id"
      value={block.id}
      aria-label="Block id"
      oninput={(event) => patch({ id: (event.currentTarget as HTMLInputElement).value })}
    />
    <div class="mochy-module-editor__block-actions">
      <button type="button" disabled={!canMoveUp} aria-label="Move block up" onclick={() => onMove(-1)}>↑</button>
      <button type="button" disabled={!canMoveDown} aria-label="Move block down" onclick={() => onMove(1)}>↓</button>
      <button type="button" aria-label="Remove block" onclick={onRemove}>×</button>
    </div>
  </div>

  <div class="mochy-module-editor__grid">
    <label>
      <span>Kind</span>
      <select value={block.kind} onchange={(event) => patch({ kind: (event.currentTarget as HTMLSelectElement).value as MochySkinBlockKind })}>
        {#each KINDS as kind (kind)}
          <option value={kind}>{kind}</option>
        {/each}
      </select>
    </label>
    <label>
      <span>Span</span>
      <input
        type="number"
        min="0.1"
        max="10"
        step="0.1"
        value={block.span ?? 1}
        oninput={(event) => patch({ span: Number((event.currentTarget as HTMLInputElement).value) || 1 })}
      />
    </label>
    <label>
      <span>Height px</span>
      <input
        type="number"
        min="0"
        step="1"
        value={block.height ?? 0}
        oninput={(event) => {
          const v = Number((event.currentTarget as HTMLInputElement).value);
          patch({ height: v > 0 ? v : undefined });
        }}
      />
    </label>
    <label>
      <span>Align</span>
      <select value={block.align ?? "start"} onchange={(event) => patch({ align: (event.currentTarget as HTMLSelectElement).value as "start" | "center" | "end" })}>
        <option value="start">start</option>
        <option value="center">center</option>
        <option value="end">end</option>
      </select>
    </label>
    <label>
      <span>Show when</span>
      <select value={block.visibleWhen ?? ""} onchange={(event) => patch({ visibleWhen: ((event.currentTarget as HTMLSelectElement).value || undefined) as MochyModuleFlag | undefined })}>
        <option value="">always</option>
        {#each FLAGS as flag (flag)}
          <option value={flag}>@{flag}</option>
        {/each}
      </select>
    </label>
    <label>
      <span>Colour</span>
      <select value={colorMode} onchange={(event) => {
        const value = (event.currentTarget as HTMLSelectElement).value;
        patch({ color: value === "__custom" ? "#ffffff" : value || undefined });
      }}>
        <option value="">inherit</option>
        {#each TOKENS as token (token)}
          <option value={token}>{token}</option>
        {/each}
        <option value="__custom">custom…</option>
      </select>
    </label>
    {#if colorMode === "__custom"}
      <label>
        <span>Hex / CSS</span>
        <input value={block.color ?? ""} oninput={(event) => patch({ color: (event.currentTarget as HTMLInputElement).value })} />
      </label>
    {/if}
    <label class="mochy-module-editor__wide">
      <span>Text / @flag{isPanel ? " (row or column)" : ""}</span>
      <input
        value={block.text ?? ""}
        placeholder={isPanel ? "row" : "optional"}
        oninput={(event) => patch({ text: (event.currentTarget as HTMLInputElement).value || undefined })}
      />
    </label>
  </div>

  {#if isPanel}
    <div class="mochy-module-editor__children">
      {#each block.children ?? [] as child, index (child.id)}
        <MochyModuleBlockEditorSelf
          block={child}
          depth={depth + 1}
          onChange={(next) => updateChild(index, next)}
          onRemove={() => removeChild(index)}
          onMove={(delta) => moveChild(index, delta)}
          canMoveUp={index > 0}
          canMoveDown={index < (block.children?.length ?? 0) - 1}
        />
      {/each}
      <button type="button" class="mochy-module-editor__add" onclick={addChild}>+ child block</button>
    </div>
  {/if}
</div>
