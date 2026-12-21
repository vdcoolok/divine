<script lang="ts">
  import MochyModuleBlockEditor from "./MochyModuleBlockEditor.svelte";
  import { DEFAULT_MOCHY_SKIN, type MochyModuleSkin, type MochyOptions, type MochySkinBlock, type MochySkinBlockKind } from "./types.ts";

  let {
    options,
    activeSkin,
    isLandscape = false,
    onUpdateOptions,
    onClose,
  }: {
    options: MochyOptions;
    activeSkin: MochyModuleSkin;
    isLandscape?: boolean;
    onUpdateOptions: (patch: Partial<MochyOptions>) => void;
    onClose: () => void;
  } = $props();

  let editLandscape = $state(false);
  let newSkinCounter = $state(1);
  let previewPortrait = $state(!isLandscape);

  const skins = $derived(options.moduleSkins?.length ? options.moduleSkins : [DEFAULT_MOCHY_SKIN]);
  const editLayout = $derived(
    editLandscape ? (activeSkin.landscape ?? activeSkin.layout) : activeSkin.layout,
  );
  const KINDS: MochySkinBlockKind[] = [
    "cover", "artwork", "title", "artist", "album", "progress", "timeline",
    "transport", "volume", "lyrics", "flow", "spacer", "clock", "visualizer",
    "queue", "chip", "panel", "bubble-menu", "size",
  ];

  function writeSkins(nextSkins: MochyModuleSkin[], patch: Partial<MochyOptions> = {}) {
    onUpdateOptions({ moduleSkins: nextSkins, ...patch });
  }

  function updateSkin(patch: Partial<MochyModuleSkin>) {
    const next = skins.map((skin) => (skin.id === activeSkin.id ? { ...skin, ...patch } : skin));
    writeSkins(next);
  }

  function updateLayout(blocks: MochySkinBlock[]) {
    if (editLandscape) updateSkin({ landscape: blocks });
    else updateSkin({ layout: blocks });
  }

  function toggleLandscape() {
    if (!editLandscape && !activeSkin.landscape) {
      updateSkin({ landscape: structuredClone(activeSkin.layout) });
    }
    editLandscape = !editLandscape;
  }

  function addBlock() {
    const blocks = [...editLayout];
    blocks.push({
      id: `block-${Date.now().toString(36)}`,
      kind: "title",
      span: 1,
    });
    updateLayout(blocks);
  }

  function updateBlock(index: number, next: MochySkinBlock) {
    const blocks = [...editLayout];
    blocks[index] = next;
    updateLayout(blocks);
  }

  function removeBlock(index: number) {
    const blocks = [...editLayout];
    blocks.splice(index, 1);
    updateLayout(blocks);
  }

  function moveBlock(index: number, delta: number) {
    const blocks = [...editLayout];
    const target = index + delta;
    if (target < 0 || target >= blocks.length) return;
    const [item] = blocks.splice(index, 1);
    blocks.splice(target, 0, item);
    updateLayout(blocks);
  }

  function addSkin() {
    const id = `skin-${Date.now().toString(36)}-${newSkinCounter}`;
    newSkinCounter += 1;
    const fresh: MochyModuleSkin = {
      ...structuredClone(DEFAULT_MOCHY_SKIN),
      id,
      name: `Skin ${skins.length + 1}`,
      accent: ["#9FFF57", "#508BFF", "#FBCAFF", "#FAFF6E", "#FF4545", "#8D76FF"][skins.length % 6],
    };
    writeSkins([...skins, fresh], { activeModuleSkinId: id });
  }

  function duplicateSkin() {
    const id = `skin-${Date.now().toString(36)}-${newSkinCounter}`;
    newSkinCounter += 1;
    const copy: MochyModuleSkin = {
      ...structuredClone(activeSkin),
      id,
      name: `${activeSkin.name} copy`,
    };
    writeSkins([...skins, copy], { activeModuleSkinId: id });
  }

  function deleteSkin() {
    if (skins.length <= 1) return;
    const next = skins.filter((skin) => skin.id !== activeSkin.id);
    writeSkins(next, { activeModuleSkinId: next[0]?.id ?? "default" });
  }

  function addChildKind(kind: MochySkinBlockKind) {
    const blocks = [...editLayout];
    blocks.push({ id: `${kind}-${Date.now().toString(36)}`, kind, span: 1 });
    updateLayout(blocks);
  }
