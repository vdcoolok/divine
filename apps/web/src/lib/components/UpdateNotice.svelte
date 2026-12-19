<script lang="ts">
  import Icon from "./Icon.svelte";
  import {
    acceptUpdate,
    dismissForSession,
    formatReleaseNotes,
    formatUpdateDate,
    formatUpdateSize,
    ignoreToday,
    updateState,
  } from "../update.svelte.ts";

  let { onLogin = false } = $props();

  const info = $derived(updateState.info);
  const busy = $derived(
    updateState.phase === "downloading" ||
      updateState.phase === "installing" ||
      updateState.phase === "restarting" ||
      updateState.phase === "permission",
  );
  const notesHtml = $derived(info?.notes ? formatReleaseNotes(info.notes) : "");
  const sizeLabel = $derived(info?.asset_size ? formatUpdateSize(info.asset_size) : "");
  const dateLabel = $derived(info?.published_at ? formatUpdateDate(info.published_at) : "");
  const primaryLabel = $derived(
    updateState.phase === "permission"
      ? "Waiting for permission…"
      : updateState.phase === "downloading"
        ? `Downloading ${Math.round(updateState.progress)}%`
        : updateState.phase === "installing"
          ? "Installing…"
          : updateState.phase === "restarting"
            ? "Restarting…"
            : "Update now",
  );
  const statusText = $derived(
    updateState.phase === "permission"
      ? "Allow Divine to install apps, then return here."
      : updateState.phase === "downloading"
        ? updateState.total > 0
          ? `${formatUpdateSize(updateState.downloaded)} of ${formatUpdateSize(updateState.total)}`
          : `${formatUpdateSize(updateState.downloaded)} downloaded`
        : updateState.phase === "installing"
          ? "Confirm the install in the Android prompt."
          : updateState.phase === "restarting"
            ? "Divine is restarting with the new version."
            : "",
  );
</script>

