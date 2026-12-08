#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Dependency-free secret scan for tracked files.
 *
 * This is intentionally a gate, not a full secret manager. It catches the
 * common committed-key shapes; a real deployment should still use gitleaks or
 * the hosting provider's scanner. Findings print a path and a line number, not
 * the secret value.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { GIT } from '../lib/git-bin.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SELF = 'scripts/check-secrets.mjs';
const MAX_BYTES = 2 * 1024 * 1024;

const PATTERNS = [
  { name: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/ },
  { name: 'stripe-key', re: /\bsk_(?:live|test)_[A-Za-z0-9]{16,}\b/ },
  { name: 'assigned-secret', re: /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*['"][^'"\s]{12,}['"]/i },
];

function trackedFiles() {
  const output = execFileSync(GIT, ['ls-files', '-z'], { cwd: ROOT, encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 });
  return output.toString('utf8').split('\0').filter(Boolean);
}

const findings = [];
for (const relative of trackedFiles()) {
  if (relative === SELF || relative.startsWith('docs/evidence/') || relative.endsWith('.tap')) continue;
  const absolute = path.join(ROOT, relative);
  try {
    if (statSync(absolute).size > MAX_BYTES) continue;
    const buffer = readFileSync(absolute);
    if (buffer.includes(0)) continue;
    const text = buffer.toString('utf8');
    const lines = text.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (/secret-scan:\s*allow/.test(line)) continue;
      for (const pattern of PATTERNS) {
        if (pattern.re.test(line)) {
          findings.push({ file: relative, line: index + 1, rule: pattern.name });
          break;
        }
      }
    }
  } catch {
    // A tracked path can disappear during a concurrent checkout; the next run
    // will see it. Never fail the scan because of an unreadable transient.
  }
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ findings }, null, 2));
} else if (findings.length) {
  for (const item of findings) console.error(`${item.file}:${item.line} ${item.rule}`);
  console.error(`secret scan failed: ${findings.length} finding(s)`);
} else {
  console.log('secret scan: 0 findings');
}
if (findings.length) process.exitCode = 1;
