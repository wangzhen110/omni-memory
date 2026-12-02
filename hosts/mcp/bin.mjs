// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * omni-mcp — the standalone MCP entry point (stdio).
 *
 * Startup order matters: the store path is resolved when index.js is imported,
 * so the environment has to be settled before bootHost runs. Nothing is written
 * to stdout except protocol frames; all logging goes to stderr.
 */

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { nearestProjectRoot, projectRootSource } from '../shared/project-root.mjs';

// node:sqlite still emits an ExperimentalWarning on Node 22/23. It is harmless,
// but every MCP client surfaces stderr as a "server error" banner, so keep it
// out of the log and let real warnings through.
process.removeAllListeners('warning');
process.on('warning', warning => {
  if (warning && warning.name !== 'ExperimentalWarning') {
    console.error(`[omni-mcp] ${warning.message ?? warning}`);
  }
});

const log = message => console.error(`[omni-mcp] ${message}`);

const envProjectDir = String(process.env.OMNI_PROJECT_DIR ?? '').trim();
// `process.cwd()` is only a candidate, never an identity. A host launched from
// a home/editor directory must not create a bogus project layer; if no identity
// is found, boot global-only and let the model pass scope/cwd (OM-01).
const explicitProject = envProjectDir ? path.resolve(envProjectDir) : null;
// A global MCP config may keep OMNI_PROJECT_DIR pointing at the last project
// while the same server is reused from another project's cwd (Codex does this).
// A real identity in cwd wins; the env override is for hosts whose cwd has none.
const cwdIdentity = nearestProjectRoot(process.cwd(), { gitFallback: false });
const useExplicit = explicitProject && !cwdIdentity;
const detectedProject = useExplicit ? explicitProject : nearestProjectRoot(process.cwd(), { gitFallback: true });
const workdir = detectedProject || process.cwd();
const attach = Boolean(detectedProject);
const projectSource = useExplicit
  ? 'OMNI_PROJECT_DIR'
  : detectedProject
    ? (projectRootSource(detectedProject) === 'identity-file' ? '.omni-project 启动目录' : 'git 根目录')
    : 'none';
if (explicitProject && cwdIdentity && path.resolve(cwdIdentity) !== explicitProject) {
  log(`ignored OMNI_PROJECT_DIR=${explicitProject}; cwd belongs to ${cwdIdentity}`);
}
const home = process.env.OMNI_HOME || process.env.DSH_HOME || path.join(homedir(), '.dsh');
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

const { bootHost } = await import('../shared/boot.mjs');
const { serveStdio } = await import('./server.mjs');
const { RULES_TEXT } = await import('../shared/rules.mjs');

const { host, project, sessionId, toolContext } = await bootHost({
  workdir,
  sessionId: process.env.OMNI_SESSION_ID,
  attach,
  projectSource,
});

log(`store ${path.join(home, 'memory', 'omni.db')} · project ${project ?? 'global (unscoped)'} · source ${projectSource} · ${host.tools.size()} tools · session ${sessionId}`);

const server = serveStdio({
  host,
  toolContext,
  serverInfo: { name: 'omni-memory', version: pkg.version },
  instructions: RULES_TEXT,
  rulesText: RULES_TEXT,
  log,
});

const shutdown = () => {
  try { host.dispose(); } catch { /* best effort */ }
};

process.on('exit', shutdown);

await server.closed;
await server.stop();
shutdown();