{#if updateState.visible && info}
  <aside
    class="update-notice"
    class:on-login={onLogin}
    role="dialog"
    aria-label={`Divine update available${info.latest_version ? `: ${info.latest_version}` : ""}`}
    aria-live="polite"
  >
    <header class="un-head">
      <span class="un-icon" aria-hidden="true"><Icon name="sync" size={17} /></span>
      <div class="un-heading">
        <span class="un-kicker">Update available</span>
        <span class="un-title">{info.title || `Divine ${info.latest_version}`}</span>
      </div>
      <button
        class="un-x"
        type="button"
        aria-label="Close until next launch"
        onclick={dismissForSession}
        disabled={busy}
      >
        <Icon name="close" size={15} />
      </button>
    </header>

    <div class="un-meta">
      {#if info.latest_version}<span>v{info.latest_version}</span>{/if}
      {#if sizeLabel}<span class="un-dot" aria-hidden="true"></span><span>{sizeLabel}</span>{/if}
      {#if dateLabel}<span class="un-dot" aria-hidden="true"></span><span>{dateLabel}</span>{/if}
    </div>

    {#if notesHtml}
      <div class="un-notes">{@html notesHtml}</div>
    {/if}

    {#if statusText}
      <div class="un-progress">
        <div class="un-bar" aria-hidden="true">
          <span style={`width:${Math.max(0, Math.min(100, updateState.progress))}%`}></span>
        </div>
        <span class="un-status">{statusText}</span>
      </div>
    {/if}

    {#if updateState.error}
      <div class="un-error" role="alert">{updateState.error}</div>
    {/if}

    <div class="un-actions">
      <button class="un-primary" type="button" onclick={() => void acceptUpdate()} disabled={busy}>
        {primaryLabel}
      </button>
      <button class="un-secondary" type="button" onclick={ignoreToday} disabled={busy}>
        Ignore for today
      </button>
    </div>
    <p class="un-foot">Close hides it until next launch. Ignore for today hides it until tomorrow.</p>
  </aside>
{/if}

<style>
  .update-notice {
    position: fixed;
    right: calc(84px + env(safe-area-inset-right, 0px));
    bottom: calc(18px + env(safe-area-inset-bottom, 0px));
    z-index: 150;
    width: min(392px, calc(100vw - 24px));
    max-height: min(74vh, 580px);
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border-radius: 24px;
    background: linear-gradient(180deg, rgba(28, 28, 28, 0.97), rgba(15, 15, 15, 0.97));
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.08),
      0 0 0 1px var(--border, #262626),
      0 22px 54px rgba(0, 0, 0, 0.66);
    backdrop-filter: blur(24px) saturate(150%);
    -webkit-backdrop-filter: blur(24px) saturate(150%);
    color: var(--text, #f2f2ee);
    animation: un-rise 340ms cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .update-notice.on-login {
    top: calc(14px + env(safe-area-inset-top, 0px));
    right: calc(16px + env(safe-area-inset-right, 0px));
    bottom: auto;
    max-height: min(62vh, 540px);
  }

  .un-head {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: none;
  }

  .un-icon {
    width: 36px;
    height: 36px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 12px;
    background: rgba(255, 69, 58, 0.14);
    color: var(--accent-red, #ff453a);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
  }

  .un-heading {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .un-kicker {
    font-size: 10px;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 1.7px;
    text-transform: uppercase;
    color: var(--accent-red, #ff453a);
  }

  .un-title {
    font-size: 17px;
    font-weight: 800;
    line-height: 1.2;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .un-x {
    width: 32px;
    height: 32px;
    flex: none;
    display: grid;
    place-items: center;
    border: none;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.05);
    color: var(--text-2, #8c8c87);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease, transform 120ms ease;
  }

  .un-x:active:not(:disabled) {
    transform: scale(0.92);
    color: var(--text, #f2f2ee);
  }

  .un-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 7px;
    flex: none;
    font-size: 12px;
    font-weight: 700;
    color: var(--text-2, #8c8c87);
  }

  .un-dot {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: var(--accent-red, #ff453a);
    opacity: 0.75;
  }

  .un-notes {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 10px 12px;
    border-radius: 15px;
    background: var(--recessed, #030303);
    box-shadow: var(--shadow-dn, inset 0 2px 6px #000000);
    font-size: 13px;
    line-height: 1.5;
    color: var(--text, #f2f2ee);
    scrollbar-width: thin;
    scrollbar-color: #343434 transparent;
    user-select: text;
    -webkit-user-select: text;
  }

  .un-notes :global(.un-h) {
    margin: 12px 0 5px;
    font-size: 13px;
    font-weight: 800;
    line-height: 1.3;
    color: var(--text, #f2f2ee);
  }

  .un-notes :global(.un-h1) {
    margin-top: 0;
    font-size: 16px;
    color: var(--accent-red, #ff453a);
  }

  .un-notes :global(.un-h2) {
    font-size: 14px;
  }

  .un-notes :global(p) {
    margin: 0 0 8px;
  }

  .un-notes :global(p:last-child) {
    margin-bottom: 0;
  }

  .un-notes :global(ul) {
    margin: 0 0 8px;
    padding-left: 18px;
  }

  .un-notes :global(li) {
    margin: 2px 0;
  }

  .un-notes :global(blockquote) {
    margin: 0 0 8px;
    padding: 6px 9px;
    border-left: 2px solid var(--accent-red, #ff453a);
    background: rgba(255, 255, 255, 0.03);
    border-radius: 0 8px 8px 0;
    color: var(--text-2, #8c8c87);
  }

  .un-notes :global(code) {
    padding: 1px 4px;
    border-radius: 5px;
    background: rgba(255, 255, 255, 0.08);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
  }

  .un-notes :global(a) {
    color: var(--accent-red, #ff453a);
    text-decoration: none;
  }

  .un-notes :global(hr) {
    border: none;
    height: 1px;
    margin: 10px 0;
    background: var(--border, #262626);
  }

  .un-notes :global(.un-table-wrap) {
    margin: 0 0 8px;
    overflow-x: auto;
  }

  .un-notes :global(.un-table) {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }

  .un-notes :global(.un-table th),
  .un-notes :global(.un-table td) {
    padding: 4px 6px;
    border: 1px solid var(--border, #262626);
    text-align: left;
    vertical-align: top;
  }

  .un-notes :global(.un-table th) {
    background: rgba(255, 255, 255, 0.04);
    font-weight: 800;
  }

  .un-progress {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .un-bar {
    height: 5px;
    overflow: hidden;
    border-radius: 99px;
    background: rgba(255, 255, 255, 0.08);
  }

  .un-bar span {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--accent-red, #ff453a);
    transition: width 160ms linear;
  }

  .un-status {
    font-size: 12px;
    font-weight: 700;
    color: var(--text-2, #8c8c87);
  }

  .un-error {
    flex: none;
    padding: 8px 10px;
    border-radius: 11px;
    background: rgba(255, 69, 58, 0.12);
    color: var(--accent-red, #ff453a);
    font-size: 12px;
    font-weight: 700;
    line-height: 1.35;
  }

  .un-actions {
    flex: none;
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .un-primary,
  .un-secondary,

  .un-primary {
    flex: 1;
    min-width: 0;
    background: var(--accent, #f2f2ee);
    color: var(--on-accent, #0a0a0a);
    box-shadow: var(--shadow-knob);
    padding: 0 12px;
  }

  .un-secondary {
    padding: 0 11px;
    background: var(--surface, #1a1a1a);
    color: var(--text, #f2f2ee);
    box-shadow: var(--shadow-up);
  }


  .un-primary:active:not(:disabled),
  .un-secondary:active:not(:disabled),

  .un-primary:disabled,
  .un-secondary:disabled,
  .un-x:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .un-foot {
    flex: none;
    margin: -2px 0 0;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--text-2, #8c8c87);
    text-align: center;
  }

  @media (hover: hover) and (pointer: fine) {
    .un-primary:hover:not(:disabled) {
      background: #ffffff;
    }
    .un-secondary:hover:not(:disabled) {
      background: #242424;
    }
    .un-x:hover:not(:disabled) {
      color: var(--text, #f2f2ee);
    }
  }

  @media (orientation: portrait), (max-width: 699px) {
    .update-notice:not(.on-login) {
      left: auto;
      right: calc(12px + env(safe-area-inset-right, 0px));
      bottom: calc(156px + env(safe-area-inset-bottom, 0px));
      width: min(392px, calc(100vw - 24px));
      max-height: min(60vh, 520px);
    }
  }

  @media (max-width: 560px) {
    .update-notice,
    .update-notice.on-login {
      left: calc(12px + env(safe-area-inset-left, 0px));
      right: calc(12px + env(safe-area-inset-right, 0px));
      width: auto;
      max-height: min(58vh, 500px);
    }
    .update-notice.on-login {
      top: calc(10px + env(safe-area-inset-top, 0px));
    }
    .un-actions {
      gap: 6px;
    }
    .un-primary {
      font-size: 12.5px;
    }
    .un-secondary {
      font-size: 12px;
      padding: 0 8px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .update-notice {
      animation: none;
    }
    .un-bar span {
      transition: none;
    }
  }

  @keyframes un-rise {
    from {
      opacity: 0;
      transform: translateY(14px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
</style>
