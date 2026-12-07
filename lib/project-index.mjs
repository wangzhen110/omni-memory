// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
/**
 * Project code index — scan, parse, store, query.
 *
 * Design boundary:
 *  - source files are the authority; this module only keeps locators;
 *  - `code_*` tables are a rebuildable cache, not notes;
 *  - exact lookup (path/symbol/route) stays SQL-first;
 *  - summaries are truncated, never source bodies.
 */

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseJavaScript } from './project-adapters/js.mjs';
import { parseGeneric, parseCtagsJson } from './project-adapters/generic.mjs';
import { parseOpenApi, parseGraphQL } from './project-adapters/api.mjs';
import { clearProjectScope, createProjectIndexSchema } from './project-schema.mjs';

const CODE_LANGS = new Map(Object.entries({
  '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascript',
  '.ts': 'typescript', '.tsx': 'typescript', '.mts': 'typescript', '.cts': 'typescript',
  '.py': 'python', '.go': 'go', '.rs': 'rust', '.java': 'java', '.kt': 'kotlin',
  '.cs': 'csharp', '.php': 'php', '.rb': 'ruby', '.swift': 'swift', '.dart': 'dart',
  '.c': 'c', '.h': 'c', '.cc': 'cpp', '.cpp': 'cpp', '.hpp': 'cpp',
  '.sh': 'shell', '.ps1': 'powershell', '.lua': 'lua', '.gd': 'gdscript',
  '.vue': 'vue', '.svelte': 'svelte',
}));
const SPEC_LANGS = new Map(Object.entries({ '.json': 'json', '.yaml': 'yaml', '.yml': 'yaml' }));
const DOC_EXT = new Set(['.md', '.mdx', '.txt', '.rst']);
const MANIFESTS = new Set(['package.json', 'go.mod', 'pyproject.toml', 'Cargo.toml', 'pom.xml', 'build.gradle', 'pubspec.yaml']);
// Only read extensions the index can actually represent. A checkout may carry
// thousands of screenshots/videos; hashing them before langOf() made a small
// codebase look like a 20k-file scan and blocked every query behind it.
const INDEXABLE_EXT = new Set([
  ...CODE_LANGS.keys(), ...SPEC_LANGS.keys(), ...DOC_EXT,
  '.graphql', '.gql', '.csproj',
]);
const SKIP_DIRS = new Set(['.git', '.hg', '.svn', 'node_modules', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.turbo', '.cache', 'target', 'vendor', 'obj', '.venv', 'venv', 'virtualenv', 'site-packages', '__pycache__', '.workbuddy', '.idea', '.vscode']);
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_FILES = 20_000;
const MAX_SYMBOLS_PER_FILE = 400;
const STALE_SAMPLE_LIMIT = 200;

function toPosix(value) {
  return String(value ?? '').replace(/\\/g, '/');
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function langOf(rel, buffer) {
  const ext = path.extname(rel).toLowerCase();
  if (CODE_LANGS.has(ext)) return { lang: CODE_LANGS.get(ext), kind: 'code' };
  if (DOC_EXT.has(ext)) return { lang: ext.slice(1), kind: 'doc' };
  if (MANIFESTS.has(path.basename(rel))) return { lang: path.basename(rel), kind: 'manifest' };
  if (SPEC_LANGS.has(ext) && looksLikeSpec(buffer)) return { lang: 'openapi', kind: 'spec' };
  if (SPEC_LANGS.has(ext)) return { lang: ext.slice(1), kind: 'data' };
  if (['.graphql', '.gql'].includes(ext)) return { lang: 'graphql', kind: 'spec' };
  return { lang: ext.slice(1) || 'text', kind: 'other' };
}

function looksLikeSpec(buffer) {
  const head = buffer.slice(0, Math.min(buffer.length, 400)).toString('utf8').trim();
  return /^openapi\s*:/im.test(head) || /"openapi"\s*:/i.test(head) || /"swagger"\s*:/i.test(head);
}

function isText(buffer) {
  if (!buffer.length) return true;
  const sample = buffer.slice(0, Math.min(buffer.length, 8000));
  return !sample.includes(0);
}

function countLines(text) {
  if (!text) return 0;
  let count = 1;
  for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') count += 1;
  return count;
}

function relative(root, file) {
  return toPosix(path.relative(root, file));
}

function walkFiles(root, options = {}) {
  const out = [];
  const missing = [];
  const errors = [];
  const io = options.io ?? {};
  const readDir = io.readdirSync ?? readdirSync;
  const statFile = io.statSync ?? statSync;
  const readFile = io.readFileSync ?? readFileSync;
  const knownPaths = options.knownPaths instanceof Set ? options.knownPaths : null;
  const noteError = (target, error, phase) => {
    errors.push({
      path: relative(root, target) || '.',
      phase,
      code: String(error?.code ?? 'UNKNOWN'),
      message: String(error?.message ?? error).slice(0, 200),
    });
  };
  const visit = dir => {
    let entries;
    try { entries = readDir(dir, { withFileTypes: true }); } catch (error) {
      // A vanished child directory is a real deletion; a permission/IO error
      // is not. Only the latter makes the scanned path set incomplete.
      if (String(error?.code ?? '') !== 'ENOENT' || dir === root) noteError(dir, error, 'readdir');
      return;
    }
    for (const entry of entries) {
      if (out.length >= (options.maxFiles ?? MAX_FILES)) return;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        if (entry.name.startsWith('.') && entry.name !== '.github') continue;
        visit(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!INDEXABLE_EXT.has(ext) && !MANIFESTS.has(entry.name) && !entry.name.endsWith('.csproj')) continue;
      let stat;
      try { stat = statFile(full); } catch (error) {
        if (String(error?.code ?? '') === 'ENOENT') missing.push(full);
        else noteError(full, error, 'stat');
        continue;
      }
      if (!stat.isFile()) continue;
      if (stat.size > (options.maxFileBytes ?? MAX_FILE_BYTES)) continue;
      const rel = relative(root, full);
      if (options.inventoryOnly && knownPaths?.has(rel)) {
        // Inventory for an already-indexed file is metadata-only. Reading its
        // body here made every unchanged directory card pay a full-file read.
        out.push({ path: rel, bytes: stat.size, mtimeMs: Math.trunc(stat.mtimeMs) });
        continue;
      }
      let buffer;
      try { buffer = readFile(full); } catch (error) {
        missing.push(full);
        if (String(error?.code ?? '') !== 'ENOENT') noteError(full, error, 'read');
        continue;
      }
      if (!isText(buffer)) continue;
      if (options.inventoryOnly) {
        out.push({ path: rel, bytes: stat.size, mtimeMs: Math.trunc(stat.mtimeMs) });
        continue;
      }
      const meta = langOf(rel, buffer);
      const file = {
        path: rel,
        abs: full,
        bytes: stat.size,
        mtimeMs: Math.trunc(stat.mtimeMs),
        sha256: sha256(buffer),
        lang: meta.lang,
        kind: meta.kind,
        text: '',
        loc: 0,
      };
      if (['code', 'spec', 'manifest', 'doc'].includes(meta.kind)) {
        try {
          file.text = buffer.toString('utf8').replace(/^\uFEFF/, '');
          file.loc = countLines(file.text);
        } catch { /* keep inventory without text */ }
      }
      out.push(file);
    }
  };
  visit(root);
  return { files: out, missing, errors, complete: errors.length === 0 };
}

function readManifest(root, file) {
  try {
    if (path.basename(file.path) === 'package.json') {
      const pkg = JSON.parse(file.text);
      return { kind: 'node', name: String((pkg.name ?? path.basename(path.dirname(file.path))) || 'root'), description: String(pkg.description ?? '') };
    }
    if (path.basename(file.path) === 'go.mod') {
      const name = file.text.match(/^module\s+([^\s]+)/m)?.[1] ?? '';
      return { kind: 'go', name, description: '' };
    }
    if (path.basename(file.path) === 'Cargo.toml') {
      const name = file.text.match(/^name\s*=\s*"([^"]+)"/m)?.[1] ?? '';
      return { kind: 'rust', name, description: '' };
    }
    if (path.basename(file.path) === 'pyproject.toml') {
      const name = file.text.match(/^name\s*=\s*"([^"]+)"/m)?.[1] ?? '';
      return { kind: 'python', name, description: '' };
    }
    if (path.basename(file.path) === 'pom.xml') {
      const name = file.text.match(/<artifactId>([^<]+)</)?.[1] ?? '';
      return { kind: 'java', name, description: '' };
    }
    if (path.basename(file.path) === 'build.gradle') return { kind: 'gradle', name: path.basename(path.dirname(file.path)) || 'root', description: '' };
    if (path.basename(file.path) === 'pubspec.yaml') {
      const name = file.text.match(/^name:\s*([^\s#]+)/m)?.[1] ?? '';
      return { kind: 'dart', name, description: '' };
    }
    if (path.extname(file.path).toLowerCase() === '.csproj') {
      const name = path.basename(file.path, '.csproj');
      return { kind: 'dotnet', name, description: '' };
    }
  } catch { /* invalid manifest still marks a module root */ }
  return { kind: 'generic', name: path.basename(path.dirname(file.path)) || 'root', description: '' };
}

function readmeDescription(root, module) {
  const candidates = ['README.md', 'README.txt', 'readme.md'];
  for (const name of candidates) {
    const full = path.join(root, module.rootPath === '.' ? '' : module.rootPath, name);
    if (!existsSync(full)) continue;
    try {
      const text = readFileSync(full, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
      const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
      const prose = lines.find(line => !line.startsWith('#') && !line.startsWith('![') && !line.startsWith('['));
      if (prose) return prose.replace(/[*_`>]/g, '').slice(0, 260);
    } catch { /* ignore */ }
  }
  return '';
}

function discoverModules(root, files) {
  const roots = new Map();
  const add = (rootPath, manifest, extra = {}) => {
    const posix = toPosix(rootPath || '.');
    if (!roots.has(posix)) {
      roots.set(posix, {
        rootPath: posix,
        key: `module:${posix === '.' ? 'root' : posix}`,
        name: extra.name || (posix === '.' ? 'root' : path.basename(posix)),
        kind: extra.kind || 'generic',
        manifest: manifest || '',
        description: extra.description || '',
      });
    }
  };
  for (const file of files) {
    const base = path.basename(file.path);
    const isManifest = MANIFESTS.has(base) || base.endsWith('.csproj');
    if (!isManifest) continue;
    const dir = path.dirname(file.path);
    const meta = readManifest(root, file);
    add(dir === '.' ? '.' : dir, file.path, meta);
  }
  // Every top-level source directory becomes a module when no manifest exists;
  // this keeps a plain folder tree searchable without pretending it is a package.
  if (!roots.size) {
    for (const file of files) {
      if (file.kind !== 'code') continue;
      const first = file.path.split('/')[0];
      if (first && !file.path.startsWith(`${first}/`)) add('.', '', { name: 'root', kind: 'generic' });
      else if (first) add(first, '', { name: first, kind: 'generic' });
    }
    if (!roots.size) add('.', '', { name: 'root', kind: 'generic' });
  }
  for (const module of roots.values()) {
    if (!module.description) module.description = readmeDescription(root, module);
  }
  const ordered = [...roots.values()].sort((a, b) => b.rootPath.length - a.rootPath.length);
  for (const file of files) {
    const owner = ordered.find(module => module.rootPath === '.' || file.path === module.rootPath || file.path.startsWith(`${module.rootPath}/`));
    file.moduleKey = owner?.key ?? 'module:root';
  }
  // Root fallback module for files outside every package.
  if (!roots.has('.')) {
    const hasUnassigned = files.some(file => file.moduleKey === 'module:root' && !ordered.some(module => module.rootPath === '.' && file.path.startsWith('.')));
    if (hasUnassigned || files.some(file => file.path.split('/').length === 1)) {
      add('.', '', { name: 'root', kind: 'generic' });
      for (const file of files) if (file.moduleKey === 'module:root') file.moduleKey = 'module:root';
    }
  }
  return [...roots.values()];
}

function parseFile(file) {
  if (!file.text) return { symbols: [], imports: [], apis: [], schemas: [] };
  if (['javascript', 'typescript'].includes(file.lang)) {
    return parseJavaScript(file.text, file.path);
  }
  if (file.kind === 'spec' && file.lang === 'openapi') {
    const value = parseOpenApi(file.text, file.path);
    return { symbols: value.schemas ?? [], imports: [], apis: value.apis ?? [], schemas: value.schemas ?? [] };
  }
  if (file.kind === 'spec' && file.lang === 'graphql') {
    const value = parseGraphQL(file.text, file.path);
    return { symbols: value.symbols ?? [], imports: [], apis: value.apis ?? [], schemas: [] };
  }
  if (file.kind === 'code') {
    return { ...parseGeneric(file.text, file.path, file.lang), schemas: [] };
  }
  return { symbols: [], imports: [], apis: [], schemas: [] };
}

function extVariants(base) {
  return [
    base,
    `${base}.js`, `${base}.mjs`, `${base}.cjs`, `${base}.ts`, `${base}.tsx`, `${base}.jsx`,
    `${base}.py`, `${base}.go`, `${base}.rs`, `${base}.java`, `${base}.cs`, `${base}.php`, `${base}.rb`,
    `${base}.gd`, `${base}.lua`,
  ];
}

function resolveImport(fromPath, specifier, filePaths) {
  const spec = String(specifier ?? '').trim();
  if (!spec || /^(?:node:|https?:|data:)/.test(spec)) return '';
  let base;
  if (spec.startsWith('.')) {
    base = toPosix(path.join(path.dirname(fromPath), spec));
  } else if (spec.startsWith('@/')) {
    base = toPosix(path.join('src', spec.slice(2)));
  } else {
    return `pkg:${spec}`;
  }
  for (const candidate of [...extVariants(base), `${base}/index.js`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (filePaths.has(candidate)) return `code:${candidate}`;
  }
  return `pkg:${spec}`;
}

function writeImportEdges(db, scope, file, parsed, filePaths) {
  for (const spec of parsed.imports ?? []) {
    const dst = resolveImport(file.path, spec.specifier, filePaths);
    if (!dst) continue;
    db.prepare(`INSERT OR IGNORE INTO code_edges (scope, src, dst, kind, source_ref, line)
      VALUES (?, ?, ?, 'imports', ?, ?)`)
      .run(scope, `code:${file.path}`, dst, `code:${file.path}#L${spec.line}:import`, spec.line);
  }
}

function routeRef(rel, line, method, route) {
  return `code:${rel}#L${line}:api:${String(method).toUpperCase()}:${route}`;
}

function specRef(rel, specRefValue) {
  return specRefValue || `spec:${rel}`;
}

function symbolRowsForApi(api, file) {
  if (!api) return null;
  return api;
}

function metaKey(scope, key) {
  return `project_index:${scope}:${key}`;
}

function readMeta(db, key) {
  try {
    return db.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? '';
  } catch { return ''; }
}

function writeMeta(db, key, value) {
  try { db.prepare('INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)').run(key, String(value)); } catch { /* best effort */ }
}

function fileStamp(root, row, io = {}) {
  const statFile = io.statSync ?? statSync;
  const readFile = io.readFileSync ?? readFileSync;
  try {
    const full = path.join(root, row.path);
    const stat = statFile(full);
    if (!stat.isFile()) return { stale: true, missing: true };
    let stale = Math.trunc(stat.mtimeMs) !== Number(row.mtime_ms) || stat.size !== Number(row.bytes);
    // mtime+size can be preserved by a checkout or a tool; when a sha is known,
    // compare content too so a silent code change never looks fresh.
    if (!stale && row.sha256) {
      try { stale = sha256(readFile(full)) !== row.sha256; } catch { stale = true; }
    }
    return { stale, missing: false };
  } catch {
    return { stale: true, missing: true };
  }
}

function stampCached(root, row, cache, io = {}) {
  if (!cache) return fileStamp(root, row, io);
  if (cache.has(row.path)) return cache.get(row.path);
  const stamp = fileStamp(root, row, io);
  cache.set(row.path, stamp);
  return stamp;
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, ch => `\\${ch}`);
}

function staleForPath(db, scope, root, pathValue, cache, io = {}) {
  if (!pathValue) return false;
  if (cache.has(pathValue)) return cache.get(pathValue).stale;
  let file = null;
  try { file = db.prepare('SELECT mtime_ms, bytes, sha256 FROM code_files WHERE scope = ? AND path = ?').get(scope, pathValue); } catch { /* no store */ }
  const value = fileStamp(root, { path: pathValue, mtime_ms: file?.mtime_ms ?? 0, bytes: file?.bytes ?? 0, sha256: file?.sha256 }, io);
  cache.set(pathValue, value);
  return value.stale;
}

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* statement may have closed it */ }
    throw error;
  }
}

function deleteFileRows(db, scope, pathValue, includeIncoming = false) {
  db.prepare('DELETE FROM code_symbols WHERE scope = ? AND path = ?').run(scope, pathValue);
  db.prepare('DELETE FROM code_apis WHERE scope = ? AND source_path = ?').run(scope, pathValue);
  const incoming = includeIncoming ? ' OR dst = ?' : '';
  const args = [scope, `code:${pathValue}`, `code:${pathValue}#%`];
  if (includeIncoming) args.push(`code:${pathValue}`);
  args.push(`code:${pathValue}#%`);
  db.prepare(`DELETE FROM code_edges WHERE scope = ? AND
    (src = ? OR src LIKE ?${incoming} OR source_ref LIKE ?)`).run(...args);
}

export function ctagsCandidateFiles(files) {
  return (files || []).filter(file =>
    file?.path
    && !['javascript', 'typescript', 'openapi', 'graphql'].includes(file.lang));
}

function insertCtagsIfAvailable(db, root, scope, files, report) {
  const explicit = process.env.OMNI_CTAGS_BIN;
  const command = explicit || 'ctags';
  const candidates = ctagsCandidateFiles(files);
  // ctags only adds symbols for languages the built-in readers do not cover.
  // Running it over the whole checkout both walked ignored trees and let a
  // project-level `.ctags` option file add `--exclude=*`, silently producing
  // zero symbols. A newline-delimited `-L -` list keeps the scope identical to
  // the scanner and works on Windows (`.` would otherwise mean root there).
  if (!candidates.length) {
    report.ctags = { available: false, added: 0, skipped: 'no-supported-files' };
    return;
  }
  try {
    const output = execFileSync(command, ['--output-format=json', '--fields=+n', '-L', '-', '-f', '-'], {
      cwd: root,
      input: `${candidates.map(file => file.path).join('\n')}\n`,
      encoding: 'utf8',
      timeout: 60_000,
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true,
    });
    const symbols = parseCtagsJson(output, '.');
    let added = 0;
    for (const symbol of symbols) {
      const rel = toPosix(symbol.path ?? '');
      if (!rel || !files.some(file => file.path === rel)) continue;
      const file = files.find(item => item.path === rel);
      if (['javascript', 'typescript', 'openapi', 'graphql'].includes(file.lang)) continue;
      db.prepare(`INSERT OR IGNORE INTO code_symbols
        (scope, path, module_key, kind, name, qualified_name, signature, start_line, end_line, exported, doc, source_ref, sha256, indexed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(scope, rel, file.moduleKey, symbol.kind, symbol.name, symbol.qualifiedName, symbol.signature, symbol.startLine, symbol.endLine, symbol.exported ? 1 : 0, symbol.doc, symbol.sourceRef, file.sha256, Date.now());
      added += 1;
    }
    report.ctags = { available: true, added };
  } catch (error) {
    report.ctags = { available: false, error: String(error?.message ?? error).slice(0, 160) };
  }
}

/**
 * Scan and upsert one project. Returns a compact report; `scope` is supplied by
 * the caller so the same checkout can be visible as a project or global layer.
 */
export function indexProject(db, root, options = {}) {
  const started = Date.now();
  const absolute = path.resolve(String(root ?? '.'));
  const scope = String(options.scope ?? 'global');
  const full = options.full === true;
  const debug = options.debug === true || process.env.OMNI_INDEX_DEBUG === '1';
  const mark = (label) => { if (debug) console.error(`[index] ${label} ${Date.now() - started}ms`); };
  createProjectIndexSchema(db);
  mark('schema');
  const scan = walkFiles(absolute, options);
  const files = scan.files;
  if (!scan.complete) {
    // A failed readdir/stat/read means the path set is unknown. Removing rows
    // that merely fell out of a partial scan would turn a transient EACCES
    // into permanent loss of code locations.
    return {
      ok: false,
      error: 'project scan incomplete; index left unchanged',
      scope,
      root: absolute,
      files: files.length,
      parsed: 0,
      unchanged: 0,
      touched: 0,
      removed: 0,
      symbols: db.prepare('SELECT COUNT(*) AS n FROM code_symbols WHERE scope = ?').get(scope).n,
      apis: db.prepare('SELECT COUNT(*) AS n FROM code_apis WHERE scope = ?').get(scope).n,
      modules: db.prepare('SELECT COUNT(*) AS n FROM code_modules WHERE scope = ?').get(scope).n,
      edges: db.prepare('SELECT COUNT(*) AS n FROM code_edges WHERE scope = ?').get(scope).n,
      ctags: null,
      scanComplete: false,
      scanErrors: scan.errors,
      degraded: true,
      degradedReasons: ['project-scan-incomplete'],
      reimported: 0,
      durationMs: Date.now() - started,
    };
  }
  mark(`scan files=${files.length} skipped=${scan.skipped ?? 0}`);
  const modules = discoverModules(absolute, files);
  mark(`modules=${modules.length}`);
  const filePaths = new Set(files.map(file => file.path));
  const existing = new Map(db.prepare('SELECT path, sha256, mtime_ms, bytes, module_key FROM code_files WHERE scope = ?').all(scope).map(row => [row.path, row]));
  const fileSetChanged = files.some(file => !existing.has(file.path))
    || [...existing.keys()].some(pathValue => !filePaths.has(pathValue));
  mark(`existing=${existing.size}`);
  const report = {
    ok: true, scope, root: absolute, files: files.length, parsed: 0, unchanged: 0, touched: 0,
    removed: 0, symbols: 0, apis: 0, modules: modules.length, edges: 0,
    ctags: null, durationMs: 0, scanComplete: true, scanErrors: [], reimported: 0,
    degraded: false, degradedReasons: [],
  };
  if (full) clearProjectScope(db, scope);

  const parsedFiles = [];
  const touchedFiles = [];
  const dependencyFiles = [];
  for (const file of files) {
    const prior = existing.get(file.path);
    const unchanged = !full && prior && prior.sha256 === file.sha256 && prior.module_key === file.moduleKey;
    if (unchanged) {
      report.unchanged += 1;
      // A checkout or copy can change mtime without changing bytes. Keep the
      // freshness stamp in sync so the next card lookup does not re-sync again.
      if (Number(prior.mtime_ms) !== Number(file.mtimeMs) || Number(prior.bytes) !== Number(file.bytes)) {
        touchedFiles.push(file);
      }
      // A file set change can make a previously unresolved import (pkg:./x)
      // resolve to a new file, or turn a real edge back into a package edge.
      // The importer's bytes are unchanged, so refresh its import edges only.
      if (fileSetChanged && !full) {
        const parsed = parseFile(file);
        if (parsed.imports?.length) dependencyFiles.push({ file, parsed });
      }
      continue;
    }
    report.parsed += 1;
    const parsed = parseFile(file);
    file.parsed = parsed;
    parsedFiles.push(file);
    if (debug && report.parsed % 100 === 0) mark(`parsed=${report.parsed} last=${file.path}`);
  }
  report.touched = touchedFiles.length;
  report.reimported = dependencyFiles.length;
  mark(`parse done parsed=${report.parsed} touched=${touchedFiles.length} reimported=${dependencyFiles.length}`);

  transaction(db, () => {
    const now = Date.now();
    for (const file of touchedFiles) {
      db.prepare('UPDATE code_files SET mtime_ms = ?, bytes = ?, indexed_at = ? WHERE scope = ? AND path = ?')
        .run(file.mtimeMs, file.bytes, now, scope, file.path);
    }
    for (const file of parsedFiles) {
      deleteFileRows(db, scope, file.path);
      db.prepare(`INSERT OR REPLACE INTO code_files
        (scope, path, module_key, lang, bytes, loc, sha256, mtime_ms, indexed_at, git_commit)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(scope, file.path, file.moduleKey, file.lang, file.bytes, file.loc, file.sha256, file.mtimeMs, now, options.gitCommit ?? null);
      const parsed = file.parsed ?? parseFile(file);
      for (const symbol of (parsed.symbols ?? []).slice(0, MAX_SYMBOLS_PER_FILE)) {
        const sourceRef = symbol.sourceRef || `code:${file.path}#L${symbol.startLine ?? 0}:${symbol.kind}:${symbol.name}`;
        db.prepare(`INSERT OR REPLACE INTO code_symbols
          (scope, path, module_key, kind, name, qualified_name, signature, start_line, end_line, exported, doc, source_ref, sha256, indexed_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(scope, file.path, file.moduleKey, symbol.kind, symbol.name, symbol.qualifiedName ?? symbol.name,
            symbol.signature ?? '', symbol.startLine ?? 0, symbol.endLine ?? 0, symbol.exported ? 1 : 0,
            symbol.doc ?? '', sourceRef, file.sha256, now);
      }
      for (const api of (parsed.apis ?? []).slice(0, 200)) {
        const sourceRef = api.specRef || routeRef(file.path, api.line ?? 0, api.method, api.route);
        db.prepare(`INSERT OR REPLACE INTO code_apis
          (scope, module_key, kind, method, route, handler, source_path, line, auth, summary, request, response, errors, tags, source_ref, spec_ref, sha256, indexed_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(scope, file.moduleKey, api.kind ?? 'route', String(api.method ?? 'GET').toUpperCase(),
            api.route ?? '/', api.handler ?? '', file.path, api.line ?? 0, api.auth ?? '', api.summary ?? '',
            api.request ?? '', api.response ?? '', api.errors ?? '', api.tags ?? '', sourceRef, api.specRef ?? '', file.sha256, now);
      }
      writeImportEdges(db, scope, file, parsed, filePaths);
      if (isTestFile(file.path)) {
        db.prepare(`INSERT OR IGNORE INTO code_edges (scope, src, dst, kind, source_ref, line)
          VALUES (?, ?, ?, 'tests', ?, 1)`)
          .run(scope, `code:${file.path}`, file.moduleKey, `code:${file.path}#L1:test`);
      }
    }

    // Refresh only import edges for unchanged files when the resolvable file
    // set changed. Their symbols and file stamps stay untouched.
    for (const item of dependencyFiles) {
      db.prepare("DELETE FROM code_edges WHERE scope = ? AND src = ? AND kind = 'imports'")
        .run(scope, `code:${item.file.path}`);
      writeImportEdges(db, scope, item.file, item.parsed, filePaths);
    }

    mark(`rows inserted files=${parsedFiles.length}`);
    // Remove rows for files that disappeared since the previous scan.
    for (const [pathValue] of existing) {
      if (filePaths.has(pathValue)) continue;
      deleteFileRows(db, scope, pathValue, true);
      db.prepare('DELETE FROM code_files WHERE scope = ? AND path = ?').run(scope, pathValue);
      report.removed += 1;
    }
    mark(`removed=${report.removed}`);

    // Module table is a snapshot. Contains edges are rebuilt each sync so the
    // impact query can walk file -> module -> tests without a call graph.
    db.prepare('DELETE FROM code_modules WHERE scope = ?').run(scope);
    db.prepare("DELETE FROM code_edges WHERE scope = ? AND kind IN ('contains', 'tests')").run(scope);
    for (const module of modules) {
      const publicSurface = db.prepare(`SELECT name FROM code_symbols WHERE scope = ? AND module_key = ? AND exported = 1 ORDER BY name LIMIT 12`).all(scope, module.key).map(row => row.name).join(', ');
      db.prepare(`INSERT OR REPLACE INTO code_modules
        (scope, key, name, root_path, kind, manifest, description, public_surface, source_ref, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(scope, module.key, module.name, module.rootPath, module.kind, module.manifest,
          module.description || `${db.prepare('SELECT COUNT(*) AS n FROM code_files WHERE scope = ? AND module_key = ?').get(scope, module.key).n} files`,
          publicSurface, module.key, now);
    }
    mark(`modules written=${modules.length}`);
    for (const file of files) {
      db.prepare(`INSERT OR IGNORE INTO code_edges (scope, src, dst, kind, source_ref, line)
        VALUES (?, ?, ?, 'contains', ?, 1)`)
        .run(scope, file.moduleKey, `code:${file.path}`, `code:${file.path}#L1:contains`);
    }
    for (const module of modules) {
      for (const file of files.filter(item => item.moduleKey === module.key && isTestFile(item.path))) {
        db.prepare(`INSERT OR IGNORE INTO code_edges (scope, src, dst, kind, source_ref, line)
          VALUES (?, ?, ?, 'tests', ?, 1)`)
          .run(scope, `code:${file.path}`, module.key, `code:${file.path}#L1:test`);
      }
    }
    mark('edges written');
  });
  mark('transaction committed');

  // ctags is optional and runs outside the write transaction; its rows are
  // locators just like the built-in readers.
  if (options.ctags !== false) insertCtagsIfAvailable(db, absolute, scope, files, report);
  if (report.ctags?.available === false && !report.ctags?.skipped) {
    report.degraded = true;
    report.degradedReasons.push('ctags-unavailable');
  }

  report.symbols = db.prepare('SELECT COUNT(*) AS n FROM code_symbols WHERE scope = ?').get(scope).n;
  report.apis = db.prepare('SELECT COUNT(*) AS n FROM code_apis WHERE scope = ?').get(scope).n;
  report.edges = db.prepare('SELECT COUNT(*) AS n FROM code_edges WHERE scope = ?').get(scope).n;
  report.durationMs = Date.now() - started;
  writeMeta(db, metaKey(scope, 'last_at'), Date.now());
  writeMeta(db, metaKey(scope, 'root'), absolute);
  writeMeta(db, metaKey(scope, 'last_commit'), options.gitCommit ?? '');
  writeMeta(db, metaKey(scope, 'version'), '1');
  return report;
}

function isTestFile(rel) {
  const lower = toPosix(rel).toLowerCase();
  const base = path.basename(lower);
  return /\/test\//.test(lower) || /\/tests\//.test(lower) || /\.(test|spec)\./.test(base)
    || /^test_/.test(base) || /_test\.([a-z]+)$/.test(base);
}

export function projectStatus(db, root, options = {}) {
  const scope = String(options.scope ?? 'global');
  const storedRoot = String(root || readMeta(db, metaKey(scope, 'root')) || '').trim();
  const files = db.prepare('SELECT path, mtime_ms, bytes, sha256 FROM code_files WHERE scope = ?').all(scope);
  let stale = 0;
  let missing = 0;
  for (const row of files) {
    const stamp = fileStamp(storedRoot, row);
    if (stamp.stale) stale += 1;
    if (stamp.missing) missing += 1;
  }
  return {
    ok: true,
    scope,
    root: storedRoot,
    indexedAt: Number(readMeta(db, metaKey(scope, 'last_at')) || 0) || null,
    version: readMeta(db, metaKey(scope, 'version')) || null,
    counts: {
      files: files.length,
      modules: db.prepare('SELECT COUNT(*) AS n FROM code_modules WHERE scope = ?').get(scope).n,
      symbols: db.prepare('SELECT COUNT(*) AS n FROM code_symbols WHERE scope = ?').get(scope).n,
      apis: db.prepare('SELECT COUNT(*) AS n FROM code_apis WHERE scope = ?').get(scope).n,
      edges: db.prepare('SELECT COUNT(*) AS n FROM code_edges WHERE scope = ?').get(scope).n,
    },
    stale,
    missing,
  };
}

function indexedRoot(db, scope) {
  return readMeta(db, metaKey(scope, 'root')) || '';
}

function sameRoot(left, right) {
  if (!left || !right) return false;
  const a = path.resolve(String(left));
  const b = path.resolve(String(right));
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Root recorded when a scope was indexed; used when a caller has only a scope. */
export function indexedProjectRoot(db, scope) {
  return indexedRoot(db, scope);
}

function queryTokens(query) {
  const raw = String(query ?? '');
  const expanded = raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  return [...new Set(expanded.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean))];
}

function normalizedName(value) {
  return queryTokens(value).join('');
}

function coversQuery(item, query, fields) {
  const tokens = queryTokens(query);
  if (!tokens.length) return true;
  const text = fields.map(field => item[field] ?? '').join(' ').toLowerCase();
  return tokens.every(token => text.includes(token));
}

function score(value, query) {
  const text = String(value ?? '').toLowerCase();
  const q = String(query ?? '').toLowerCase().trim();
  if (!q) return 0;
  let best = 0;
  if (text === q) best = 120;
  else if (text.startsWith(q)) best = 92;
  else if (text.includes(q)) best = 72;
  const normText = normalizedName(value);
  const normQuery = normalizedName(q);
  if (normQuery && normText === normQuery) best = Math.max(best, 110);
  else if (normQuery && normText.startsWith(normQuery)) best = Math.max(best, 86);
  else if (normQuery && normText.includes(normQuery)) best = Math.max(best, 64);
  const tokens = queryTokens(q);
  if (tokens.length) {
    const hit = tokens.filter(token => text.includes(token)).length;
    if (hit === tokens.length) best = Math.max(best, 58 + Math.min(12, tokens.length * 3));
    else if (hit) best = Math.max(best, 22 + hit * 5);
  }
  return best;
}

function safeRelative(value) {
  const rel = toPosix(String(value ?? '')).replace(/^\/+|\/+$/g, '');
  if (!rel || rel === '.') return '';
  if (path.isAbsolute(rel)) return null;
  const parts = rel.split('/');
  if (parts.some(part => part === '..' || part === '')) return null;
  return rel;
}

function pathPrefixWhere(column, relPath) {
  return { sql: `(${column} = ? OR ${column} LIKE ? ESCAPE '\\')`, params: [relPath, `${escapeLike(relPath)}/%`] };
}

function boundedLimit(value, fallback, max) {
  const parsed = Number(value ?? fallback);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(Math.trunc(parsed), max));
}

function boundedNumber(value, fallback, min, max) {
  const parsed = Number(value ?? fallback);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(Math.trunc(parsed), max));
}

function truncateUtf8(value, maxBytes) {
  let text = '';
  let bytes = 0;
  if (maxBytes <= 0) return { text, bytes };
  for (const char of String(value)) {
    const size = Buffer.byteLength(char, 'utf8');
    if (bytes + size > maxBytes) break;
    text += char;
    bytes += size;
  }
  return { text, bytes };
}

function searchSymbols(db, scope, query, options) {
  const limit = boundedLimit(options.limit, 20, 80);
  const where = ['scope = ?'];
  const params = [scope];
  if (query) {
    const tokens = queryTokens(query);
    if (!tokens.length) tokens.push(String(query));
    const clauses = [];
    for (const token of tokens) {
      clauses.push("(name LIKE ? ESCAPE '\\' OR qualified_name LIKE ? ESCAPE '\\' OR signature LIKE ? ESCAPE '\\' OR doc LIKE ? ESCAPE '\\')");
      const like = `%${escapeLike(token)}%`;
      params.push(like, like, like, like);
    }
    where.push(`(${clauses.join(' OR ')})`);
  }
  if (options.kind && !['*', 'all', 'symbol', 'api', 'route', 'module', 'file'].includes(options.kind)) {
    where.push('kind = ?');
    params.push(options.kind);
  }
  if (options.path) { where.push("path LIKE ? ESCAPE '\\'"); params.push(`%${escapeLike(options.path)}%`); }
  if (options.module) { where.push("module_key LIKE ? ESCAPE '\\'"); params.push(`%${escapeLike(options.module)}%`); }
  let order = 'ORDER BY name';
  const orderParams = [];
  if (query) {
    // Exact and prefix names must survive the SQL candidate cap even when a
    // large family of similar exports sorts ahead of them alphabetically.
    order = `ORDER BY CASE
      WHEN LOWER(name) = LOWER(?) OR LOWER(qualified_name) = LOWER(?) THEN 0
      WHEN name LIKE ? ESCAPE '\\' OR qualified_name LIKE ? ESCAPE '\\' THEN 1
      ELSE 2 END, name`;
    orderParams.push(query, query, `${escapeLike(query)}%`, `${escapeLike(query)}%`);
  }
  const rows = db.prepare(`SELECT path, module_key, kind, name, qualified_name, signature, start_line, end_line, exported, doc, source_ref, sha256
    FROM code_symbols WHERE ${where.join(' AND ')} ${order} LIMIT ${Math.min(2000, Math.max(200, limit * 40))}`).all(...params, ...orderParams);
  return rows
    .map(row => ({
      kind: row.kind, name: row.name, qualifiedName: row.qualified_name,
      signature: row.signature, path: row.path, module: row.module_key,
      line: row.start_line, endLine: row.end_line, exported: Boolean(row.exported),
      doc: row.doc, sourceRef: row.source_ref, sha: row.sha256,
      score: score(row.qualified_name, query) * 1.15 + score(row.name, query) + (row.exported ? 8 : 0),
    }))
    .filter(row => !query || row.score > 0)
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path) || a.line - b.line)
    .filter((row, _index, all) => {
      if (!query) return all.indexOf(row) < limit;
      const exact = normalizedName(row.qualifiedName) === normalizedName(query)
        || normalizedName(row.name) === normalizedName(query);
      if (exact) return true;
      const rank = all.slice(0, all.indexOf(row)).filter(item => item.path === row.path).length;
      return rank < 3;
    })
    .slice(0, limit);
}

function searchApis(db, scope, query, options) {
  const limit = boundedLimit(options.limit, 15, 60);
  const where = ['scope = ?'];
  const params = [scope];
  if (query) {
    const tokens = queryTokens(query);
    if (!tokens.length) tokens.push(String(query));
    const clauses = [];
    for (const token of tokens) {
      clauses.push("(route LIKE ? ESCAPE '\\' OR handler LIKE ? ESCAPE '\\' OR summary LIKE ? ESCAPE '\\' OR request LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\')");
      const like = `%${escapeLike(token)}%`;
      params.push(like, like, like, like, like);
    }
    where.push(`(${clauses.join(' OR ')})`);
  }
  if (options.method) { where.push('method = ?'); params.push(String(options.method).toUpperCase()); }
  if (options.path) { where.push("source_path LIKE ? ESCAPE '\\'"); params.push(`%${escapeLike(options.path)}%`); }
  if (options.module) { where.push("module_key LIKE ? ESCAPE '\\'"); params.push(`%${escapeLike(options.module)}%`); }
  const rows = db.prepare(`SELECT kind, module_key, method, route, handler, source_path, line, auth, summary, request, response, errors, tags, source_ref, spec_ref, sha256
    FROM code_apis WHERE ${where.join(' AND ')} ORDER BY route LIMIT ${limit * 4}`).all(...params);
  const lowerQuery = String(query ?? '').toLowerCase();
  return rows
    .map(row => ({
      kind: row.kind, method: row.method, route: row.route, handler: row.handler,
      path: row.source_path, module: row.module_key ?? '', line: row.line, auth: row.auth,
      summary: row.summary, request: row.request, response: row.response, errors: row.errors,
      tags: row.tags, sourceRef: row.source_ref, specRef: row.spec_ref, sha: row.sha256,
      score: score(row.route, query) * 1.2 + score(row.handler, query) + score(row.summary, query)
        + score(row.method, query) * 0.8
        + (lowerQuery.includes(String(row.route).toLowerCase()) ? 20 : 0),
    }))
    .filter(row => !query || row.score > 0)
    .sort((a, b) => b.score - a.score || a.route.localeCompare(b.route))
    .slice(0, limit);
}

function searchModules(db, scope, query, options) {
  const limit = boundedLimit(options.limit, 12, 48);
  const where = ['scope = ?'];
  const params = [scope];
  if (query) {
    const tokens = queryTokens(query);
    if (!tokens.length) tokens.push(String(query));
    const clauses = [];
    for (const token of tokens) {
      clauses.push("(key LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\' OR public_surface LIKE ? ESCAPE '\\')");
      const like = `%${escapeLike(token)}%`;
      params.push(like, like, like, like);
    }
    where.push(`(${clauses.join(' OR ')})`);
  }
  if (options.module) { where.push("(key LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\')"); const like = `%${escapeLike(options.module)}%`; params.push(like, like); }
  const rows = db.prepare(`SELECT key, name, root_path, kind, manifest, description, public_surface, source_ref
    FROM code_modules WHERE ${where.join(' AND ')} ORDER BY key LIMIT ${limit * 4}`).all(...params);
  return rows.map(row => ({
    key: row.key, name: row.name, root: row.root_path, kind: row.kind, manifest: row.manifest,
    description: row.description, publicSurface: row.public_surface, sourceRef: row.source_ref,
    score: score(row.name, query) + score(row.description, query) + score(row.key, query),
  })).filter(row => !query || (row.score > 0 && coversQuery(row, query, ['key', 'name', 'description', 'publicSurface'])))
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key))
    .slice(0, limit);
}

function searchDirectories(db, scope, query, options) {
  if (!query) return [];
  const limit = boundedLimit(options.limit, 12, 48);
  const rows = db.prepare('SELECT path FROM code_files WHERE scope = ? ORDER BY path LIMIT 10000').all(scope);
  const dirs = new Map();
  for (const row of rows) {
    let dir = path.posix.dirname(row.path);
    while (dir && dir !== '.') {
      dirs.set(dir, (dirs.get(dir) ?? 0) + 1);
      const parent = path.posix.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return [...dirs.entries()]
    .map(([dir, files]) => ({
      key: `dir:${dir}`, name: `${dir}/`, root: dir, kind: 'directory', manifest: '',
      description: `目录级模块 · ${files} files`, publicSurface: '', sourceRef: `dir:${dir}`,
      files, score: score(dir, query),
    }))
    .filter(row => row.score > 0 && coversQuery(row, query, ['key', 'name', 'description']))
    .sort((a, b) => b.score - a.score || b.files - a.files || a.key.localeCompare(b.key))
    .slice(0, limit);
}

function searchFiles(db, scope, query, options) {
  const limit = boundedLimit(options.limit, 12, 48);
  const where = ['scope = ?'];
  const params = [scope];
  if (query) {
    const tokens = queryTokens(query);
    if (!tokens.length) tokens.push(String(query));
    const clauses = [];
    for (const token of tokens) {
      clauses.push("path LIKE ? ESCAPE '\\'");
      params.push(`%${escapeLike(token)}%`);
    }
    where.push(`(${clauses.join(' OR ')})`);
  }
  if (options.path) { where.push("path LIKE ? ESCAPE '\\'"); params.push(`%${escapeLike(options.path)}%`); }
  if (options.module) { where.push("module_key LIKE ? ESCAPE '\\'"); params.push(`%${escapeLike(options.module)}%`); }
  const rows = db.prepare(`SELECT path, module_key, lang, bytes, loc, sha256, mtime_ms, indexed_at
    FROM code_files WHERE ${where.join(' AND ')} ORDER BY path LIMIT ${limit * 4}`).all(...params);
  return rows.map(row => ({
    path: row.path, module: row.module_key, lang: row.lang, bytes: row.bytes, loc: row.loc,
    sha: row.sha256, indexedAt: row.indexed_at,
    score: score(row.path, query),
  })).filter(row => !query || row.score > 0)
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, limit);
}

export function projectSearch(db, query, options = {}) {
  const started = Date.now();
  const scope = String(options.scope ?? 'global');
  const q = String(query ?? '').trim();
  const root = String(options.root || indexedRoot(db, scope));
  const cache = new Map();
  const want = String(options.kind ?? 'all');
  const result = {
    ok: true, scope, query: q, root, modules: [], symbols: [], apis: [], files: [], stale: 0, elapsedMs: 0,
  };
  if (want === 'all' || want === 'module') {
    const seen = new Set();
    result.modules = [...searchModules(db, scope, q, options), ...searchDirectories(db, scope, q, options)]
      .filter(row => (seen.has(row.key) ? false : (seen.add(row.key), true)))
      .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key))
      .slice(0, boundedLimit(options.limit, 12, 48));
  }
  if (want === 'all' || want === 'file' || ['module', 'symbol'].includes(want)) result.files = searchFiles(db, scope, q, options);
  if (want === 'all' || want === 'symbol' || CODE_KIND_SET.has(want)) result.symbols = searchSymbols(db, scope, q, options);
  if (want === 'all' || want === 'api' || want === 'route') result.apis = searchApis(db, scope, q, options);
  for (const row of [...result.symbols, ...result.apis, ...result.files]) {
    row.stale = staleForPath(db, scope, root, row.path, cache);
  }
  result.stale = [...result.symbols, ...result.apis, ...result.files].filter(row => row.stale).length;
  result.elapsedMs = Date.now() - started;
  return result;
}

