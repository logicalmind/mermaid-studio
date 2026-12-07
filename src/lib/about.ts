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

/** Object.groupBy is Baseline-newly-available 2024; declared locally so the
 * project can stay on the ES2023 lib. Runtime support is universal in the
 * support policy's browsers. */
declare global {
  interface ObjectConstructor {
    groupBy<T>(items: Iterable<T>, keyFn: (item: T) => string | number | undefined | null): Record<string, T[]>;
  }
}

const packages = (inventory.packages as NotaryPackage[]).toSorted((a, b) => a.name.localeCompare(b.name));

/** Licenses that need a visible note: the permissive alternative is the one used. */
const DUAL_LICENSED: Record<string, true> = {
  '(MPL-2.0 OR Apache-2.0)': true,
  'EPL-2.0 OR GPL-3.0-or-later': true,
};

/** 140 rows built with the DOM API instead of escaped string concatenation. */
function row(pkg: NotaryPackage): HTMLLIElement {
  const item = document.createElement('li');
  item.className = 'about-row';
  item.dataset.hay = `${pkg.name} ${pkg.license}`.toLowerCase();

  const name = document.createElement('a');
  name.className = 'about-name';
  name.textContent = pkg.name;
  if (pkg.url) {
    name.href = pkg.url;
    name.rel = 'noopener';
  }
  item.append(name);

  for (const [className, text] of [
    ['about-version', pkg.version],
    ['about-license', pkg.license],
  ] as const) {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    item.append(span);
  }

  if (DUAL_LICENSED[pkg.license]) {
    const flag = document.createElement('span');
    flag.className = 'about-flag';
    flag.title = 'Dual licensed; used under the permissive alternative';
    flag.textContent = 'dual';
    item.append(flag);
  }
  if (pkg.copyright) {
    const copy = document.createElement('span');
    copy.className = 'about-copyright';
    copy.textContent = pkg.copyright;
    item.append(copy);
  }
  return item;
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
  const counts = Object.groupBy(packages, (pkg) => pkg.license);
  const summary = Object.entries(counts)
    .toSorted((a, b) => b[1].length - a[1].length)
    .map(([license, group]) => `${group.length} × ${license}`)
    .join(', ');
  els.count.textContent = `${packages.length} packages bundled: ${summary}.`;
  els.list.replaceChildren(...packages.map(row));

  els.filter.addEventListener('input', () => applyFilter(els));
  els.button.addEventListener('click', () => openModal(els.dialog));
  els.close.addEventListener('click', () => closeModal(els.dialog));
  // Reset the filter once the dialog is closed, so reopening starts clean.
  els.dialog.addEventListener('close', () => {
    els.filter.value = '';
    applyFilter(els);
  });
}
