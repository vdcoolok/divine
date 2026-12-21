<script lang="ts">
  import Icon from "./Icon.svelte";
  import {
    acceptUpdate,
    dismissForSession,
    formatUpdateSize,
    ignoreToday,
    updateState,
  } from "../update.svelte.ts";

  const info = $derived(updateState.info);
  const busy = $derived(
    updateState.phase === "downloading" ||
      updateState.phase === "installing" ||
      updateState.phase === "restarting" ||
      updateState.phase === "permission",
  );
  const progress = $derived(Math.max(0, Math.min(100, updateState.progress)));
  const sizeLabel = $derived(info?.asset_size ? formatUpdateSize(info.asset_size) : "");
  const primaryLabel = $derived(
    updateState.phase === "permission"
      ? "Waiting for permission…"
      : updateState.phase === "downloading"
        ? `Downloading ${Math.round(progress)}%`
        : updateState.phase === "installing"
          ? "Installing…"
          : updateState.phase === "restarting"
            ? "Restarting…"
            : "Update now",
  );
  const statusText = $derived(
    updateState.phase === "permission"
      ? "Allow installs from Divine in Settings, then return here."
      : updateState.phase === "downloading"
        ? updateState.total > 0
          ? `${formatUpdateSize(updateState.downloaded)} of ${formatUpdateSize(updateState.total)}`
          : `${formatUpdateSize(updateState.downloaded)} downloaded`
        : updateState.phase === "installing"
          ? "Confirm the install in the Android prompt."
          : updateState.phase === "restarting"
            ? "Restarting with the new version."
            : "",
  );
</script>