</script>

<div class="mochy-module-editor" role="dialog" aria-label="Module studio">
  <header class="mochy-module-editor__head">
    <div>
      <span class="mochy-module-editor__eyebrow">Module Studio</span>
      <h2>{activeSkin.name}</h2>
    </div>
    <div class="mochy-module-editor__head-actions">
      <button type="button" class="mochy-pill" class:mochy-pill--active={previewPortrait} onclick={() => (previewPortrait = true)}>Portrait</button>
      <button type="button" class="mochy-pill" class:mochy-pill--active={!previewPortrait} onclick={() => (previewPortrait = false)}>Landscape</button>
      <button type="button" class="mochy-circle mochy-flagship__glass-btn" aria-label="Close module studio" onclick={onClose}>
        ×
      </button>
    </div>
  </header>

  <div class="mochy-module-editor__body">
    <aside class="mochy-module-editor__skins">
      <span class="mochy-module-editor__section-label">Skins</span>
      {#each skins as skin (skin.id)}
        <button
          type="button"
          class="mochy-module-editor__skin"
          class:mochy-module-editor__skin--active={skin.id === activeSkin.id}
          onclick={() => onUpdateOptions({ activeModuleSkinId: skin.id })}
        >
          <span class="mochy-module-editor__skin-dot" style:background={skin.accent}></span>
          <span>{skin.name}</span>
        </button>
      {/each}
      <div class="mochy-module-editor__skin-actions">
        <button type="button" onclick={addSkin}>+ New</button>
        <button type="button" onclick={duplicateSkin}>Duplicate</button>
        <button type="button" onclick={deleteSkin} disabled={skins.length <= 1}>Delete</button>
      </div>

      <span class="mochy-module-editor__section-label">Skin settings</span>
      <label class="mochy-module-editor__field">
        <span>Name</span>
        <input value={activeSkin.name} oninput={(event) => updateSkin({ name: (event.currentTarget as HTMLInputElement).value })} />
      </label>
      <label class="mochy-module-editor__field">
        <span>Background</span>
        <input value={activeSkin.background} oninput={(event) => updateSkin({ background: (event.currentTarget as HTMLInputElement).value })} />
      </label>
      <label class="mochy-module-editor__field">
        <span>Accent</span>
        <input type="color" value={activeSkin.accent} oninput={(event) => updateSkin({ accent: (event.currentTarget as HTMLInputElement).value })} />
      </label>
      <label class="mochy-module-editor__field">
        <span>Ink</span>
        <input type="color" value={activeSkin.ink} oninput={(event) => updateSkin({ ink: (event.currentTarget as HTMLInputElement).value })} />
      </label>
      <label class="mochy-module-editor__field">
        <span>Radius {activeSkin.radius}px</span>
        <input type="range" min="0" max="40" value={activeSkin.radius} oninput={(event) => updateSkin({ radius: Number((event.currentTarget as HTMLInputElement).value) })} />
      </label>

      <button type="button" class="mochy-module-editor__orientation" class:mochy-module-editor__orientation--on={editLandscape} onclick={toggleLandscape}>
        Editing {editLandscape ? "landscape layout" : "portrait layout"}
      </button>
    </aside>

    <section class="mochy-module-editor__layout">
      <div class="mochy-module-editor__layout-head">
        <span class="mochy-module-editor__section-label">
          {editLandscape ? "Landscape" : "Portrait"} layout · {editLayout.length} blocks
        </span>
        <select aria-label="Add block kind" onchange={(event) => {
          const select = event.currentTarget as HTMLSelectElement;
          if (select.value) addChildKind(select.value as MochySkinBlockKind);
          select.value = "";
        }}>
          <option value="">+ Add block…</option>
          {#each KINDS as kind (kind)}
            <option value={kind}>{kind}</option>
          {/each}
        </select>
      </div>

      <div class="mochy-module-editor__blocks">
        {#each editLayout as block, index (block.id)}
          <MochyModuleBlockEditor
            {block}
            onChange={(next) => updateBlock(index, next)}
            onRemove={() => removeBlock(index)}
            onMove={(delta) => moveBlock(index, delta)}
            canMoveUp={index > 0}
            canMoveDown={index < editLayout.length - 1}
          />
        {/each}
        <button type="button" class="mochy-module-editor__add" onclick={addBlock}>+ top-level block</button>
      </div>
    </section>
  </div>
</div>