const CODE_KIND_SET = new Set(['function', 'class', 'method', 'constructor', 'interface', 'type', 'enum', 'const', 'field', 'schema', 'struct', 'trait', 'symbol']);

function sourceOf(row) {
  return row.sourceRef || row.source_ref || (row.path ? `code:${row.path}` : '');
}

function moduleFor(db, scope, key) {
  return db.prepare('SELECT * FROM code_modules WHERE scope = ? AND key = ?').get(scope, key)
    ?? db.prepare('SELECT * FROM code_modules WHERE scope = ? AND name = ? LIMIT 1').get(scope, key)
    ?? null;
}

function resolveRefs(db, scope, ref, options = {}) {
  const value = String(ref ?? '').trim();
  if (!value) return [];
  const found = [];
  const add = (type, row) => {
    if (!row) return;
    const key = `${type}:${row.source_ref || row.sourceRef || row.key || row.path}`;
    if (!found.some(item => item.id === key)) found.push({ id: key, type, row });
  };
  const sym = db.prepare('SELECT * FROM code_symbols WHERE scope = ? AND source_ref = ?').get(scope, value);
  if (sym) add('symbol', sym);
  const api = db.prepare('SELECT * FROM code_apis WHERE scope = ? AND (source_ref = ? OR spec_ref = ?)').get(scope, value, value);
  if (api) add('api', api);
  const mod = db.prepare('SELECT * FROM code_modules WHERE scope = ? AND (key = ? OR name = ?)').get(scope, value, value);
  if (mod) add('module', mod);
  const file = db.prepare('SELECT * FROM code_files WHERE scope = ? AND path = ?').get(scope, value);
  if (file) add('file', file);
  const dirMatch = value.match(/^dir:(.*)$/i);
  const dirCandidate = dirMatch ? safeRelative(dirMatch[1]) : (!found.length ? safeRelative(value) : null);
  if (dirMatch && dirCandidate == null) return found;
  if (dirCandidate != null) {
    const prefix = pathPrefixWhere('path', dirCandidate);
    const count = db.prepare(`SELECT COUNT(*) AS n FROM code_files WHERE scope = ? AND ${prefix.sql}`).get(scope, ...prefix.params).n;
    if (count > 0) {
      add('dir', {
        key: `dir:${dirCandidate || '.'}`, name: `${dirCandidate || '.'}/`, root_path: dirCandidate || '.',
        kind: 'directory', manifest: '', description: `目录级模块 · ${count} files`,
        public_surface: '', source_ref: `dir:${dirCandidate || '.'}`, file_count: count,
      });
    }
  }
  if (!found.length && /^code:|^spec:|^module:/i.test(value)) {
    const byRef = db.prepare('SELECT * FROM code_symbols WHERE scope = ? AND source_ref = ? LIMIT 1').get(scope, value);
    if (byRef) add('symbol', byRef);
  }
  if (!found.length) {
    const search = projectSearch(db, value, { ...options, scope, kind: 'all' });
    for (const item of search.modules.slice(0, 2)) {
      if (item.score >= 60 && coversQuery(item, value, ['key', 'name', 'description', 'publicSurface'])) {
        add('module', { key: item.key, name: item.name, root_path: item.root, source_ref: item.sourceRef });
      }
    }
    for (const item of search.symbols.slice(0, 3)) {
      if (item.score < 60 || !coversQuery(item, value, ['name', 'qualifiedName', 'path', 'doc'])) continue;
      add('symbol', {
        name: item.name, qualified_name: item.qualifiedName, kind: item.kind, signature: item.signature,
        path: item.path, module_key: item.module, start_line: item.line, end_line: item.endLine,
        exported: item.exported ? 1 : 0, doc: item.doc, source_ref: item.sourceRef, sha256: item.sha,
      });
    }
    for (const item of search.apis.slice(0, 3)) {
      if (item.score < 60 || !coversQuery(item, value, ['route', 'handler', 'summary'])) continue;
      add('api', {
        kind: item.kind, method: item.method, route: item.route, handler: item.handler, source_path: item.path,
        line: item.line, auth: item.auth, summary: item.summary, request: item.request, response: item.response,
        errors: item.errors, tags: item.tags, source_ref: item.sourceRef, spec_ref: item.specRef, sha256: item.sha,
      });
    }
  }
  return found;
}