{#if updateState.visible && info}
  <section
    class="update-card"
    aria-label={`Divine update available${info.latest_version ? `: version ${info.latest_version}` : ""}`}
    aria-live="polite"
  >
    <span class="uc-icon" class:spinning={busy} aria-hidden="true"><Icon name="sync" size={15} /></span>
    <div class="uc-copy">
      <div class="uc-title-row">
        <span class="uc-title">Update available</span>
        {#if info.latest_version}<span class="uc-chip">v{info.latest_version}</span>{/if}
      </div>
      {#if updateState.error}
        <span class="uc-sub error" role="alert">{updateState.error}</span>
      {:else if statusText}
        <span class="uc-sub">{statusText}</span>
      {:else if sizeLabel}
        <span class="uc-sub">{sizeLabel} download</span>
      {/if}
    </div>
    <div class="uc-actions">
      <button class="uc-btn primary" type="button" onclick={() => void acceptUpdate()} disabled={busy}>
        {primaryLabel}
      </button>
      <button class="uc-btn secondary" type="button" onclick={ignoreToday} disabled={busy}>
        Ignore for today
      </button>
      <button
        class="uc-close"
        type="button"
        aria-label="Dismiss until next launch"
        onclick={dismissForSession}
        disabled={busy}
      >
        <Icon name="close" size={13} />
      </button>
    </div>
    {#if busy}
      <span class="uc-progress" aria-hidden="true">
        <span style={`width:${progress}%`}></span>
      </span>
    {/if}
  </section>
{/if}

<style>
  .update-card {
    position: relative;
    width: min(100%, 540px);
    margin: 0 auto;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 7px 8px 7px 10px;
    overflow: hidden;
    border: 1px solid rgba(255, 255, 255, 0.09);
    border-radius: 16px;
    background: linear-gradient(180deg, rgba(32, 32, 32, 0.94), rgba(18, 18, 18, 0.95));
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.07),
      0 12px 28px rgba(0, 0, 0, 0.42);
    backdrop-filter: blur(calc(20px * var(--bg-blur-scale, 1))) saturate(1.3);
    -webkit-backdrop-filter: blur(calc(20px * var(--bg-blur-scale, 1))) saturate(1.3);
    color: var(--text, #f2f2ee);
    animation: uc-in 300ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .uc-icon {
    width: 28px;
    height: 28px;
    flex: none;
    display: grid;
    place-items: center;
    border: 1px solid rgba(255, 69, 58, 0.18);
    border-radius: 10px;
    background: rgba(255, 69, 58, 0.13);
    color: var(--accent-red, #ff453a);
  }

  .uc-icon.spinning :global(svg) {
    animation: uc-spin 1.1s linear infinite;
  }

  .uc-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .uc-title-row {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .uc-title {
    font-size: 13px;
    font-weight: 800;
    letter-spacing: -0.01em;
    line-height: 1.2;
    white-space: nowrap;
  }

  .uc-chip {
    flex: none;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    color: rgba(242, 242, 238, 0.8);
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.3px;
    line-height: 1.35;
  }

  .uc-sub {
    overflow: hidden;
    color: rgba(242, 242, 238, 0.5);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .uc-sub.error {
    color: #ff746c;
  }

  .uc-actions {
    flex: none;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .uc-btn {
    height: 30px;
    padding: 0 12px;
    border: 1px solid transparent;
    border-radius: 10px;
    font: inherit;
    font-size: 12px;
    font-weight: 800;
    letter-spacing: -0.005em;
    white-space: nowrap;
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      background-color 160ms ease,
      border-color 160ms ease,
      color 160ms ease,
      opacity 140ms ease;
  }

  .uc-btn:active:not(:disabled) {
    transform: scale(0.96);
  }

  .uc-btn.primary {
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow:
      0 4px 12px rgba(0, 0, 0, 0.28),
      inset 0 1px 0 rgba(255, 255, 255, 0.8);
  }

  .uc-btn.secondary {
    border-color: rgba(255, 255, 255, 0.08);
    background: rgba(255, 255, 255, 0.055);
    color: rgba(242, 242, 238, 0.8);
  }

  .uc-close {
    width: 28px;
    height: 28px;
    flex: none;
    display: grid;
    place-items: center;
    padding: 0;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: rgba(242, 242, 238, 0.42);
    cursor: pointer;
    transition:
      transform 120ms cubic-bezier(0.2, 0, 0, 1),
      background-color 140ms ease,
      color 140ms ease,
      opacity 140ms ease;
  }

  .uc-close:active:not(:disabled) {
    transform: scale(0.92);
  }

  .uc-btn:disabled,
  .uc-close:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .uc-progress {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: rgba(255, 255, 255, 0.06);
    pointer-events: none;
  }

  .uc-progress span {
    display: block;
    height: 100%;
    border-radius: 0 2px 2px 0;
    background: var(--accent-red, #ff453a);
    transition: width 160ms linear;
  }

  @media (hover: hover) and (pointer: fine) {
    .uc-btn.primary:hover:not(:disabled) {
      background: #ffffff;
    }

    .uc-btn.secondary:hover:not(:disabled) {
      border-color: rgba(255, 255, 255, 0.13);
      background: rgba(255, 255, 255, 0.09);
      color: var(--text, #f2f2ee);
    }

    .uc-close:hover:not(:disabled) {
      background: rgba(255, 255, 255, 0.07);
      color: var(--text, #f2f2ee);
    }
  }

  @media (max-width: 640px) {
    .update-card {
      flex-wrap: wrap;
      row-gap: 8px;
      padding: 7px 8px 7px 9px;
    }

    .uc-copy {
      flex: 1 1 calc(100% - 40px);
    }

    .uc-actions {
      width: 100%;
    }

    .uc-btn.primary,
    .uc-btn.secondary {
      flex: 1;
      min-width: 0;
    }

    .uc-close {
      margin-left: 1px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .update-card,
    .uc-icon.spinning :global(svg) {
      animation: none;
    }

    .uc-btn,
    .uc-close,
    .uc-progress span {
      transition: none;
    }
  }

  @keyframes uc-in {
    from {
      opacity: 0;
      transform: translateY(-6px) scale(0.98);
    }

    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes uc-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
