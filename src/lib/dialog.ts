/**
 * Modal dialogs in this app are native `<dialog>` elements opened with
 * `showModal()`, which already gives us the inert background, focus
 * containment, top-layer placement, `::backdrop`, Escape and focus return.
 *
 * The one behaviour the browser does not cover everywhere is light dismiss
 * (click/tap on the backdrop). `closedby="any"` does it declaratively but is
 * still limited-availability (no Safari), so browsers without it get the
 * pointer-geometry fallback below.
 */

export type DialogElement = HTMLDialogElement & { closedBy?: string };

/**
 * Light-dismiss fallback for browsers without `closedby` support.
 *
 * The test is the pointer position, not `event.target`: a `<dialog>` is also
 * the target of its own padding and of the gaps between its children, so a
 * target check would close on those clicks. Press *and* release must both be
 * outside, so a text-selection drag that ends on the backdrop does not dismiss.
 */
export function enableLightDismiss(root: ParentNode = document): void {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  for (const dialog of root.querySelectorAll<HTMLDialogElement>('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (event) => {
      pressedOutside = outside(dialog, event.clientX, event.clientY);
    });
    dialog.addEventListener('pointerup', (event) => {
      if (pressedOutside && outside(dialog, event.clientX, event.clientY)) dialog.close();
    });
  }
}

function outside(dialog: HTMLDialogElement, x: number, y: number): boolean {
  const rect = dialog.getBoundingClientRect();
  return x < rect.left || x > rect.right || y < rect.top || y > rect.bottom;
}

/**
 * Open a modal dialog without throwing when a stale `open` attribute or a
 * second click races the close.
 */
export function openModal(dialog: DialogElement): void {
  if (!dialog.open) dialog.showModal();
}

export function closeModal(dialog: DialogElement): void {
  if (dialog.open) dialog.close();
}

/** True while any dialog is open — used to suppress out-of-dialog UI. */
export function anyModalOpen(): boolean {
  return Boolean(document.querySelector('dialog[open]'));
}
