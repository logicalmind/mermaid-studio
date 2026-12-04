import inventory from '../generated/third-party-notices.json';

/**
 * The About dialog is generated from the resolved install tree by
 * `scripts/collect-notices.mjs`, so it can never drift from what is actually
 * bundled. Full license texts live in public/THIRD-PARTY-NOTICES.txt, which the
 * dialog links to; the inventory is imported so the list works offline, at any
 * base path, and without an extra request.
 */

interface NotaryPackage {
  name: string;
  version: string;
  license: string;
  copyright: string;
  url: string;
}

const packages = (inventory.packages as NotaryPackage[]).slice().sort((a, b) => a.name.localeCompare(b.name));

/** Licenses that need a visible note: the permissive alternative is the one used. */
const DUAL_LICENSED: Record<string, true> = {
  '(MPL-2.0 OR Apache-2.0)': true,
  'EPL-2.0 OR GPL-3.0-or-later': true,
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function row(pkg: NotaryPackage): string {
  const home = pkg.url ? ` href="${escapeHtml(pkg.url)}" rel="noopener"` : '';
  const dual = DUAL_LICENSED[pkg.license]
    ? '<span class="about-flag" title="Dual licensed; used under the permissive alternative">dual</span>'
    : '';
  const hay = `${pkg.name} ${pkg.license}`.toLowerCase();
  return `<li class="about-row" data-hay="${escapeHtml(hay)}">
    <a class="about-name"${home}>${escapeHtml(pkg.name)}</a>
    <span class="about-version">${escapeHtml(pkg.version)}</span>
    <span class="about-license">${escapeHtml(pkg.license)}</span>${dual}
    ${pkg.copyright ? `<span class="about-copyright">${escapeHtml(pkg.copyright)}</span>` : ''}
  </li>`;
}

export interface AboutElements {
  button: HTMLElement;
  dialog: HTMLElement;
  list: HTMLElement;
  count: HTMLElement;
  filter: HTMLInputElement;
  close: HTMLElement;
}

let lastFocus: HTMLElement | null = null;

function openDialog(els: AboutElements): void {
  lastFocus = document.activeElement as HTMLElement | null;
  els.dialog.hidden = false;
  els.close.focus();
}

function closeDialog(els: AboutElements): void {
  els.dialog.hidden = true;
  els.filter.value = '';
  applyFilter(els);
  lastFocus?.focus();
  lastFocus = null;
}

function applyFilter(els: AboutElements): void {
  const needle = els.filter.value.trim().toLowerCase();
  for (const item of Array.from(els.list.children)) {
    const el = item as HTMLElement;
    el.hidden = needle !== '' && !(el.dataset.hay ?? '').includes(needle);
  }
}

export function initAbout(els: AboutElements): void {
  const counts: Record<string, number> = {};
  for (const pkg of packages) counts[pkg.license] = (counts[pkg.license] ?? 0) + 1;
  const summary = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([license, n]) => `${n} × ${license}`)
    .join(', ');
  els.count.textContent = `${packages.length} packages bundled: ${summary}.`;
  els.list.innerHTML = packages.map(row).join('');

  els.filter.addEventListener('input', () => applyFilter(els));
  els.button.addEventListener('click', () => openDialog(els));
  els.close.addEventListener('click', () => closeDialog(els));
  els.dialog.addEventListener('click', (event) => {
    if (!(event.target as HTMLElement).closest('.about-panel')) closeDialog(els);
  });
}

/** Escape closes the dialog; returns true when the keystroke was consumed. */
export function closeAboutOnEscape(els: AboutElements): boolean {
  if (els.dialog.hidden) return false;
  closeDialog(els);
  return true;
}
