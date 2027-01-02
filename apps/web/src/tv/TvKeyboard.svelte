<script lang="ts">
  import Icon from "../lib/components/Icon.svelte";

  let {
    value = "",
    onchar = (_c: string) => {},
    onbackspace = () => {},
    onclear = () => {},
    onsubmit = () => {},
    onclose = () => {},
  }: {
    value?: string;
    onchar?: (c: string) => void;
    onbackspace?: () => void;
    onclear?: () => void;
    onsubmit?: () => void;
    onclose?: () => void;
  } = $props();

  const rows: string[][] = [
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-"],
    ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
    ["a", "s", "d", "f", "g", "h", "j", "k", "l", "'"],
    ["z", "x", "c", "v", "b", "n", "m", ".", "&"],
  ];
</script>

<div class="tv-kb-layer" data-tv-modal role="dialog" aria-modal="true" aria-label="Search keyboard">
  <div class="tv-kb">
    <div class="tv-kb-head">
      <div>
        <p class="tv-eyebrow">Search</p>
        <h2>Type what you want to hear</h2>
      </div>
      <button type="button" class="tv-kb-close tv-focusable" onclick={onclose} aria-label="Close keyboard">
        <Icon name="close" size={26} />
      </button>
    </div>

    <div class="tv-kb-preview" aria-live="polite">
      <Icon name="search" size={28} />
      <span class:tv-kb-placeholder={!value}>{value || "Search songs, artists, albums..."}</span>
      <span class="tv-kb-caret" aria-hidden="true"></span>
      {#if value}
        <button type="button" class="tv-kb-clear-inline tv-focusable" onclick={onclear}>Clear</button>
      {/if}
    </div>

    <div class="tv-kb-rows">
      {#each rows as row, r}
        <div class="tv-kb-row" class:tv-kb-row-short={r === 2}>
          {#each row as key}
            <button
              type="button"
              class="tv-kb-key tv-focusable"
              data-tv-default={r === 0 && key === "1" ? "" : undefined}
              onclick={() => onchar(key)}
            >
              {key}
            </button>
          {/each}
        </div>
      {/each}
    </div>

    <div class="tv-kb-actions">
      <button
        type="button"
        class="tv-kb-action tv-kb-space tv-focusable"
        onclick={() => onchar(" ")}
      >
        Space
      </button>
      <button type="button" class="tv-kb-action tv-focusable" onclick={onbackspace}>
        <Icon name="back" size={22} />
        Backspace
      </button>
      <button type="button" class="tv-kb-action tv-focusable" onclick={onclear}>
        <Icon name="trash" size={22} />
        Clear
      </button>
      <button type="button" class="tv-kb-action tv-kb-go tv-focusable" onclick={onsubmit}>
        <Icon name="search" size={22} />
        Search
      </button>
    </div>
  </div>
</div>

<style>
  .tv-kb-layer {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: grid;
    place-items: center;
    padding: 3vh 4vw;
    background: rgba(4, 4, 6, 0.78);
    backdrop-filter: blur(22px);
  }

  .tv-kb {
    width: min(1120px, 92vw);
    max-height: 94vh;
    overflow: auto;
    border-radius: 30px;
    padding: 26px 30px 28px;
    background: linear-gradient(165deg, rgba(28, 28, 32, 0.98), rgba(12, 12, 15, 0.98));
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 30px 90px rgba(0, 0, 0, 0.7);
    color: var(--text, #f2f2ee);
  }

  .tv-kb-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 20px;
    margin-bottom: 16px;
  }

  .tv-eyebrow {
    margin: 0 0 4px;
    font-size: 14px;
    font-weight: 700;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--accent-red, #ff5a4f);
  }

  h2 {
    margin: 0;
    font-size: clamp(22px, 3vw, 32px);
    font-weight: 750;
    letter-spacing: -0.02em;
  }

  .tv-kb-close {
    display: grid;
    place-items: center;
    width: 50px;
    height: 50px;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.16);
    background: rgba(255, 255, 255, 0.07);
    color: inherit;
  }

  .tv-kb-preview {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 58px;
    padding: 10px 18px;
    margin-bottom: 18px;
    border-radius: 16px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.12);
    font-size: 24px;
    font-weight: 650;
    letter-spacing: -0.01em;
  }

  .tv-kb-preview > span:first-of-type {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tv-kb-placeholder {
    color: rgba(255, 255, 255, 0.4);
    font-weight: 550;
  }

  .tv-kb-caret {
    width: 2px;
    height: 26px;
    background: var(--accent-red, #ff5a4f);
    border-radius: 2px;
    animation: tv-caret 1s steps(2) infinite;
  }

  @keyframes tv-caret {
    50% {
      opacity: 0;
    }
  }

  .tv-kb-clear-inline {
    flex: none;
    padding: 8px 14px;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.16);
    background: rgba(255, 255, 255, 0.07);
    color: inherit;
    font-size: 16px;
    font-weight: 650;
  }

  .tv-kb-rows {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .tv-kb-row {
    display: flex;
    justify-content: center;
    gap: 9px;
  }

  .tv-kb-key {
    flex: 0 1 84px;
    min-width: 48px;
    height: 62px;
    border-radius: 14px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    background: rgba(255, 255, 255, 0.065);
    color: inherit;
    font-size: 24px;
    font-weight: 700;
    text-transform: uppercase;
    transition: background 120ms ease, transform 120ms ease;
  }

  .tv-kb-actions {
    display: flex;
    justify-content: center;
    gap: 12px;
    margin-top: 18px;
    flex-wrap: wrap;
  }

  .tv-kb-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 150px;
    height: 58px;
    padding: 0 22px;
    border-radius: 14px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: rgba(255, 255, 255, 0.07);
    color: inherit;
    font-size: 19px;
    font-weight: 700;
  }

  .tv-kb-space {
    min-width: 280px;
  }

  .tv-kb-go {
    background: var(--accent-red, #ff453a);
    border-color: transparent;
    color: #140303;
  }
</style>