function lineOfSymbol(row) {
  return row.source_ref?.match(/#L(\d+)/)?.[1] ?? String(row.start_line ?? row.line ?? 0);
}

function formatSymbol(row, stale) {
  const line = lineOfSymbol(row);
  const exported = row.exported ? ' exported' : '';
  const sig = row.signature ? ` ${row.signature}` : '';
  const sha = row.sha256 ? ` · sha:${String(row.sha256).slice(0, 12)}` : '';
  return `- \`${row.path}:${line}\` ${row.kind} \`${row.qualified_name || row.name}\`${sig}${exported}${sha}${stale ? ' · stale' : ''} · ${sourceOf(row)}`;
}

function formatApi(row, stale) {
  const line = row.line ? `:${row.line}` : '';
  const sha = row.sha256 ? ` · sha:${String(row.sha256).slice(0, 12)}` : '';
  return `- ${row.method} \`${row.route}\`${row.summary ? ` — ${row.summary}` : ''}${row.auth ? ` · auth:${row.auth}` : ''}${sha}${stale ? ' · stale' : ''} · ${row.source_path}${line} · ${sourceOf(row)}`;
}

function pushBudget(lines, value, budget) {
  if (value == null || value === '') return;
  const next = String(value);
  if (lines.join('\n').length + next.length + 1 > budget) return;
  lines.push(next);
}

function insideRoot(root, relPath) {
  const absolute = path.resolve(root, relPath);
  const rel = path.relative(root, absolute);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  try {
    const realRoot = realpathSync(root);
    const realFile = realpathSync(absolute);
    const realRel = path.relative(realRoot, realFile);
    if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) return null;
    return absolute;
  } catch {
    return null;
  }
}

