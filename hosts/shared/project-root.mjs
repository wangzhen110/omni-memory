// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Project-root discovery shared by CLI and MCP startup.
 *
 * `process.cwd()` is not a project identity. A host may launch a server from a
 * home directory, an editor install directory, or a parent folder; treating
 * that path as a project silently creates a `proj:<basename>#hash` layer and
 * makes an unscoped `memory_context` read the wrong memories (review OM-01).
 *
 * Only two signals are trusted:
 *  1. the explicit `OMNI_PROJECT_DIR` environment variable;
 *  2. a repository identity file (`.omni-project` / `.omni/project.json`) found
 *     by walking up from the working directory, or a `.git` root for MCP hosts
 *     that start the server inside a checkout but have no Omni identity file.
 *
 * If neither exists, the caller must use the global layer and ask for a scope.
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import { readProjectIdentityFile } from '../../lib/store.mjs';

const IDENTITY_FILES = ['.omni-project', path.join('.omni', 'project.json')];

export function hasProjectIdentity(dir) {
  // Existence is not identity: a truncated or keyless file must not stop the
  // upward walk before a valid parent `.omni-project` is found (review OM-14).
  return IDENTITY_FILES.some(name => Boolean(readProjectIdentityFile(path.join(dir, name))));
}

/**
 * Find the root used for a project decision.
 *
 * A valid identity file anywhere in the ancestor chain wins over a nested
 * `.git` directory: stopping at the child Git root while the store still
 * resolved the parent identity made `memory_context` validate a parent project
 * against the child checkout (review OM-21). Only when no valid identity exists
 * does the Git fallback apply.
 *
 * @param {string} start
 * @param {{gitFallback?: boolean}} options
 * @returns {string|null} absolute project root, or null when the directory has no identity
 */
export function nearestProjectRoot(start, { gitFallback = false } = {}) {
  let dir = path.resolve(String(start ?? '').trim() || '.');
  for (let depth = 0; depth < 12; depth += 1) {
    if (hasProjectIdentity(dir)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (!gitFallback) return null;

  dir = path.resolve(String(start ?? '').trim() || '.');
  for (let depth = 0; depth < 12; depth += 1) {
    if (existsSync(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export function projectRootSource(root) {
  if (!root) return 'none';
  return hasProjectIdentity(root) ? 'identity-file' : 'git-root';
}
