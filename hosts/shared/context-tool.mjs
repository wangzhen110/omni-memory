// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * `memory_context` — the bootstrap call.
 *
 * Inside DSH the plugin can inject a profile block into the system prompt, so the
 * model starts every turn already knowing what it knows. MCP has no such hook:
 * the server cannot write into the client's prompt. The honest substitute is one
 * tool the client is told (via server `instructions` and its own description) to
 * call before starting work, which returns the same thing the DSH section would
 * have injected: the stable profile plus whatever matches the task at hand.
 *
 * This is adapter-level code, not core. It composes two existing tools and adds
 * no new storage semantics. It also performs the cached read-path version probe,
 * so a newer cloud checkout is reported to the model before it starts work.
 *
 * Budgeting rule (4.9.7): profile text must never crowd out the task hits. The
 * profile gets its own cap, the hit section gets a reserved cap, and both are
 * assembled from complete lines where possible. `hits` reports what is actually
 * visible, not what was fetched.
 */

import { existsSync, statSync } from 'node:fs';
import { beforeNul } from '../../lib/text.mjs';
import { formatUpdateNotice, readCachedUpdate } from '../../lib/version-check.mjs';

const CONTEXT_BUDGET = 1800;
const HIT_TEXT_LIMIT = 220;
const SCOPE_LABEL_LIMIT = 180;
const SCOPE_SOURCE_LIMIT = 260;
const OMITTED = '…';
const FOOTER = '以上内容可能过时。涉及删除、覆盖、外部发送等不可逆动作前，先 memory_search 复核。';
const TRACE_REASONS = new Set(['problem-key', 'lexical', 'semantic', 'graph', 'event', 'profile', 'code', 'stale', 'contested']);

/** Map the existing hit fields to one fixed trace reason; no new scoring logic. */
function hitReason(hit) {
  let reason = null;
  if (hit.exactProblem) reason = 'problem-key';
  else {
    const via = String(hit.via ?? '');
    if (via === 'lexical') reason = 'lexical';
    else if (via === 'semantic' || via === 'vector') reason = 'semantic';
    else if (via === 'graph') reason = 'graph';
    else if (via === 'event') reason = 'event';
    else if (hit.contested) reason = 'contested';
    else if (hit.staleRefs?.length) reason = 'stale';
    else reason = 'lexical';
  }
  return TRACE_REASONS.has(reason) ? reason : 'lexical';
}

function clipText(value, budget) {
  const text = String(value ?? '');
  if (budget <= 0) return '';
  if (text.length <= budget) return text;
  if (budget <= OMITTED.length) return text.slice(0, budget);
  const head = text.slice(0, budget - OMITTED.length);
  const newline = head.lastIndexOf('\n');
  const body = (newline > Math.floor(head.length * 0.6) ? head.slice(0, newline) : head).replace(/\s+$/u, '');
  return `${body}${OMITTED}`;
}

function section(title, body, budget) {
  const heading = `## ${title}\n`;
  const clipped = clipText(body, Math.max(0, budget - heading.length));
  return clipped ? heading + clipped : '';
}

function hitLine(hit) {
  const layer = hit.scope && hit.scope !== 'global' ? ` · ${scopeLabel(hit.scope, 90)}` : '';
  const flag = hit.contested ? ' · contested' : '';
  const status = hit.solutionStatus && hit.solutionStatus !== 'unverified' ? ` · ${hit.solutionStatus}` : '';
  const text = beforeNul(hit.text).replace(/\s+/gu, ' ').slice(0, HIT_TEXT_LIMIT);
  const stale = hit.staleRefs?.length ? ' · 源码已变' : '';
  const skill = hit.subtype === 'skill' && hit.kind === 'note'
    ? `【技能】${beforeNul(hit.trigger ?? '').replace(/\s+/gu, ' ').slice(0, 60)} `
    : '';
  return `- [${hit.kind}#${hit.id}] ${skill}${text}${layer}${status}${flag}${stale}`;
}