/**
 * Read a bounded slice from the authoritative working tree. The index only
 * proves the file is part of this project; the bytes always come from disk.
 */
function readCodeSlice(db, scope, root, relPath, options = {}) {
  const row = db.prepare('SELECT path, lang, sha256, loc FROM code_files WHERE scope = ? AND path = ?').get(scope, relPath);
  if (!row) return { ok: false, error: `path not indexed: ${relPath}` };
  const absolute = insideRoot(root, relPath);
  if (!absolute) return { ok: false, error: 'path escapes project root' };
  const readFile = options.io?.readFileSync ?? readFileSync;
  let buffer;
  try { buffer = readFile(absolute); } catch { return { ok: false, error: `missing source: ${relPath}` }; }
  const actualSha = sha256(buffer);
  const stale = actualSha !== row.sha256;
  const all = buffer.toString('utf8').replace(/^\uFEFF/, '').split('\n');
  const totalLines = all.length;
  const maxLines = boundedNumber(options.maxLines, 120, 1, 400);
  const startLine = Math.min(boundedNumber(options.startLine, 1, 1, totalLines), totalLines);
  const requestedEnd = Number(options.endLine ?? 0);
  const explicitEnd = Number.isFinite(requestedEnd) && requestedEnd >= startLine;
  let selectedEnd = explicitEnd ? Math.trunc(requestedEnd) : startLine + maxLines - 1;
  const requestedEndLine = Math.min(selectedEnd, totalLines);
  const cappedEnd = Math.min(selectedEnd, totalLines, startLine + maxLines - 1);
  // An explicit endLine beyond maxLines is a real truncation, not a silent
  // clamp: the caller asked for a range larger than the slice produced. When
  // maxLines itself cuts a longer source, that is also a truncation.
  const lineLimitTruncated = explicitEnd
    ? selectedEnd > cappedEnd
    : startLine + maxLines - 1 < totalLines;
  selectedEnd = cappedEnd;
  const maxBytes = boundedNumber(options.maxBytes, 32768, 256, 131072);
  const codeLines = [];
  let bytes = 0;
  let byteTruncated = false;
  // maxBytes is UTF-8 source bytes: line content plus one newline between
  // selected lines. Display prefixes (`   1 | `) are presentation only and are
  // deliberately outside the byte budget.
  for (let line = startLine; line <= selectedEnd; line += 1) {
    const value = all[line - 1] ?? '';
    const separator = codeLines.length ? 1 : 0;
    const available = maxBytes - bytes - separator;
    if (available < 0) { byteTruncated = true; break; }
    const valueBytes = Buffer.byteLength(value, 'utf8');
    if (valueBytes <= available) {
      codeLines.push(value);
      bytes += separator + valueBytes;
      continue;
    }
    const cut = truncateUtf8(value, available);
    codeLines.push(cut.text);
    bytes += separator + cut.bytes;
    byteTruncated = true;
    break;
  }
  const endLine = startLine + Math.max(0, codeLines.length - 1);
  const code = codeLines.map((line, index) => `${String(startLine + index).padStart(4, ' ')} | ${line}`).join('\n');
  return {
    ok: true, path: row.path, lang: row.lang || '', startLine,
    endLine, selectedEndLine: requestedEndLine, totalLines,
    code, rawLines: codeLines, sha: row.sha256, actualSha, stale,
    truncated: lineLimitTruncated || byteTruncated,
    selectedBytes: bytes, bytes,
  };
}

