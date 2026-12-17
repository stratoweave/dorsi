<script lang="ts">
  import { tick, type Snippet } from 'svelte';

  interface Props {
    open?: boolean;
    title: string;
    /** A line under the title, such as how many there are. */
    subtitle?: string;
    /** Buttons beside Close, in the head. */
    actions?: Snippet;
    children?: Snippet;
    onclose?: () => void;
  }

  let { open = false, title, subtitle = '', actions, children, onclose }: Props = $props();

  let dialog: HTMLDialogElement | null = $state(null);
  let closeButton: HTMLButtonElement | null = $state(null);
  const id = $props.id();

  // showModal() traps focus and gives it back to the opener on close
  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      void tick().then(() => closeButton?.focus());
    } else if (!open && dialog.open) {
      dialog.close();
    }
  });

  function handleCancel(event: Event): void {
    // Escape: the parent flips `open`, not the browser
    event.preventDefault();
    onclose?.();
  }

  function handleBackdropClick(event: MouseEvent): void {
    if (event.target === dialog) onclose?.();
  }
</script>

<dialog bind:this={dialog} class="dialog" aria-labelledby="{id}-title" oncancel={handleCancel} onclick={handleBackdropClick}>
  {#if open}
    <div class="dialog__panel card">
      <div class="dialog__head">
        <div class="dialog__titles">
          <h2 id="{id}-title">{title}</h2>
          {#if subtitle}<p>{subtitle}</p>{/if}
        </div>
        <div class="dialog__actions">
          {@render actions?.()}
          <button class="btn btn-ghost btn-sm" type="button" bind:this={closeButton} onclick={() => onclose?.()}>Close</button>
        </div>
      </div>
      <div class="dialog__body">
        {@render children?.()}
      </div>
    </div>
  {/if}
</dialog>

<style>
  .dialog {
    padding: 1.5rem;
    border: 0;
    background: transparent;
    color: inherit;
    max-width: 100vw;
    max-height: 100vh;
  }

  .dialog::backdrop {
    background: rgb(var(--sw-navy-rgb) / 0.8);
    animation: dialog-fade var(--sw-dur-base) var(--sw-ease);
  }

  .dialog__panel {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    width: min(calc(100vw - 3rem), 56rem);
    max-height: calc(100vh - 3rem);
    border: 1px solid var(--sw-border-default);
    background: var(--sw-bg-surface);
    box-shadow: var(--sw-shadow-elevated);
    animation: dialog-pop var(--sw-dur-base) var(--sw-ease);
  }

  @keyframes dialog-fade {
    from { opacity: 0; }
    to   { opacity: 1; }
  }

  @keyframes dialog-pop {
    from { opacity: 0; transform: translateY(8px) scale(0.98); }
    to   { opacity: 1; transform: none; }
  }

  .dialog__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 18px;
    border-bottom: 1px solid var(--sw-border-subtle);
  }

  .dialog__titles h2 {
    font-size: 16px;
  }

  .dialog__titles p {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--sw-text-muted);
  }

  .dialog__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .dialog__body {
    display: grid;
    align-content: start;
    gap: 12px;
    padding: 16px 18px 18px;
    overflow: auto;
  }

  @media (max-width: 720px) {
    .dialog {
      padding: 0.75rem;
    }

    .dialog__panel {
      width: calc(100vw - 1.5rem);
      max-height: calc(100vh - 1.5rem);
    }
  }
</style>
