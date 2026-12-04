// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * One git resolver for every gate/signing path.
 *
 * Windows release workstations may have git installed without it being on the
 * PATH seen by Node. `sign-release` already fell back to the standard Git for
 * Windows location; `check-docs` did not, so the gate could fail while signing
 * worked. Keep the candidate order in one place so both paths agree.
 */
import { existsSync } from 'node:fs';

const CANDIDATES = [
  process.env.GIT_BIN,
  'C:\\Program Files\\Git\\cmd\\git.exe',
  'git',
].filter(Boolean);

export function resolveGit(candidates = CANDIDATES) {
  return candidates.find(candidate => candidate === 'git' || existsSync(candidate)) || 'git';
}

export const GIT = resolveGit();