function codeSliceRef(slice) {
  const startLine = Number.isFinite(slice.visibleStartLine) ? slice.visibleStartLine : slice.startLine;
  const endLine = Number.isFinite(slice.visibleEndLine) ? slice.visibleEndLine : slice.endLine;
  const bytes = Number.isFinite(slice.visibleBytes) ? slice.visibleBytes : slice.bytes;
  return {
    type: 'code', path: slice.path, startLine, endLine,
    selectedStartLine: slice.startLine, selectedEndLine: slice.selectedEndLine ?? slice.endLine,
    selectedBytes: slice.selectedBytes ?? slice.bytes,
    sha: slice.sha, actualSha: slice.actualSha, stale: slice.stale,
    truncated: Boolean(slice.truncated || slice.displayTruncated),
    totalLines: slice.totalLines, bytes, visibleLines: Math.max(0, endLine - startLine + 1),
  };
}

function appendCode(lines, slice, budget) {
  if (!slice?.ok) {
    pushBudget(lines, `- 代码读取失败: ${slice?.error || 'unknown'}`, budget);
    return;
  }
  const actual = slice.actualSha && slice.actualSha !== slice.sha ? ` · actual:${String(slice.actualSha).slice(0, 12)}` : '';
  const cut = slice.truncated ? ' · truncated' : '';
  const header = `- 代码原文: \`${slice.path}:${slice.startLine}-${slice.endLine}\` · sha:${String(slice.sha).slice(0, 12)}${actual}${slice.stale ? ' · stale' : ''}${cut} · ${slice.bytes} bytes`;
  const fence = '```' + (slice.lang || '');
  const closing = '```';
  const rawLines = Array.isArray(slice.rawLines) ? slice.rawLines : String(slice.code).split('\n');
  const base = lines.join('\n').length;
  const fixed = (lines.length ? 1 : 0) + header.length + 1 + fence.length + 1 + closing.length;
  if (base + fixed > budget) {
    pushBudget(lines, '- 代码原文: 预算不足，未展示源码；请增大 budget 或缩小 maxLines/maxBytes。', budget);
    slice.visibleStartLine = slice.startLine;
    slice.visibleEndLine = slice.startLine - 1;
    slice.visibleBytes = 0;
    slice.displayTruncated = true;
    return;
  }
  pushBudget(lines, header, budget);
  pushBudget(lines, fence, budget);
  let visibleEnd = slice.startLine - 1;
  let visibleBytes = 0;
  let displayTruncated = false;
  for (let index = 0; index < rawLines.length; index += 1) {
    const line = `${String(slice.startLine + index).padStart(4, ' ')} | ${rawLines[index]}`;
    const extra = (lines.length ? 1 : 0) + line.length;
    // Reserve the closing fence so a tight budget can never emit an unclosed
    // Markdown block. A partial source line is less useful than a clean stop.
    if (lines.join('\n').length + extra + 1 + closing.length > budget) {
      displayTruncated = true;
      break;
    }
    lines.push(line);
    visibleEnd = slice.startLine + index;
    visibleBytes += (index ? 1 : 0) + Buffer.byteLength(rawLines[index], 'utf8');
  }
  pushBudget(lines, closing, budget);
  if (slice.truncated || displayTruncated) {
    slice.displayTruncated = true;
    const shown = visibleEnd >= slice.startLine ? `L${slice.startLine}-L${visibleEnd}` : '无源码行';
    const cutoff = visibleEnd >= slice.startLine ? `截断于第 ${visibleEnd} 行` : '预算不足，未展示源码行';
    pushBudget(lines, `... (${slice.totalLines} lines total · 展示 ${shown} · ${cutoff})`, budget);
  }
  slice.visibleStartLine = slice.startLine;
  slice.visibleEndLine = visibleEnd;
  slice.visibleBytes = visibleBytes;
}