function hitSection(hits, budget) {
  if (!hits.length || budget <= 0) return { text: '', visible: 0 };
  const headingFor = count => `## 与当前任务相关（${hits.length} 条命中，展示 ${count} 条）\n`;
  let bodyBudget = Math.max(0, budget - headingFor(hits.length).length);
  const lines = [];
  for (const hit of hits) {
    const line = hitLine(hit);
    const cost = line.length + (lines.length ? 1 : 0);
    if (cost <= bodyBudget) {
      lines.push(line);
      bodyBudget -= cost;
      continue;
    }
    // Keep at least one useful hit when the first line alone is oversized. The
    // marker makes the truncation visible instead of returning a clean-looking
    // line that silently lost its evidence.
    if (!lines.length) {
      const clipped = clipText(line, bodyBudget);
      if (clipped) {
        lines.push(clipped);
        bodyBudget = 0;
      }
    }
    break;
  }
  if (!lines.length) return { text: '', visible: 0 };
  let text = headingFor(lines.length) + lines.join('\n');
  while (lines.length > 1 && text.length > budget) {
    lines.pop();
    text = headingFor(lines.length) + lines.join('\n');
  }
  if (text.length > budget) text = clipText(text, budget);
  return { text, visible: lines.length };
}

/**
 * Keep a pathological scope label from consuming the whole context budget.
 * The tail is preserved because project keys end in `#hash`; the head keeps the
 * human-readable project name. The full key is still returned in the JSON
 * envelope, only its displayed form is bounded.
 */
function scopeLabel(value, budget = SCOPE_LABEL_LIMIT) {
  const text = String(value ?? '');
  if (text.length <= budget) return text;
  const tailLength = Math.min(48, Math.max(12, Math.floor(budget / 4)));
  const headLength = Math.max(1, budget - tailLength - 1);
  return `${text.slice(0, headLength)}${OMITTED}${text.slice(-tailLength)}`;
}

/** Return hit lines that actually survived assembly and the final hard clip. */
function visibleHitsIn(text, hits) {
  return hits.filter(hit => hit && text.includes(`- [${hit.kind}#${hit.id}]`));
}

/** Count hit lines that actually survived assembly and the final hard clip. */
function visibleHitCount(text, hits) {
  return visibleHitsIn(text, hits).length;
}

function sourceLabel(source) {
  if (source === 'identity-file') return '.omni-project';
  if (source === 'git-root') return '.git 根';
  if (source === 'path') return '路径派生';
  return '';
}

async function resolveScope(args, toolContext) {
  const explicit = String(args.scope ?? '').trim();
  const requestedCwd = String(args.cwd ?? '').trim();
  let scope = explicit;
  let source = explicit ? '显式 scope' : '';
  let root = null;
  let mismatch = false;

  if (requestedCwd) {
    let location = null;
    try {
      if (existsSync(requestedCwd) && statSync(requestedCwd).isDirectory()) {
        const { openStore, resolveProjectLocation } = await import('../../index.js');
        location = resolveProjectLocation(openStore().db, requestedCwd);
      }
    } catch { /* a broken path is treated as no project identity */ }

    // A bare directory has no project identity for a per-call cwd. Its
    // path-derived key is only a startup compatibility layer, not permission to
    // treat the directory as a project (review OM-08).
    const identified = location && location.source !== 'path';
    const resolved = identified ? location.key : 'global';
    const cwdRoot = identified ? location.root : null;
    const cwdSource = sourceLabel(location?.source);
    const cwdLabel = cwdSource || '未识别项目';

    if (scope && scope !== 'global' && scope !== 'all' && scope !== 'project') {
      if (resolved !== 'global' && resolved === scope) {
        // Same project key, different checkout: use the request's root so file
        // staleness is measured against the checkout the caller named (OM-19).
        // Key, root and source all came from resolveProjectLocation(), so a
        // nested Git checkout cannot make the source say `.git 根` while the key
        // still belongs to a valid parent identity (OM-21).
        root = cwdRoot;
        source = `显式 scope + cwd 参数（${cwdLabel}）`;
      } else {
        mismatch = true;
        // Keep the fixed notice at the head: scopeLabel() preserves the head and
        // tail, so a long key must not clip away the reason (OM-20).
        source = resolved === 'global'
          ? '显式 scope（cwd 未识别项目，未用于代码校验）'
          : `显式 scope（项目键不一致，未用于代码校验；cwd 指向 ${scopeLabel(resolved, 80)}）`;
      }
    } else if (!scope) {
      if (resolved !== 'global') {
        scope = resolved;
        root = cwdRoot;
        source = `cwd 参数（${cwdLabel}）`;
      } else {
        scope = 'global';
        source = 'cwd 未识别项目，回退 global';
      }
    }
  }
  if (!scope && toolContext?.project) {
    scope = String(toolContext.project);
    source = toolContext.projectSource || '启动时识别';
  }
  if (!scope) {
    scope = 'global';
    source = '未识别项目，回退 global';
  }
  return { scope, source, root, mismatch };
}

