// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Single source of truth for the memory home. The order is deliberate:
 * OMNI_HOME is the adapter override, DSH_HOME keeps existing DSH installs
 * working, and ~/.dsh is the zero-config default.
 */
import { homedir } from 'node:os';
import path from 'node:path';

export function resolveHome(value) {
  const candidate = value || process.env.OMNI_HOME || process.env.DSH_HOME || path.join(homedir(), '.dsh');
  return path.resolve(String(candidate));
}