function moduleFiles(db, scope, target) {
  if (target.type === 'dir') {
    const prefix = pathPrefixWhere('path', target.row.root_path === '.' ? '' : target.row.root_path);
    if (!target.row.root_path || target.row.root_path === '.') {
      return db.prepare('SELECT * FROM code_files WHERE scope = ? ORDER BY path').all(scope);
    }
    return db.prepare(`SELECT * FROM code_files WHERE scope = ? AND ${prefix.sql} ORDER BY path`).all(scope, ...prefix.params);
  }
  return db.prepare('SELECT * FROM code_files WHERE scope = ? AND module_key = ? ORDER BY path').all(scope, target.row.key);
}

function moduleEdges(db, scope, target, files) {
  const imports = [];
  const importedBy = [];
  const tests = [];
  if (!files.size) return { imports, importedBy, tests };
  const fileRefs = [...files].map(file => `code:${file}`);
  const inFiles = fileRefs.map(() => '?').join(',');
  for (const row of db.prepare(`SELECT src, dst, kind, line FROM code_edges WHERE scope = ? AND src IN (${inFiles}) AND kind = 'imports'`).all(scope, ...fileRefs)) {
    if (!files.has(row.dst.replace(/^code:/, '')) && !imports.some(item => item.src === row.src && item.dst === row.dst)) imports.push(row);
  }
  for (const row of db.prepare(`SELECT src, dst, kind, line FROM code_edges WHERE scope = ? AND dst IN (${inFiles}) AND kind = 'imports'`).all(scope, ...fileRefs)) {
    if (!files.has(row.src.replace(/^code:/, '')) && !importedBy.some(item => item.src === row.src)) importedBy.push(row);
  }
  for (const row of db.prepare(`SELECT src, source_ref FROM code_edges WHERE scope = ? AND dst = ? AND kind = 'tests'`).all(scope, target.row.key)) {
    if (!tests.some(item => item.src === row.src)) tests.push(row);
  }
  for (const file of files) {
    for (const row of db.prepare("SELECT src, source_ref FROM code_edges WHERE scope = ? AND dst = ? AND kind = 'imports'").all(scope, `code:${file}`)) {
      const testPath = row.src.replace(/^code:/, '');
      if (isTestFile(testPath) && !tests.some(item => item.src === row.src)) tests.push(row);
    }
  }
  return { imports, importedBy, tests };
}