/** Active task handoff for this scope, capped at 240 chars including heading. */
async function activeTaskSection(scope) {
  try {
    const { openStore, DB_FILE } = await import('../../index.js');
    // A read-only context call must not create a fresh database just to look
    // for tasks; without a database there cannot be an active task.
    if (!existsSync(DB_FILE)) return '';
    const db = openStore().db;
    const row = scope === 'global'
      ? db.prepare("SELECT * FROM task_states WHERE status = 'active' AND scope = 'global' ORDER BY updated_at DESC, created_at DESC LIMIT 1").get()
      : db.prepare("SELECT * FROM task_states WHERE status = 'active' AND (scope = ? OR scope = 'global') ORDER BY CASE WHEN scope = ? THEN 0 ELSE 1 END, updated_at DESC, created_at DESC LIMIT 1").get(scope, scope);
    if (!row) return '';
    let subtasks = [];
    let decisions = [];
    try { subtasks = JSON.parse(String(row.subtasks_json ?? '[]')); } catch { /* ignore malformed */ }
    try { decisions = JSON.parse(String(row.decisions_json ?? '[]')); } catch { /* ignore malformed */ }
    if (!Array.isArray(subtasks)) subtasks = [];
    if (!Array.isArray(decisions)) decisions = [];
    const done = subtasks.filter(item => item?.status === 'completed').length;
    const parts = [`标题：${row.title}`, `进度 ${done}/${subtasks.length}`];
    if (row.next_action) parts.push(`下一步：${row.next_action}`);
    if (decisions.length) parts.push(`最近决策：${decisions[decisions.length - 1]}`);
    return section('当前任务', parts.join('，'), 240);
  } catch {
    return '';
  }
}

