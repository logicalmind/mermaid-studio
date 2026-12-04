/**
 * Regenerates public/THIRD-PARTY-NOTICES.txt (the full license texts, served with
 * the site) and src/generated/third-party-notices.json (the inventory the in-app
 * About dialog renders).
 *
 * Every package reachable from a runtime dependency is bundled into `dist/`, so
 * MIT/BSD/ISC-style "the above copyright notice and this permission notice shall
 * be included in all copies" clauses apply to the built site, not just to the
 * repository.
 *
 * Usage: node scripts/collect-notices.mjs
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

/** Direct runtime dependencies: everything else is reached through them. */
const runtimeDeps = Object.keys(manifest.dependencies ?? {});

function resolvePackage(name, fromDir) {
  let dir = fromDir;
  for (;;) {
    const candidate = `node_modules/${dir ? `${dir}/` : ''}${name}`;
    if (lock[candidate]) return candidate;
    const cut = dir.lastIndexOf('/');
    if (cut < 0) break;
    dir = dir.slice(0, cut);
  }
  const top = `node_modules/${name}`;
  return lock[top] ? top : null;
}

/** npm-style resolution of the whole reachable runtime graph. */
function reachable() {
  const seen = new Set();
  const queue = runtimeDeps.map((name) => ({ name, from: '' }));
  while (queue.length) {
    const { name, from } = queue.shift();
    const key = resolvePackage(name, from);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    // npm marks a node dev when nothing needs it at runtime; those nodes and
    // everything below them are not in the bundle.
    if (lock[key].dev) continue;
    const parent = key.replace(/^node_modules\//, '');
    for (const dep of Object.keys(lock[key].dependencies ?? {})) queue.push({ name: dep, from: parent });
  }
  return [...seen].filter((key) => !lock[key].dev);
}

const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense|ofl)([-_.].*)?$/i;
// Only real notices: `Copyright (c)`, `Copyright ©` or `Copyright 2024` —
// EPL-style texts also use the word "copyright" in prose.
const COPYRIGHT_LINE = /Copyright(?:\s*\([cC]\)|\s*©|\s+\d{4})[^\n\r]*/;

function licenseFiles(dir) {
  try {
    return readdirSync(dir)
      .filter((file) => LICENSE_FILE.test(file) && statSync(join(dir, file)).isFile())
      .sort();
  } catch {
    return [];
  }
}

function copyrightOf(text) {
  const match = COPYRIGHT_LINE.exec(text);
  return match ? match[0].trim().replace(/\s+/g, ' ').slice(0, 160) : '';
}

/** A few packages omit `license` from package.json but ship the text; name it. */
function detectLicense(text) {
  if (/MIT License|Permission is hereby granted, free of charge/i.test(text)) return 'MIT';
  if (/Apache License.*Version 2\.0/is.test(text)) return 'Apache-2.0';
  if (/Redistribution and use in source and binary forms/i.test(text)) return 'BSD-style';
  if (/ISC License|Permission to use, copy, modify, and\/?or distribute/i.test(text)) return 'ISC';
  return 'SEE LICENSE TEXT';
}

function homepageOf(dir) {
  try {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
    return String(pkg.homepage || repo || '')
      .replace(/^git\+/, '')
      .replace(/\.git$/, '')
      .replace(/^git:\/\//, 'https://');
  } catch {
    return '';
  }
}

const keys = reachable().sort((a, b) => a.replace('node_modules/', '').localeCompare(b.replace('node_modules/', '')));

const inventory = [];
const sections = [];
const missing = [];

for (const key of keys) {
  const name = key.replace(/^node_modules\//, '');
  const dir = join(root, key);
  const files = licenseFiles(dir);
  const texts = files.map((file) => ({ file, raw: readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n').trimEnd() }));
  const declared = lock[key].license;
  const license =
    (typeof declared === 'string' && declared) ||
    (texts.length ? detectLicense(texts[0].raw) : 'UNKNOWN');
  if (!files.length) missing.push(`${name}@${lock[key].version}`);

  inventory.push({
    name,
    version: lock[key].version,
    license,
    copyright: texts.length ? copyrightOf(texts[0].raw) : '',
    url: homepageOf(dir),
  });
  sections.push(
    `${'='.repeat(78)}\n${name}@${lock[key].version}\nlicense: ${license}${texts.map(({ file, raw }) => `\n\n--- ${file} ---\n${raw}`).join('')}\n`,
  );
}

const banner = `THIRD-PARTY SOFTWARE NOTICES AND INFORMATION

Mermaid Studio bundles the third-party packages listed below into its build
output (dist/). Each remains the property of its respective copyright holders.
Every license that ships with these packages requires its notice to accompany
distributions of the software, so the full texts are reproduced here and served
alongside the application.

Mermaid Studio's own source is under the MIT license, see LICENSE in the
repository. "mermaid" and the mermaid project are the property of the mermaid-js
organization; this application is an independent client, not affiliated with,
sponsored or endorsed by them.

Generated by scripts/collect-notices.mjs from package-lock.json. Do not edit.

Packages:
${inventory.map((i) => `  ${i.name}@${i.version}  ${i.license}`).join('\n')}

${'='.repeat(78)}

`;

const out = join(root, 'public', 'THIRD-PARTY-NOTICES.txt');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, banner + sections.join('\n'));

// The dialog reads this from the bundle, so it needs no extra request and works
// however the site is hosted.
const inventoryFile = join(root, 'src', 'generated', 'third-party-notices.json');
mkdirSync(dirname(inventoryFile), { recursive: true });
writeFileSync(
  inventoryFile,
  `${JSON.stringify({ generatedBy: 'scripts/collect-notices.mjs', packages: inventory }, null, 2)}\n`,
);

if (!existsSync(out)) throw new Error('notices file was not written');
const digest = createHash('sha256').update(readFileSync(out)).digest('hex').slice(0, 12);
console.log(`packages: ${inventory.length}  notices: ${(readFileSync(out).length / 1024).toFixed(0)}K  sha256:${digest}`);
if (missing.length) console.log(`packages with no license file:\n${missing.map((m) => `  ${m}`).join('\n')}`);