function historyForModule(db, scope, target, files) {
  const probes = target.type === 'dir' ? [target.row.root_path] : [...files].slice(0, 8);
  if (!probes.length) return [];
  try {
    const rows = [];
    for (const probe of probes) {
      const found = db.prepare(`SELECT id, ts, text, problem_key, solution_status FROM notes
        WHERE scope = ? AND deleted_at IS NULL AND text LIKE ? ORDER BY ts DESC LIMIT 2`).all(scope, `%${escapeLike(probe)}%`);
      for (const row of found) if (!rows.some(item => item.id === row.id)) rows.push(row);
    }
    return rows.slice(0, 3);
  } catch { return []; }
}

/**
 * Build a bounded project packet for memory_context. It intentionally contains
 * sourceRef + line + sha + stale so a reader can return to the authoritative
 * file, while never embedding a source body.
 */
export function projectContext(db, ref, options = {}) {
  const started = Date.now();
  const scope = String(options.scope ?? 'global');
  const budget = Math.max(400, Math.min(Number(options.budget ?? 1800), 8000));
  const requestedRoot = String(options.root || '').trim();
  const boundRoot = indexedRoot(db, scope);
  // A project key is shared by checkouts of the same repository. Never let a
  // card read from another checkout silently re-index and erase the bound one.
  const rootMismatch = Boolean(requestedRoot && boundRoot && !sameRoot(requestedRoot, boundRoot));
  const root = rootMismatch ? boundRoot : String(requestedRoot || boundRoot);
  // The index still belongs to boundRoot, but freshness must tell the truth
  // about the checkout this caller actually resolved. Otherwise a cwd/root
  // override would look fresh even when it points at a different checkout.
  const freshnessRoot = rootMismatch ? requestedRoot : root;
  const cache = new Map();
  const io = options.io ?? {};
  const includeCode = options.includeCode === true;
  const targets = resolveRefs(db, scope, ref, options);
  let sync = null;
  let syncError = null;
  // Locking a module should not leave the reader looking at a stale card. Only
  // module/dir lookups pay for this check; symbol lookups stay read-only.
  if (options.sync !== false && root && !rootMismatch && existsSync(root)
    && targets.some(target => target.type === 'dir' || target.type === 'module')) {
    try {
      const rows = db.prepare('SELECT path, sha256, mtime_ms, bytes FROM code_files WHERE scope = ?').all(scope);
      const indexedPaths = new Set(rows.map(row => row.path));
      const prefixes = targets
        .filter(target => target.type === 'dir' || target.type === 'module')
        .map(target => toPosix(String(target.row.root_path ?? '')).replace(/^\.\/?$/, ''));
      const inTarget = pathValue => !prefixes.length
        || prefixes.some(prefix => !prefix || prefix === '.' || pathValue === prefix || pathValue.startsWith(`${prefix}/`));
      const syncRows = rows.filter(row => inTarget(row.path));
      // Inventory is metadata-only for every already-indexed path. New paths
      // still need one content read to avoid treating binary files as code.
      const inventory = walkFiles(root, { inventoryOnly: true, knownPaths: indexedPaths, io });
      if (!inventory.complete) {
        syncError = {
          ok: false,
          error: 'project scan incomplete; index left unchanged',
          scanErrors: inventory.errors,
        };
      } else {
        const hasNewFile = inventory.files.some(file => inTarget(file.path) && !indexedPaths.has(file.path));
        const hasChangedFile = syncRows.some(row => {
          const stamp = stampCached(root, row, cache, io);
          return stamp.stale || stamp.missing;
        });
        if (hasNewFile || hasChangedFile) {
          const result = indexProject(db, root, { scope, ctags: false, full: false, io });
          if (result.ok) {
            sync = result;
            // The index has fresh stamps now; do not reuse pre-sync fileStamp
            // results for the card body.
            cache.clear();
          } else {
            syncError = result;
          }
        }
      }
    } catch (error) {
      syncError = { ok: false, error: String(error?.message ?? error) };
    }
  }
  const lines = [`## 项目代码索引（derived · source is authoritative）`];
  if (rootMismatch) {
    lines.push(`> 根不一致：请求根 \`${requestedRoot}\`，已索引根 \`${boundRoot}\`。已保留原索引，未自动同步；如要索引该检出，请显式运行 \`project sync --root\`。`);
  }
  if (syncError) {
    const details = (syncError.scanErrors ?? []).slice(0, 3).map(item => `${item.path} (${item.code})`).join(' · ');
    lines.push(`> 自动同步已跳过：${syncError.error || '扫描不完整'}${details ? ` · ${details}` : ''}。原索引已保留，未删除无法核实的文件。`);
  }
  if (!targets.length) {
    lines.push(`未找到项目引用：${String(ref ?? '')}`, '先运行 `omni index`，或换用模块名、路径、符号名、路由。');
    return {
      ok: false, scope, root, requestedRoot, rootMismatch, text: lines.join('\n'),
      refs: [], stale: 0, sync, syncError, chars: lines.join('\n').length, elapsedMs: Date.now() - started,
    };
  }
  const refs = [];
  for (const target of targets) {
    const row = target.row;
    if (target.type === 'module' || target.type === 'dir') {
      const files = moduleFiles(db, scope, target);
      const fileSet = new Set(files.map(file => file.path));
      const stamps = new Map();
      let stale = 0;
      let missing = 0;
      for (const file of files) {
        const stamp = stampCached(freshnessRoot, file, cache, io);
        stamps.set(file.path, stamp);
        if (stamp.stale) stale += 1;
        if (stamp.missing) missing += 1;
      }
      const isDir = target.type === 'dir';
      const key = row.key || `dir:${row.root_path}`;
      pushBudget(lines, `\n### 模块卡 \`${key}\` · ${row.name || row.root_path || key}`, budget);
      pushBudget(lines, `- 新鲜度: stale ${stale} · missing ${missing} · files ${files.length}${sync ? ` · 已自动增量同步（${sync.durationMs}ms）` : ''}`, budget);
      pushBudget(lines, `- 身份: ${isDir ? '目录级模块' : `模块（${row.kind || 'package'}）`} · root \`${row.root_path || '.'}\`${row.manifest ? ` · manifest: ${row.manifest}` : ''}`, budget);
      pushBudget(lines, `- 负责: ${row.description || '（目录级模块，按文件、符号与调用关系聚合）'}`, budget);
      const symbols = isDir
        ? (fileSet.size ? db.prepare(`SELECT * FROM code_symbols WHERE scope = ? AND path IN (${[...fileSet].map(() => '?').join(',')}) ORDER BY exported DESC, kind, name LIMIT 40`).all(scope, ...fileSet) : [])
        : db.prepare('SELECT * FROM code_symbols WHERE scope = ? AND module_key = ? ORDER BY exported DESC, kind, name LIMIT 40').all(scope, row.key);
      const publicSymbols = symbols.filter(symbol => symbol.exported).slice(0, 12);
      const publicSurface = publicSymbols.map(symbol => `${symbol.qualified_name || symbol.name}@${symbol.path}:${symbol.start_line}`).join(' · ');
      pushBudget(lines, `- 入口与公开面: ${publicSurface || row.public_surface || '（无导出符号）'}`, budget);
      const apis = isDir
        ? (fileSet.size ? db.prepare(`SELECT * FROM code_apis WHERE scope = ? AND source_path IN (${[...fileSet].map(() => '?').join(',')}) ORDER BY route LIMIT 8`).all(scope, ...fileSet) : [])
        : db.prepare('SELECT * FROM code_apis WHERE scope = ? AND module_key = ? ORDER BY route LIMIT 8').all(scope, row.key);
      for (const api of apis) pushBudget(lines, formatApi(api, api.source_path ? staleForPath(db, scope, freshnessRoot, api.source_path, cache, io) : false), budget);
      pushBudget(lines, '- 代码位置:', budget);
      const locationFiles = files.slice().sort((a, b) => b.loc - a.loc || a.path.localeCompare(b.path)).slice(0, 8);
      for (const file of locationFiles) {
        pushBudget(lines, `  - \`${file.path}:1\` · ${file.lang || 'text'} · ${file.loc} loc · sha:${String(file.sha256).slice(0, 12)}${stamps.get(file.path)?.stale ? ' · stale' : ''}`, budget);
      }
      const edges = moduleEdges(db, scope, target, fileSet);
      pushBudget(lines, `- 关系: imports ${edges.imports.length} · imported by ${edges.importedBy.length} · tests ${edges.tests.length}`, budget);
      if (edges.imports.length) pushBudget(lines, `- imports: ${edges.imports.slice(0, 8).map(edge => edge.dst.replace(/^code:/, '')).join(' · ')}`, budget);
      if (edges.importedBy.length) pushBudget(lines, `- imported by: ${edges.importedBy.slice(0, 8).map(edge => edge.src.replace(/^code:/, '')).join(' · ')}`, budget);
      if (edges.tests.length) pushBudget(lines, `- tests: ${edges.tests.slice(0, 8).map(edge => edge.src.replace(/^code:/, '')).join(' · ')}`, budget);
      const importers = [];
      for (const file of [...fileSet].slice(0, 40)) {
        for (const item of reverseImporters(db, scope, `code:${file}`, 3)) {
          const pathValue = item.src.replace(/^code:/, '');
          if (!fileSet.has(pathValue) && !importers.some(existing => existing.path === pathValue)) {
            importers.push({ path: pathValue, depth: item.depth });
          }
        }
      }
      pushBudget(lines, `- 变更影响: ${importers.length ? importers.slice(0, 10).map(item => `${item.path} (d${item.depth})`).join(' · ') : '未发现反向静态 import；仍需检查运行时调用与外部消费者'}`, budget);
      const history = historyForModule(db, scope, target, files);
      pushBudget(lines, `- 历史与原因: ${history.length ? history.map(item => `#${item.id}${item.problem_key ? ` ${item.problem_key}` : ''}: ${String(item.text).replace(/\s+/g, ' ').slice(0, 140)}`).join(' · ') : '索引未绑定历史；用 memory_search 查该路径/problemKey'}`, budget);
      pushBudget(lines, '- 怎么改: 先改源码 → 再跑 `project sync`（或再次读取模块卡会自动增量同步）→ 用 `project_impact` 复核反向 import/测试 → 路由或公开符号变更同步更新测试与 OpenAPI。', budget);
      if (includeCode) {
        const codeFiles = files
          .filter(file => ['javascript', 'typescript', 'python', 'go', 'rust', 'java', 'kotlin', 'csharp', 'php', 'ruby', 'swift', 'dart', 'c', 'cpp', 'vue', 'svelte', 'gdscript'].includes(file.lang))
          .sort((a, b) => b.loc - a.loc || a.path.localeCompare(b.path))
          .slice(0, 2);
        for (const file of codeFiles) {
          const slice = readCodeSlice(db, scope, root, file.path, {
            startLine: options.startLine, endLine: options.endLine,
            maxLines: Math.min(Number(options.maxLines ?? 60), 80), maxBytes: options.maxBytes, io,
          });
          appendCode(lines, slice, budget);
          if (slice.ok) refs.push(codeSliceRef(slice));
        }
      }
      refs.push({ type: isDir ? 'dir' : 'module', key, sourceRef: row.source_ref || key, sha: null, stale: stale > 0 });
    } else if (target.type === 'file') {
      const stale = stampCached(freshnessRoot, row, cache, io).stale;
      pushBudget(lines, `\n### 文件 \`${row.path}\``, budget);
      pushBudget(lines, `- module: ${row.module_key} · ${row.lang} · ${row.loc} loc · sha:${row.sha256}${stale ? ' · stale' : ''}`, budget);
      const symbols = db.prepare('SELECT * FROM code_symbols WHERE scope = ? AND path = ? ORDER BY start_line LIMIT 12').all(scope, row.path);
      for (const symbol of symbols) pushBudget(lines, formatSymbol(symbol, stale), budget);
      if (includeCode) {
        const slice = readCodeSlice(db, scope, root, row.path, {
          startLine: options.startLine, endLine: options.endLine, maxLines: options.maxLines, maxBytes: options.maxBytes, io,
        });
        appendCode(lines, slice, budget);
        if (slice.ok) refs.push(codeSliceRef(slice));
      }
      refs.push({ type: 'file', path: row.path, sourceRef: `code:${row.path}`, sha: row.sha256, stale });
    } else if (target.type === 'api') {
      const stale = row.source_path ? staleForPath(db, scope, freshnessRoot, row.source_path, cache, io) : false;
      pushBudget(lines, `\n### API ${row.method} \`${row.route}\``, budget);
      pushBudget(lines, formatApi(row, stale), budget);
      if (row.request) pushBudget(lines, `- request: ${row.request}`, budget);
      if (row.response) pushBudget(lines, `- response: ${row.response}`, budget);
      if (row.errors) pushBudget(lines, `- errors: ${row.errors}`, budget);
      if (includeCode && row.source_path) {
        const slice = readCodeSlice(db, scope, root, row.source_path, {
          startLine: options.startLine ?? (row.line || 1), endLine: options.endLine,
          maxLines: options.maxLines, maxBytes: options.maxBytes, io,
        });
        appendCode(lines, slice, budget);
        if (slice.ok) refs.push(codeSliceRef(slice));
      }
      refs.push({ type: 'api', sourceRef: sourceOf(row), sha: row.sha256, stale });
    } else {
      const stale = staleForPath(db, scope, freshnessRoot, row.path, cache, io);
      pushBudget(lines, `\n### ${row.kind} \`${row.qualified_name || row.name}\``, budget);
      pushBudget(lines, formatSymbol(row, stale), budget);
      if (row.doc) pushBudget(lines, `- doc: ${row.doc}`, budget);
      if (includeCode && row.path) {
        const slice = readCodeSlice(db, scope, root, row.path, {
          startLine: options.startLine ?? (row.start_line || 1),
          endLine: options.endLine ?? (row.end_line || undefined),
          maxLines: options.maxLines, maxBytes: options.maxBytes, io,
        });
        appendCode(lines, slice, budget);
        if (slice.ok) refs.push(codeSliceRef(slice));
      }
      refs.push({ type: 'symbol', sourceRef: sourceOf(row), sha: row.sha256, stale });
    }
  }
  const text = lines.join('\n');
  return {
    ok: true, scope, root, requestedRoot, rootMismatch, text,
    refs, stale: refs.filter(item => item.stale).length, sync, syncError,
    chars: text.length, elapsedMs: Date.now() - started,
  };
}

function reverseImporters(db, scope, target, maxDepth) {
  const seen = new Set([target]);
  let frontier = [target];
  const rows = [];
  for (let depth = 1; depth <= maxDepth && frontier.length; depth += 1) {
    const next = [];
    for (const src of frontier) {
      const parents = db.prepare("SELECT src FROM code_edges WHERE scope = ? AND dst = ? AND kind = 'imports'").all(scope, src).map(row => row.src);
      for (const parent of parents) {
        if (seen.has(parent)) continue;
        seen.add(parent);
        rows.push({ src: parent, depth });
        next.push(parent);
      }
    }
    frontier = next;
  }
  return rows;
}

export function projectImpact(db, ref, options = {}) {
  const started = Date.now();
  const scope = String(options.scope ?? 'global');
  const root = String(options.root || indexedRoot(db, scope));
  const maxDepth = Math.min(Math.max(Number(options.depth ?? 4), 1), 8);
  const targets = resolveRefs(db, scope, ref, options);
  if (!targets.length) {
    return { ok: false, scope, root, ref: String(ref ?? ''), targets: [], importers: [], tests: [], modules: [], stale: 0, elapsedMs: Date.now() - started };
  }
  const files = new Set();
  const modules = new Set();
  for (const target of targets) {
    if (target.type === 'module') modules.add(target.row.key);
    else if (target.type === 'dir') {
      modules.add(target.row.key);
      for (const file of moduleFiles(db, scope, target)) files.add(file.path);
    } else if (target.type === 'file') { files.add(target.row.path); modules.add(target.row.module_key); }
    else { if (target.row.path || target.row.source_path) files.add(target.row.path || target.row.source_path); if (target.row.module_key) modules.add(target.row.module_key); }
  }
  const importers = [];
  for (const file of files) importers.push(...reverseImporters(db, scope, `code:${file}`, maxDepth));
  const importerPaths = [...new Set(importers.map(row => row.src.replace(/^code:/, '')))];
  const tests = [];
  for (const module of modules) {
    const rows = db.prepare("SELECT src, source_ref FROM code_edges WHERE scope = ? AND dst = ? AND kind = 'tests'").all(scope, module);
    for (const row of rows) tests.push({ path: row.src.replace(/^code:/, ''), sourceRef: row.source_ref, module });
  }
  // A test file commonly imports the changed file directly even when it lives
  // in another module; include those reverse importers as tests too.
  for (const file of files) {
    const rows = db.prepare("SELECT src, source_ref FROM code_edges WHERE scope = ? AND dst = ? AND kind = 'imports'").all(scope, `code:${file}`);
    for (const row of rows) {
      const pathValue = row.src.replace(/^code:/, '');
      if (isTestFile(pathValue) && !tests.some(item => item.path === pathValue)) tests.push({ path: pathValue, sourceRef: row.source_ref, module: '' });
    }
  }
  const staleCache = new Map();
  const stale = [...files].filter(file => staleForPath(db, scope, root, file, staleCache)).length;
  return {
    ok: true, scope, root, ref: String(ref ?? ''),
    targets: targets.map(item => ({
      type: item.type,
      key: item.type === 'module' || item.type === 'dir' ? item.row.key : item.type === 'api' ? `${item.row.method} ${item.row.route}` : item.type === 'file' ? item.row.path : (item.row.qualified_name || item.row.name),
      sourceRef: sourceOf(item.row),
    })),
    files: [...files], modules: [...modules],
    importers: importerPaths.sort(),
    importerDepth: importers,
    tests,
    stale, elapsedMs: Date.now() - started,
  };
}