export function makeContextTool(host) {
  const run = async (name, args, toolContext) => {
    const def = host.tools.get(name);
    if (!def || typeof def.execute !== 'function') return null;
    try {
      return await def.execute(args, toolContext);
    } catch {
      return null;
    }
  };

  return {
    name: 'memory_context',
    description: 'Call this first, before any other memory tool: returns the standing user profile, the project scope it resolved, and the stored memories most relevant to the current task in one shot.',
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    riskLevel: 'L0',

    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: {
          type: 'string',
          description: 'What the current task is about — the user request verbatim, an error message, a file path. Omit on the very first call of a session to get the profile alone.',
        },
        scope: {
          type: 'string',
          description: "Optional layer: a project scope, 'global', or 'all'. Omit to use the project identified at startup; if the host can pass a workspace, also pass cwd.",
        },
        cwd: {
          type: 'string',
          description: 'Current workspace directory. When set, resolves the project layer for this call, so a host that changes workspaces does not need to restart the MCP process.',
        },
        limit: { type: 'number', description: 'Maximum recalled memories, default 5, max 10.' },
        semantic: {
          type: 'boolean',
          description: 'Set false to skip the bundled semantic model for this call; CLI uses false by default unless --semantic is passed.',
        },
        trace: {
          type: 'boolean',
          description: 'Return a compact compile trace explaining why each visible hit was included and how the budget was used. Default false.',
        },
      },
    },

    output: {
      schema: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          hits: { type: 'number', description: 'Hits actually visible in text.' },
          hitsFound: { type: 'number', description: 'Hits returned by memory_search before the context budget was applied.' },
          scope: { type: 'string' },
          scopeSource: { type: 'string' },
          project: { oneOf: [{ type: 'object', properties: {}, additionalProperties: true }, { type: 'null' }] },
          update: { oneOf: [{ type: 'object', properties: {}, additionalProperties: true }, { type: 'null' }] },
          compileTrace: {
            oneOf: [
              {
                type: 'object',
                properties: {
                  budget: { type: 'object', properties: { total: { type: 'number' }, used: { type: 'number' } } },
                  included: { type: 'array', items: { type: 'object', properties: { kind: { type: 'string' }, id: { type: 'number' }, reason: { type: 'string' } } } },
                  droppedCount: { type: 'number' },
                  compileMs: { type: 'number' },
                },
              },
              { type: 'null' },
            ],
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },

    async execute(args = {}, toolContext = {}) {
      const startedAt = Date.now();
      const limit = Math.min(10, Math.max(1, Number.isFinite(args.limit) ? Number(args.limit) : 5));
      const query = String(args.query ?? '').trim();
      const { scope, source: scopeSource, root: scopeRoot, mismatch: scopeMismatch } = await resolveScope(args, toolContext);
      const profileArgs = { scope };
      const persona = await run('memory_persona', { action: 'get' }, toolContext);
      const profile = await run('memory_profile', profileArgs, toolContext);

      const searchArgs = { query, limit, kind: 'all', scope };
      if (args.semantic !== undefined) searchArgs.semantic = args.semantic;
      const search = query ? await run('memory_search', searchArgs, toolContext) : null;
      const version = readCachedUpdate();
      const notice = formatUpdateNotice(version);

      const personaText = persona && Object.keys(persona.persona ?? {}).length
        ? Object.entries(persona.persona).map(([key, text]) => `- ${key}：${text}`).join('\n')
        : '';
      const profileText = beforeNul(profile?.text ?? '').trim();
      const hasProfile = Boolean(profileText && profileText !== 'memory is empty');
      const hits = Array.isArray(search?.hits) ? search.hits : [];

      // Code facts only appear when this call resolved a concrete project. An
      // explicit global/all request must not inherit the startup project's code
      // index through project_context's host fallback (review OM-07).
      const projectArgs = { ref: query, budget: Math.min(900, CONTEXT_BUDGET) };
      if (scope !== 'all' && scope !== 'global') projectArgs.scope = scope;
      // The project packet's stale marks must be measured against the checkout
      // this request resolved, not the process startup directory (review OM-15).
      if (scopeRoot && scope !== 'all' && scope !== 'global') projectArgs.root = scopeRoot;
      const project = query && scope !== 'all' && scope !== 'global' && !scopeMismatch
        ? await run('project_context', projectArgs, toolContext)
        : null;
      const projectText = beforeNul(project?.text ?? '').trim();
      const hasProject = Boolean(project?.ok && projectText && /^## 项目代码索引/m.test(projectText));

      const scopeSection = `## 记忆范围\n- ${scopeLabel(scope)} · 来源：${scopeLabel(scopeSource, SCOPE_SOURCE_LIMIT)}`;
      const taskSection = await activeTaskSection(scope);
      const noticeSection = notice ? clipText(notice, 240) : '';
      const available = CONTEXT_BUDGET - FOOTER.length - scopeSection.length - taskSection.length - noticeSection.length - 20;
      let hitBudget = hits.length ? Math.min(640, Math.max(240, Math.floor(available * 0.40))) : 0;
      let projectBudget = hasProject ? Math.min(420, Math.max(160, Math.floor(available * 0.22))) : 0;
      let personaBudget = personaText ? Math.min(320, Math.max(120, Math.floor(available * 0.16))) : 0;
      let profileBudget = hasProfile
        ? available - hitBudget - projectBudget - personaBudget
        : 0;
      // A very small remaining profile is not usable. Give it a floor and take
      // the difference from the optional sections, never from the hit reserve.
      if (hasProfile && profileBudget < 220) {
        profileBudget = 220;
        const excess = 220 - (available - hitBudget - projectBudget - personaBudget);
        if (projectBudget > 160) projectBudget = Math.max(160, projectBudget - excess);
        else if (personaBudget > 120) personaBudget = Math.max(120, personaBudget - excess);
      }

      const personaSection = personaText ? section('用户设定', personaText, personaBudget) : '';
      const profileSection = hasProfile ? section('常驻画像', profileText, profileBudget) : '';
      const hitsSection = hitSection(hits, hitBudget);
      const projectSection = hasProject
        ? clipText(projectText, projectBudget)
        : '';

      const parts = [
        noticeSection,
        scopeSection,
        taskSection,
        personaSection,
        profileSection,
        hitsSection.text,
        projectSection,
      ].filter(Boolean);

      if (!personaSection && !profileSection && !hitsSection.text && !projectSection && !noticeSection && !taskSection) {
        const empty = `${scopeSection}\n\n长期记忆为空。这是第一次使用：先正常干活，值得留下的结论再用 memory_write 写入。`;
        const emptyText = clipText(empty, CONTEXT_BUDGET);
        const emptyResult = {
          text: emptyText,
          hits: 0,
          hitsFound: 0,
          scope,
          scopeSource,
          project: null,
          update: version?.updateAvailable ? {
            localVersion: version.localVersion,
            remoteVersion: version.remoteVersion,
            checkedAt: version.checkedAt,
            source: version.source,
          } : null,
        };
        if (args.trace === true) {
          emptyResult.compileTrace = {
            budget: { total: CONTEXT_BUDGET, used: emptyText.length },
            included: [],
            droppedCount: 0,
            compileMs: Math.max(0, Date.now() - startedAt),
          };
        }
        return emptyResult;
      }

      parts.push(FOOTER);
      let text = parts.join('\n\n');
      let visibleHits = hitsSection.visible;
      // The individual caps normally make this unreachable; keep it as a hard
      // guarantee so a long heading or a future section cannot break the
      // adapter's documented 1800-character ceiling. Recompute visibility after
      // this final cut so `hits` never reports a line that was clipped away.
      if (text.length > CONTEXT_BUDGET) {
        text = clipText(text, CONTEXT_BUDGET);
        visibleHits = visibleHitCount(text, hits);
        if (visibleHits !== hitsSection.visible) {
          text = text.replace(
            /(\d+) 条命中，展示 \d+ 条/,
            `$1 条命中，展示 ${visibleHits} 条`,
          );
        }
      }

      const result = {
        text,
        hits: visibleHits,
        hitsFound: hits.length,
        scope,
        scopeSource,
        project: projectText ? {
          stale: Number(project?.stale ?? 0),
          chars: projectSection.length,
          scope,
          source: scopeSource,
        } : null,
        update: version?.updateAvailable ? {
          localVersion: version.localVersion,
          remoteVersion: version.remoteVersion,
          checkedAt: version.checkedAt,
          source: version.source,
        } : null,
      };
      if (args.trace === true) {
        const visible = visibleHitsIn(text, hits).slice(0, 10);
        result.compileTrace = {
          budget: { total: CONTEXT_BUDGET, used: text.length },
          included: visible.map(hit => ({ kind: hit.kind, id: Number(hit.id), reason: hitReason(hit) })),
          droppedCount: Math.max(0, hits.length - visible.length),
          compileMs: Math.max(0, Date.now() - startedAt),
        };
      }
      return result;
    },
  };
}
