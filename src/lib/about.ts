import inventory from '../generated/third-party-notices.json';
import { closeModal, openModal, type DialogElement } from './dialog';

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
  dialog: DialogElement;
  list: HTMLElement;
  count: HTMLElement;
  filter: HTMLInputElement;
  close: HTMLElement;
}

function applyFilter(els: AboutElements): void {
  const needle = els.filter.value.trim().toLowerCase();
  for (const item of els.list.children) {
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
  els.button.addEventListener('click', () => openModal(els.dialog));
  els.close.addEventListener('click', () => closeModal(els.dialog));
  // Reset the filter once the dialog is closed, so reopening starts clean.
  els.dialog.addEventListener('close', () => {
    els.filter.value = '';
    applyFilter(els);
  });
}
