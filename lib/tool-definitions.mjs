// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory
import path from 'node:path';
import { backendConfig } from './embed-provider.mjs';
import { indexProject, indexedProjectRoot, projectContext, projectImpact, projectSearch, projectStatus } from './project-index.mjs';
import { isNoiseEntity } from './entity-quality.mjs';
import { canonicalRelationName } from './relation-schema.mjs';
import { inspectToolDefinitions } from './schema-guard.mjs';
import { searchEvents, attachEventFacts } from './event-index.mjs';
import { assertNoNul, beforeNul, replaceNul } from './text.mjs';
import { localDateKey } from './time-range.mjs';
import { bindMemoryRefs, staleRefsForNotes } from './memory-refs.mjs';

/**
 * MCP/DSH tool definitions. The host half binds its runtime through
 * bindToolRuntime() before apply(), so this module stays acyclic.
 */
let DB_FILE, PROFILE_BUDGET, MIN_WRITE_CONTENT_CHARS, contentCharCount, SCOPE_GLOBAL, SOLUTION_STATUSES, auditCrossScope, backfillRemoteBatch, ingestTranscript, parseEventAt, inferEventAt, normalizeTimeRange, enumerateByTime, listNoteCandidates, consolidateProblemNotes, reviewNoteCandidate, backfillVectors, buildProfileText, buildSearchResult, canonicalEntity, currentProject, decideScope, dreamProposals, dreamReplace, dreamRollback, dreamRun, dropDerivedIndexes, enqueueJudge, ensureRemoteDim, entityCache, exportBackup, feedbackFields, findNoteByTextIndex, flushPendingVectors, forgetMemory, hash, importBackup, insertChunk, invalidateProfile, json, linkEntity, localToolDefinitions, markContradictions, maybeRefreshPersona, newScopeFlag, normalizeProblemKey, normalizeScopeInput, now, openStore, pendingVectors, personaGet, personaRefresh, personaSet, prepareCached, queryTerms, rank, reindexBigrams, reindexRow, reindexSemantic, relationCardinality, relationGroupCardinality, resolveProjectKey, restoreMemory, runSearch, scopeClause, searchProblemKey, setRelationCardinality, solutionFields, solutionStatusOf, textBlock, transaction, writeScopeForTool;
let getHostCtx;
let PROMPT_BUDGET_LIVE = 1200;
let GLOBAL_SCOPE_LIVE = 'global';

export function bindToolRuntime(deps) {
  ({
    DB_FILE, PROFILE_BUDGET, MIN_WRITE_CONTENT_CHARS, contentCharCount, SCOPE_GLOBAL, SOLUTION_STATUSES, auditCrossScope, backfillRemoteBatch, ingestTranscript, listNoteCandidates, consolidateProblemNotes, reviewNoteCandidate, backfillVectors, buildProfileText, buildSearchResult, canonicalEntity, currentProject, decideScope, dreamProposals, dreamReplace, dreamRollback, dreamRun, dropDerivedIndexes, enqueueJudge, ensureRemoteDim, entityCache, exportBackup, feedbackFields, findNoteByTextIndex, flushPendingVectors, forgetMemory, hash, importBackup, insertChunk, invalidateProfile, json, linkEntity, localToolDefinitions, markContradictions, maybeRefreshPersona, newScopeFlag, normalizeProblemKey, normalizeScopeInput, now, openStore, pendingVectors, personaGet, personaRefresh, personaSet, prepareCached, queryTerms, rank, reindexBigrams, reindexRow, reindexSemantic, relationCardinality, relationGroupCardinality, resolveProjectKey, restoreMemory, runSearch, scopeClause, searchProblemKey, setRelationCardinality, solutionFields, solutionStatusOf, textBlock, transaction, writeScopeForTool,
    getHostCtx, parseEventAt, inferEventAt, normalizeTimeRange, enumerateByTime,
  } = deps);

  // A global note shares one budget with every other global rule. Long notes
  // are legal, but they silently push shorter rules out of the always-injected
  // section, so writes get a non-blocking hint.
  PROMPT_BUDGET_LIVE = PROFILE_BUDGET;
  GLOBAL_SCOPE_LIVE = SCOPE_GLOBAL;
}

function globalBudgetHint(scope, text) {
  const chars = String(text).length;
  if (String(scope ?? GLOBAL_SCOPE_LIVE) !== GLOBAL_SCOPE_LIVE || chars <= 400) return {};
  return {
    promptBudgetHint: `global note is ${chars} chars; the always-injected global section is ${PROMPT_BUDGET_LIVE} chars and keeps whole rules, so this one can crowd out shorter rules. Keep the headline here and details in docs or searchable notes.`,
  };
}

function skillTextLength(value) {
  return [...String(value)].length;
}

/** Validate and serialize the structured payload of a skill note. */
function normalizeSkillStruct(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('subtype=skill requires struct');
  }
  const trigger = typeof input.trigger === 'string' ? input.trigger.trim() : '';
  if (!trigger || skillTextLength(trigger) > 200) {
    throw new Error('struct.trigger is required and must be at most 200 characters');
  }
  if (!Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > 10) {
    throw new Error('struct.steps must contain 1 to 10 steps');
  }
  const steps = input.steps.map((step) => {
    if (typeof step !== 'string' || !step.trim()) throw new Error('struct.steps entries must be non-empty strings');
    return step.trim();
  });
  if (!Array.isArray(input.boundaries) || input.boundaries.length > 10) {
    throw new Error('struct.boundaries must be an array of 0 to 10 strings');
  }
  const boundaries = input.boundaries.map((item) => {
    if (typeof item !== 'string' || !item.trim()) throw new Error('struct.boundaries entries must be non-empty strings');
    return item.trim();
  });
  const out = { trigger, steps, boundaries };
  if (input.whenNot != null) {
    if (!Array.isArray(input.whenNot) || input.whenNot.length > 10) {
      throw new Error('struct.whenNot must be an array of at most 10 strings');
    }
    out.whenNot = input.whenNot.map((item) => {
      if (typeof item !== 'string' || !item.trim()) throw new Error('struct.whenNot entries must be non-empty strings');
      return item.trim();
    });
  }
  if (input.tests != null) {
    if (!Array.isArray(input.tests) || input.tests.length > 20) {
      throw new Error('struct.tests must be an array of at most 20 entries');
    }
    out.tests = input.tests;
  }
  const serialized = JSON.stringify(out);
  if (serialized.length > 8000) throw new Error('struct is too large (max 8000 serialized characters)');
  return { value: out, json: serialized };
}

function parseSkillStruct(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

const TASK_STATUSES = new Set(['active', 'paused', 'done', 'abandoned']);
const SUBTASK_STATUSES = new Set(['pending', 'in_progress', 'completed', 'blocked']);

function taskString(value, label, max = 2000) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must be a non-empty string`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${label} is too long (max ${max})`);
  return text;
}

function taskOptionalString(value, label, max = 2000) {
  if (value == null) return null;
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} must be a non-empty string when provided`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${label} is too long (max ${max})`);
  return text;
}

function taskStringList(value, label) {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array of strings`);
  const out = [];
  const seen = new Set();
  for (const item of value) {
    const text = taskString(item, `${label} entries`, 1000);
    if (!seen.has(text)) { seen.add(text); out.push(text); }
  }
  return out;
}

function normalizeTaskSubtask(item, { requireDescription }) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('subtasks entries must be objects');
  const id = taskString(item.id, 'subtask.id', 120);
  const out = { id };
  if (item.description !== undefined || requireDescription) {
    out.description = taskString(item.description, `subtask ${id} description`, 1000);
  }
  if (item.status !== undefined) {
    const status = String(item.status).trim().toLowerCase();
    if (!SUBTASK_STATUSES.has(status)) throw new Error(`subtask ${id} status must be pending, in_progress, completed, or blocked`);
    out.status = status;
  } else if (requireDescription) {
    out.status = 'pending';
  }
  if (item.commit !== undefined) out.commit = item.commit == null ? null : taskString(item.commit, `subtask ${id} commit`, 200);
  if (item.notes !== undefined) out.notes = item.notes == null ? null : taskOptionalString(item.notes, `subtask ${id} notes`, 2000);
  return out;
}

function parseJsonArray(raw) {
  try {
    const value = JSON.parse(String(raw ?? '[]'));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function taskFromRow(row) {
  return {
    taskId: row.task_id,
    scope: row.scope,
    title: row.title,
    goal: row.goal ?? null,
    baselineCommit: row.baseline_commit ?? null,
    subtasks: parseJsonArray(row.subtasks_json),
    decisions: parseJsonArray(row.decisions_json),
    blockers: parseJsonArray(row.blockers_json),
    nextAction: row.next_action ?? null,
    status: row.status,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

function taskScopeOf(args, toolContext) {
  const requested = args.scope == null ? null : String(args.scope).trim().toLowerCase();
  if (requested === 'all') throw new Error('memory_task scope cannot be all');
  const normalized = requested ? normalizeScopeInput(requested) : null;
  if (normalized === 'all') throw new Error('memory_task scope cannot be all');
  const scope = normalized || currentProject(toolContext) || SCOPE_GLOBAL;
  if (scope !== SCOPE_GLOBAL && !String(scope).startsWith('proj:')) {
    throw new Error('memory_task scope must be a project key or global');
  }
  return scope;
}

function taskVisible(task, scope) {
  if (!task) return false;
  if (task.scope === scope) return true;
  return scope !== SCOPE_GLOBAL && task.scope === SCOPE_GLOBAL;
}

/** Stable identity across an event hit and the ranked row it points at. */
function hybridHitKey(hit) {
  return hit?.ownerKind
    ? `${hit.ownerKind}#${Number(hit.ownerId)}`
    : `${hit?.kind}#${Number(hit?.id)}`;
}

/** Merge event and ranked hits, then order the selected window by ranked position. */
export function mergeHybridHits(eventHits, rankedHits, limit, offset = 0) {
  const rankedRank = new Map();
  for (const [index, hit] of (rankedHits ?? []).entries()) {
    const key = hybridHitKey(hit);
    if (key && !rankedRank.has(key)) rankedRank.set(key, index + 1);
  }
  const merged = [];
  const seen = new Set();
  for (const hit of [...(eventHits ?? []), ...(rankedHits ?? [])]) {
    const key = hybridHitKey(hit);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(hit);
  }
  // 4.9.6: the same ranked order drives both answer context and citations.
  // An event hit inherits the rank of its owner in the ranked list; event-only
  // hits sort after all ranked evidence. Keeping one order avoids the 4.9.4
  // display loss without changing the selected evidence set.
  const citations = merged
    .map((hit, index) => ({ hit, index, rank: rankedRank.get(hybridHitKey(hit)) ?? null }))
    .sort((a, b) => {
      if (a.rank == null && b.rank == null) return a.index - b.index;
      if (a.rank == null) return 1;
      if (b.rank == null) return -1;
      return a.rank - b.rank || a.index - b.index;
    });
  const citationRank = new Map(citations.map((entry, index) => [hybridHitKey(entry.hit), index + 1]));
  // Select the same event-first budget 4.9.4 used, then sort that selected
  // window by ranked position. Sorting the full candidate set before slicing
  // would change membership and invalidate the 4.9.6 answer arm.
  const selected = merged.slice(offset, offset + Math.max(1, limit));
  const window = selected
    .map(hit => ({ ...hit, citationRank: citationRank.get(hybridHitKey(hit)) ?? null }))
    .sort((a, b) => Number(a.citationRank ?? Number.MAX_SAFE_INTEGER) - Number(b.citationRank ?? Number.MAX_SAFE_INTEGER));
  return {
    total: merged.length,
    hits: window,
    citationOrder: window.map(hit => hybridHitKey(hit)),
  };
}

function defineCaptureTools(ctx, registerLocalTool) {
  const disposers = [];

  disposers.push(registerLocalTool({
    name: 'memory_ingest',
    description: 'Ingest one user/assistant transcript turn from any host. Writes a transcript chunk and, by default, extracts at most three pending note candidates. It never writes a note directly; review candidates with memory_candidate.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        text: { type: 'string', description: 'The transcript turn to store.' },
        role: { type: 'string', enum: ['user', 'assistant', 'system', 'tool', 'note'], description: 'Speaker role; default user.' },
        source: { type: 'string', description: 'Optional provenance, e.g. session id plus turn.' },
        sessionId: { type: 'string', description: 'Optional host session id; also used to remember the project layer.' },
        cwd: { type: 'string', description: 'Working directory used to derive the project layer when scope is omitted.' },
        scope: { type: 'string', description: 'Explicit global/project key. scope=project means the current project; scope=all is rejected.' },
        importance: { type: 'number', description: '0..1 transcript weight (default 0.6 for user, 0.4 for assistant).' },
        extract: { type: 'boolean', description: 'Set false to store the transcript without creating candidates.' },
      },
      required: ['text'],
    },
    output: {
      schema: { type: 'object', properties: { id: { type: 'number' }, deduped: { type: 'boolean' }, scope: { type: 'string' }, sessionId: { type: 'string' }, chars: { type: 'number' }, truncated: { type: 'boolean' }, candidates: { type: 'array', items: {} } } },
      render: (_args, value) => textBlock(`ingested chunk #${value.id}${value.deduped ? ' (duplicate)' : ''} · ${value.candidates?.length ?? 0} candidate(s)`),
    },
    async execute(args, toolContext = {}) {
      const text = replaceNul(args?.text);
      return ingestTranscript({ ...args, text }, toolContext);
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_candidate',
    description: 'Review pending notes extracted from transcripts. action=list shows the queue; action=accept turns one candidate into a note; action=reject dismisses it. Acceptance never bypasses the normal note write path and keeps the chunk source.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['list', 'accept', 'reject'], description: 'Default list.' },
        id: { type: 'number', description: 'Candidate id for accept/reject.' },
        status: { type: 'string', enum: ['pending', 'accepted', 'rejected', 'all'], description: 'List filter; default pending.' },
        scope: { type: 'string', description: 'List/review visibility. Default current project + global; all requires explicit scope=all.' },
        cwd: { type: 'string', description: 'Derive the project layer from a working directory when scope is omitted.' },
        limit: { type: 'number', description: 'List size, 1..100 (default 20).' },
        reason: { type: 'string', description: 'Optional rejection reason.' },
      },
    },
    output: {
      schema: { type: 'object', properties: { action: { type: 'string' }, total: { type: 'number' }, candidates: { type: 'array', items: {} }, noteId: { type: 'number' }, status: { type: 'string' } } },
      render: (_args, value) => value.action === 'list'
        ? textBlock(`${value.total} ${value.status} candidate(s)${value.candidates?.length ? ': ' + value.candidates.map(item => `#${item.id} ${String(item.text).slice(0, 100)}`).join(' | ') : ''}`)
        : textBlock(`${value.action} candidate #${value.id} -> ${value.status}${value.noteId ? ` (note #${value.noteId})` : ''}`),
    },
    async execute(args, toolContext = {}) {
      const action = String(args.action ?? 'list').trim().toLowerCase();
      if (action === 'list') return listNoteCandidates(args, toolContext);
      if (action === 'accept' || action === 'reject') {
        return reviewNoteCandidate(args.id, action, args, toolContext);
      }
      throw new Error('action must be list, accept or reject');
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_consolidate',
    description: 'Consolidate active notes sharing one problemKey into a source-linked summary. Dry-run by default; apply=true supersedes the inputs via superseded_by and preserves summed feedback counters.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        problemKey: { type: 'string', description: 'Stable problem fingerprint; matching is case-insensitive and whitespace-normalized.' },
        scope: { type: 'string', description: 'One exact scope: global or a project key. Defaults to the current project; all/project are rejected.' },
        minNotes: { type: 'number', description: 'Minimum active notes to consolidate, 2..10 (default 2).' },
        apply: { type: 'boolean', description: 'Write the summary and supersede inputs; default false (dry run).' },
      },
      required: ['problemKey'],
    },
    output: {
      schema: { type: 'object', properties: { problemKey: { type: 'string' }, scope: { type: 'string' }, applied: { type: 'boolean' }, notes: { type: 'number' }, noteId: { type: 'number' }, sourceIds: { type: 'array', items: { type: 'number' } }, summary: { type: 'string' }, reason: { type: 'string' } } },
      render: (_args, value) => textBlock(`${value.applied ? 'consolidated' : 'would consolidate'} ${value.notes} note(s)${value.noteId ? ` -> #${value.noteId}` : ''}${value.reason ? ` (${value.reason})` : ''}\n${String(value.summary ?? '').slice(0, 500)}`),
    },
    async execute(args, toolContext = {}) {
      return consolidateProblemNotes(args.problemKey, args, toolContext);
    },
  }));

  return disposers;
}

/** Write/read: durable writes, search, feedback and amendments. */
/** The event time of a ranked hit: event_at when known, else write time. */
function hitEventAt(s, hit) {
  const id = Number(hit?.id);
  try {
    if (hit?.kind === 'fact') {
      const row = prepareCached(s.db, 'SELECT valid_from FROM facts WHERE id = ?').get(id);
      return Number(row?.valid_from ?? hit.ts ?? 0);
    }
    const table = hit?.kind === 'chunk' ? 'chunks' : 'notes';
    const row = prepareCached(s.db, `SELECT event_at, ts FROM ${table} WHERE id = ?`).get(id);
    return Number(row?.event_at ?? row?.ts ?? hit?.ts ?? 0);
  } catch {
    return Number(hit?.ts ?? 0);
  }
}

function defineWriteReadTools(ctx, registerLocalTool) {
  const disposers = [];

  disposers.push(registerLocalTool({
    name: 'memory_write',
    description: 'Store one durable memory. kind=note for conclusions, rules and problem-solving experience; kind=fact for subject/relation/object triples (text optional when the triple is complete); kind=episode for raw observations. Returns the stored id. For experience notes, set problemKey to the stable error signature and solutionStatus to what actually happened.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['note', 'fact', 'episode'], description: 'Which layer to write.' },
        text: { type: 'string', description: 'The memory, stated so it is useful without the original conversation. Required for note and episode; optional for fact when the subject/relation/object triple is supplied. For a solution, include the symptom, what failed, what worked, and the preconditions.' },
        scope: {
          type: 'string',
          description: 'Optional. Omit to let the plugin judge: project-specific wording goes to the current project layer, cross-project rules to global. Pass a project key or global to override; all is read-only and rejected.',
        },
        importance: { type: 'number', description: '0..1 (default 0.35); higher survives prompt-budget trimming longer. Values outside 0..1 are rejected.' },
        source: { type: 'string', description: 'Where this came from, e.g. session id plus turn, or a file path.' },
        subject: { type: 'string', description: 'fact only: the entity.' },
        relation: { type: 'string', description: 'fact only: the predicate.' },
        object: { type: 'string', description: 'fact only: the value.' },
        cardinality: {
          type: 'string',
          enum: ['single', 'multi'],
          description: 'fact only: single (default) replaces the previous value; multi keeps several active values for the same subject+relation.',
        },
        contradicts: {
          type: 'array',
          items: { type: 'number' },
          description: 'note only: ids of earlier notes this one contradicts. Both sides are flagged contested for review; nothing is merged or deleted.',
        },
        problemKey: {
          type: 'string',
          description: 'note only: stable fingerprint for the problem, such as an error code plus the failing command or a short normalized symptom. Matching is case-insensitive and whitespace-normalized.',
        },
        solutionStatus: {
          type: 'string',
          enum: ['verified', 'unverified', 'failed', 'expired'],
          description: 'note only: real-world outcome. verified means the solution worked in practice; failed means a dead end worth remembering; expired means it no longer applies in the current environment.',
        },
        evidence: {
          type: 'string',
          description: 'note only: what proves the status, e.g. a command output, a test result, a URL, or a short verification note.',
        },
        eventAt: {
          type: 'string',
          description: 'Optional: when the thing actually happened, not when you are writing. "2023-05-08", "8 May, 2023", "May 8, 2023", or epoch ms. Required for any backfill of an old conversation; without it the row looks written today and recency ranking will bury it. For kind=fact it becomes valid_from.',
        },
        subtype: {
          type: 'string',
          enum: ['skill'],
          description: 'note only: set "skill" for a reusable experience card. Requires struct and makes memory_search(subtype="skill") able to filter for it.',
        },
        struct: {
          type: 'object',
          description: 'note + subtype=skill only: reusable procedure. trigger (<=200 chars) says when to use it, steps (1-10) say what to do, boundaries (0-10) say where it stops applying; whenNot and tests are optional.',
          additionalProperties: false,
          properties: {
            trigger: { type: 'string' },
            whenNot: { type: 'array', items: { type: 'string' } },
            steps: { type: 'array', items: { type: 'string' } },
            boundaries: { type: 'array', items: { type: 'string' } },
            tests: { type: 'array', items: {} },
          },
          required: ['trigger', 'steps', 'boundaries'],
        },
      },
      required: ['kind'],
    },
    output: {
      schema: { type: 'object', properties: { id: { type: 'number' }, kind: { type: 'string' }, deduped: { type: 'boolean' }, scopeNew: { type: 'boolean' }, contradictsIgnored: { type: 'array', items: {} } } },
      render: (_args, value) => {
      const layer = value.scope === 'global' ? 'global' : (value.scope ? 'project' : '');
      const detail = layer ? ` · ${layer}` : '';
      const reason = value.scopeReason && value.scopeReason !== 'explicit' ? ` (${value.scopeReason})` : '';
      return textBlock(`stored ${value.kind} #${value.id}${detail}${reason}${value.deduped ? ' (duplicate)' : ''}${value.scopeNew ? ' · new project scope' : ''}${value.contradictsIgnored?.length ? ` · ignored contradicts: ${value.contradictsIgnored.join(', ')}` : ''}`);
    },
    },
    async execute(args, toolContext = {}) {
      const s = openStore();
      const kind = String(args.kind ?? 'note').trim().toLowerCase();
      if (!['note', 'fact', 'episode'].includes(kind)) {
        throw new Error('kind must be note, fact, or episode');
      }
      const text = String(args.text ?? '').trim();
      assertNoNul(text, 'text');
      if (args.subject != null) assertNoNul(args.subject, 'subject');
      if (args.relation != null) assertNoNul(args.relation, 'relation');
      if (args.object != null) assertNoNul(args.object, 'object');
      if (args.source != null) assertNoNul(args.source, 'source');
      if (args.evidence != null) assertNoNul(args.evidence, 'evidence');
      let importance = 0.35;
      if (args.importance != null) {
        const value = Number(args.importance);
        if (!Number.isFinite(value) || value < 0 || value > 1) {
          throw new Error('importance must be a number between 0 and 1');
        }
        importance = value;
      }
      if (kind === 'note' && text.length > 4000) {
        throw new Error(`note is ${text.length} characters; split it into smaller notes (max 4000)`);
      }
      // Whitespace, punctuation, zero-width/format characters and symbols are not
      // information. An earlier build accepted "x" as a note; because the profile
      // ranks by importance and not by content, that row took an always-injected
      // slot away from a real rule. Reject the class at the door. Facts are exempt:
      // their text may be derived from subject/relation/object, which the fact
      // branch validates separately.
      const shortCount = contentCharCount(text);
      if (kind !== 'fact' && shortCount < MIN_WRITE_CONTENT_CHARS) {
        throw new Error(`text is too short (${shortCount} content character${shortCount === 1 ? '' : 's'}); store a statement that carries meaning`);
      }
      const requestedStatus = args.solutionStatus == null ? null : String(args.solutionStatus).trim().toLowerCase();
      if (requestedStatus && !SOLUTION_STATUSES.has(requestedStatus)) {
        throw new Error('solutionStatus must be verified, unverified, failed, or expired');
      }
      if (kind !== 'note' && (args.problemKey || requestedStatus || args.evidence)) {
        throw new Error('problemKey, solutionStatus and evidence are note-only');
      }
      const requestedSubtype = args.subtype == null ? null : String(args.subtype).trim().toLowerCase();
      if (requestedSubtype && requestedSubtype !== 'skill') throw new Error('subtype must be skill');
      if (requestedSubtype && kind !== 'note') throw new Error('subtype is note-only');
      if (args.struct != null && requestedSubtype !== 'skill') throw new Error('struct is only allowed with subtype=skill');
      const skill = requestedSubtype === 'skill' ? normalizeSkillStruct(args.struct) : null;
      if (requestedSubtype === 'skill' && !skill) throw new Error('subtype=skill requires struct');
      const problemKey = kind === 'note' ? normalizeProblemKey(args.problemKey) : '';
      const evidence = kind === 'note' ? String(args.evidence ?? '').trim() : '';
      // Event time, never inferred from the clock: a backfilled 2023 conversation
      // is not a today event. An explicit value wins; otherwise the text's own
      // date header is used when it has one; otherwise the row stays unknown.
      const explicitEventAt = parseEventAt(args.eventAt);
      const inferredEventAt = explicitEventAt == null && text ? inferEventAt(text) : null;
      const eventAt = explicitEventAt ?? inferredEventAt ?? null;
      const eventAtSource = explicitEventAt != null ? 'explicit' : (inferredEventAt != null ? 'inferred' : null);
      const project = currentProject(toolContext);
      if (kind === 'fact') {
        const subject = canonicalEntity(s.db, args.subject ?? '');
        const relation = String(args.relation ?? 'is').trim();
        const object = String(args.object ?? args.text ?? '').trim();
        if (!subject) throw new Error('subject is required for kind=fact');
        // `!subject` alone accepted symbol-only subjects like "★★", which then
        // rendered as "- ★★ · 是：容器" and looked like real data. Each end of the
        // tuple must carry a letter/digit, matching the documented contract.
        if (contentCharCount(subject) < 1) throw new Error('subject is required for kind=fact (it must contain a letter or digit)');
        // The fact branch is exempt from the text floor because its text is
        // derived, but that derivation needs both ends: an empty object rendered
        // as "- 实体 · is：" and spent profile budget. Validate the tuple instead.
        if (!relation || contentCharCount(relation) < 1) throw new Error('relation is required for kind=fact');
        if (!object || contentCharCount(object) < 1) throw new Error('object is required for kind=fact (pass object or a non-empty text)');
        const decision = decideScope(args.scope, text, project);
        const factScope = decision.scope;
        const factScopeNew = newScopeFlag(s.db, factScope);
        const requested = args.cardinality === 'single' || args.cardinality === 'multi' ? args.cardinality : null;
        const cardinality = requested ?? relationCardinality(s.db, relation);
        const groupCardinality = relationGroupCardinality(s.db, relation);
        const relationCanonical = canonicalRelationName(relation);
        const ts = now();
        // valid_from is the fact's own time: the date it became true. recorded_at
        // stays the write time so the audit trail keeps both.
        const validFrom = eventAt ?? ts;
        const edgeRelation = canonicalRelationName(relation);
        // Contradiction handling: same subject+relation in the same layer with a
        // different object is invalidated, not deleted. A project write must not
        // expire a global fact, and a global write must not expire project facts.
        const scopeFilter = factScope === SCOPE_GLOBAL
          ? "(scope = 'global' OR scope IS NULL)"
          : 'scope = ?';
        const result = transaction(s.db, () => {
          // Re-read under the write lock. Otherwise two hosts can both see "no
          // current value" and insert two active facts for a single-cardinality
          // relation -- a contradiction the store would then have to untangle.
          // A single canonical group (`版本`) is looked up across aliases; a
          // category group (`位置`/`属性`) and a multi predicate are deduped by
          // canonical object without collapsing distinct facts.
          const currentByCanonical = groupCardinality === 'single' || cardinality === 'multi';
          const current = prepareCached(s.db, `
            SELECT id, object, scope FROM facts
            WHERE subject = ? AND ${currentByCanonical ? 'relation_canonical' : 'relation'} = ? AND valid_to IS NULL AND deleted_at IS NULL
              AND ${scopeFilter}
          `).all(subject, currentByCanonical ? relationCanonical : relation, ...(factScope === SCOPE_GLOBAL ? [] : [factScope]));
          if (requested) setRelationCardinality(s.db, relation, requested);
          const insertFact = () => {
            const factText = text || `${subject} ${relation} ${object}`;
            const info = prepareCached(s.db, `
              INSERT INTO facts(subject, relation, relation_canonical, object, text, valid_from, valid_to, recorded_at, confidence, source, scope, cardinality)
              VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
            `).run(
              subject, relation, relationCanonical, object, factText,
              validFrom, ts, 0.7, args.source ?? null, factScope, cardinality,
            );
            const factId = Number(info.lastInsertRowid);
            reindexRow(s, 'fact', factId, factText);
            // Keep facts/edges for retrieval, but do not grow the object graph
            // with version strings, paths, URLs or instruction sentences. The
            // old read-time filter stays as a second line of defence for rows
            // written before this guard.
            if (!isNoiseEntity(subject)) prepareCached(s.db, 'INSERT OR IGNORE INTO entities(name) VALUES (?)').run(subject);
            if (object && object.length <= 80 && !isNoiseEntity(object)) prepareCached(s.db, 'INSERT OR IGNORE INTO entities(name) VALUES (?)').run(object);
            // The edge is the canonical projection of the fact. The unique
            // active canonical-triple index forbids a second active edge for
            // the same projection, so reuse a legacy edge instead of failing.
            const existingEdge = prepareCached(s.db, `
              SELECT id FROM edges
              WHERE src = ? AND rel_canonical = ? AND dst = ? AND valid_to IS NULL
                AND IFNULL(scope, 'global') = ?
              LIMIT 1
            `).get(subject, edgeRelation, object, factScope);
            if (existingEdge) {
              prepareCached(s.db, 'UPDATE edges SET rel = ? WHERE id = ?').run(edgeRelation, Number(existingEdge.id));
            } else {
              prepareCached(s.db, 'INSERT INTO edges(src, rel, rel_canonical, dst, valid_from, scope, source) VALUES (?, ?, ?, ?, ?, ?, ?)')
                .run(subject, edgeRelation, edgeRelation, object, validFrom, factScope, args.source ?? null);
            }
            return factId;
          };
          // The same canonical object is one fact even when the caller used a
          // different alias. Returning the existing row is what prevents the
          // `当前发布版本` / `当前版本` duplicate pair M30 found.
          const same = current.find(row => String(row.object ?? '') === object);
          if (same) {
            prepareCached(s.db, 'UPDATE facts SET recorded_at = ?, source = COALESCE(?, source) WHERE id = ?')
              .run(ts, args.source ?? null, Number(same.id));
            return { factId: Number(same.id), deduped: true, invalidated: 0 };
          }
          if (cardinality === 'multi') {
            // Several values may be true at once: keep siblings active.
            return { factId: insertFact(), deduped: false, invalidated: 0 };
          }
          for (const row of current) {
            prepareCached(s.db, 'UPDATE facts SET valid_to = ? WHERE id = ?').run(ts, Number(row.id));
            // Edges are the graph projection of a fact. If the fact stops being
            // current, the edge must stop being traversable too.
            if (groupCardinality === 'single') {
              prepareCached(s.db, `
                UPDATE edges SET valid_to = ?
                WHERE src = ? AND rel_canonical = ? AND dst = ? AND valid_to IS NULL
                  AND IFNULL(scope, 'global') = ?
              `).run(ts, subject, relationCanonical, String(row.object ?? ''), row.scope ?? SCOPE_GLOBAL);
            } else {
              prepareCached(s.db, `
                UPDATE edges SET valid_to = ?
                WHERE src = ? AND rel IN (?, ?) AND dst = ? AND valid_to IS NULL
                  AND IFNULL(scope, 'global') = ?
              `).run(ts, subject, relation, edgeRelation, String(row.object ?? ''), row.scope ?? SCOPE_GLOBAL);
            }
          }
          return { factId: insertFact(), deduped: false, invalidated: current.length };
        });
        entityCache = { names: [], at: 0 };
        invalidateProfile();
        maybeRefreshPersona(ctx);
        enqueueJudge(ctx, {
          kind: 'fact', table: 'facts', id: Number(result.factId),
          text: text || `${subject} ${relation} ${object}`,
          project, scope: factScope, confidence: decision.confidence, reason: decision.reason,
        });
        return {
          id: Number(result.factId),
          kind: 'fact',
          deduped: result.deduped,
          invalidated: result.invalidated,
          cardinality,
          scope: factScope,
          scopeReason: decision.reason,
          ...(factScopeNew ? { scopeNew: true } : {}),
        };
      }
      if (kind === 'episode') {
        const decision = decideScope(args.scope, text, project);
        const scopeNew = newScopeFlag(s.db, decision.scope);
        const row = insertChunk(s, {
          text, role: 'note', importance, source: args.source, sessionId: null,
          scope: decision.scope, eventAt,
        });
        if (!row) throw new Error('text is required');
        invalidateProfile();
        enqueueJudge(ctx, {
          kind: 'episode', table: 'chunks', id: Number(row.id), text,
          project, scope: decision.scope, confidence: decision.confidence, reason: decision.reason,
        });
        return { id: row.id, kind: 'episode', deduped: row.deduped, scope: decision.scope, scopeReason: decision.reason, ...(scopeNew ? { scopeNew: true } : {}) };
      }
      const ts = now();
      const decision = decideScope(args.scope, text, project);
      const scope = decision.scope;
      const scopeNew = newScopeFlag(s.db, scope);
      if (!text.trim()) throw new Error('text is required');
      // Explicit ids that do not resolve are reported back instead of being
      // silently dropped: a bulk script must be able to see that it flagged
      // nothing.
      const invalidContradicts = [];
      for (const value of Array.isArray(args.contradicts) ? args.contradicts : []) {
        const id = Number(value);
        const ok = Number.isFinite(id) && id > 0 && id !== 0
          && prepareCached(s.db, 'SELECT id FROM notes WHERE id = ? AND deleted_at IS NULL AND superseded_by IS NULL AND scope = ?').get(id, scope);
        if (!ok) invalidContradicts.push(value);
      }
      // Scope is part of a note's identity: the same wording in two layers is two
      // deliberate records (a global rule and its project-specific restatement).
      const prev = findNoteByTextIndex(s.db, scope, text, 'AND deleted_at IS NULL AND superseded_by IS NULL');
      if (prev) {
        const updates = [];
        const values = [];
        if (problemKey) {
          updates.push('problem_key = ?');
          values.push(problemKey);
        }
        if (requestedStatus) {
          updates.push('solution_status = ?');
          values.push(requestedStatus);
          updates.push('solution_verified_at = ?');
          values.push(requestedStatus === 'verified' ? ts : null);
        }
        if (evidence) {
          updates.push('evidence = ?');
          values.push(evidence);
        }
        if (eventAt != null) {
          updates.push('event_at = ?');
          values.push(eventAt);
        }
        if (skill) {
          updates.push('subtype = ?', 'struct_json = ?');
          values.push('skill', skill.json);
        }
        if (updates.length) {
          transaction(s.db, () => {
            prepareCached(s.db, `UPDATE notes SET ${updates.join(', ')} WHERE id = ?`).run(...values, Number(prev.id));
          });
          invalidateProfile();
        }
        bindMemoryRefs(s.db, { noteId: Number(prev.id), scope, text });
        return {
          id: Number(prev.id),
          kind: 'note',
          deduped: true,
          contradictsIgnored: invalidContradicts,
          scope,
          scopeReason: decision.reason,
          ...(scopeNew ? { scopeNew: true } : {}),
          problemKey: problemKey || prev.problem_key || null,
          solutionStatus: solutionStatusOf(requestedStatus ?? prev.solution_status),
          reuseCount: Number(prepareCached(s.db, 'SELECT reuse_count FROM notes WHERE id = ?').get(Number(prev.id))?.reuse_count ?? 0),
          ...(skill ? { subtype: 'skill' } : {}),
          ...globalBudgetHint(scope, text),
        };
      }
      const result = transaction(s.db, () => {
        // Re-check inside the write transaction. Two hosts can both miss the
        // earlier lookup and then queue up here; the loser of the race would
        // otherwise insert a second identical note.
        const raced = findNoteByTextIndex(s.db, scope, text, 'AND deleted_at IS NULL AND superseded_by IS NULL');
        if (raced) return { noteId: Number(raced.id), raced: true, contestedWith: [] };
        const info = prepareCached(s.db, `
          INSERT INTO notes(
            ts, scope, text, text_hash, importance, source, problem_key, solution_status,
            solution_verified_at, reuse_count, last_used_at, evidence, event_at, subtype, struct_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?, ?)
        `).run(
          ts, scope, text, hash(text), importance, args.source ?? null,
          problemKey || null, requestedStatus,
          requestedStatus === 'verified' ? ts : null,
          evidence || null,
          eventAt,
          requestedSubtype,
          skill ? skill.json : null,
        );
        const noteId = Number(info.lastInsertRowid);
        reindexRow(s, 'note', noteId, text);
        bindMemoryRefs(s.db, { noteId, scope, text });
        const contestedWith = markContradictions(s, noteId, text, args.contradicts, scope);
        return { noteId, contestedWith };
      });
      if (result.raced) {
        // Another host won the race and wrote the same text first. Keep one
        // record, but still record the status/evidence this caller brought.
        const updates = [];
        const values = [];
        if (problemKey) { updates.push('problem_key = ?'); values.push(problemKey); }
        if (requestedStatus) {
          updates.push('solution_status = ?'); values.push(requestedStatus);
          updates.push('solution_verified_at = ?'); values.push(requestedStatus === 'verified' ? ts : null);
        }
        if (evidence) { updates.push('evidence = ?'); values.push(evidence); }
        if (eventAt != null) { updates.push('event_at = ?'); values.push(eventAt); }
        if (skill) { updates.push('subtype = ?', 'struct_json = ?'); values.push('skill', skill.json); }
        if (updates.length) {
          transaction(s.db, () => {
            prepareCached(s.db, `UPDATE notes SET ${updates.join(', ')} WHERE id = ?`).run(...values, result.noteId);
          });
        }
        invalidateProfile();
        bindMemoryRefs(s.db, { noteId: Number(result.noteId), scope, text });
        return {
          id: result.noteId,
          kind: 'note',
          deduped: true,
          contested: false,
          contestedWith: [],
          contradictsIgnored: invalidContradicts,
          scope,
          scopeReason: decision.reason,
          ...(scopeNew ? { scopeNew: true } : {}),
          problemKey: problemKey || null,
          solutionStatus: solutionStatusOf(requestedStatus),
          reuseCount: 0,
          ...(skill ? { subtype: 'skill' } : {}),
          ...globalBudgetHint(scope, text),
        };
      }
      invalidateProfile();
      enqueueJudge(ctx, {
        kind: 'note', table: 'notes', id: Number(result.noteId), text,
        project, scope, confidence: decision.confidence, reason: decision.reason,
      });
      return {
        id: Number(result.noteId),
        kind: 'note',
        deduped: false,
        contested: result.contestedWith.length > 0,
        contestedWith: result.contestedWith,
        contradictsIgnored: invalidContradicts,
        scope,
        scopeReason: decision.reason,
        ...(scopeNew ? { scopeNew: true } : {}),
        problemKey: problemKey || null,
        solutionStatus: solutionStatusOf(requestedStatus),
        reuseCount: 0,
        ...(skill ? { subtype: 'skill' } : {}),
        ...globalBudgetHint(scope, text),
      };
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_task',
    description: 'Persist a cross-session task handoff: goal, subtasks, decisions, blockers, next action. Use on long multi-session work so a new session can resume without the old chat log.',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    riskLevel: 'L2',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['start', 'update', 'get'], description: 'start creates a task and returns its taskId; update merges only the fields supplied; get returns the full task.' },
        taskId: { type: 'string', description: 'Required for update and get.' },
        title: { type: 'string', description: 'Short task title; required for start.' },
        goal: { type: 'string', description: 'What done looks like.' },
        baselineCommit: { type: 'string', description: 'Git commit the task started from.' },
        subtasks: {
          type: 'array',
          description: 'Checklist items. On update they merge by id: existing ids overwrite supplied fields, new ids append.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              description: { type: 'string' },
              status: { type: 'string', enum: ['pending', 'in_progress', 'completed', 'blocked'] },
              commit: { type: 'string' },
              notes: { type: 'string' },
            },
            required: ['id', 'description'],
          },
        },
        decisions: { type: 'array', items: { type: 'string' }, description: 'Decisions already made; update appends new entries and ignores duplicates.' },
        blockers: { type: 'array', items: { type: 'string' }, description: 'Open blockers; update appends new entries and ignores duplicates.' },
        nextAction: { type: 'string', description: 'The next concrete step for whoever resumes.' },
        status: { type: 'string', enum: ['active', 'paused', 'done', 'abandoned'], description: 'Task status; start always begins as active.' },
        scope: { type: 'string', description: 'Optional project key or global; defaults to the current project. all is rejected.' },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object', properties: { taskId: { type: 'string' }, title: { type: 'string' }, status: { type: 'string' } } },
      render: (_args, value) => {
        const done = value.subtasks.filter(item => item.status === 'completed').length;
        const next = value.nextAction ? ` · 下一步：${value.nextAction}` : '';
        return textBlock(`${value.taskId} · ${value.title} · ${value.status} (${done}/${value.subtasks.length})${next}`);
      },
    },
    async execute(args, toolContext = {}) {
      const s = openStore();
      const action = String(args.action ?? '').trim().toLowerCase();
      if (!['start', 'update', 'get'].includes(action)) {
        throw new Error('action must be start, update, or get');
      }
      const scope = taskScopeOf(args, toolContext);
      const ts = now();
      if (action === 'start') {
        const title = taskString(args.title, 'title', 300);
        const goal = taskOptionalString(args.goal, 'goal', 4000);
        const baselineCommit = taskOptionalString(args.baselineCommit, 'baselineCommit', 200);
        const nextAction = taskOptionalString(args.nextAction, 'nextAction', 2000);
        const decisions = args.decisions == null ? [] : taskStringList(args.decisions, 'decisions');
        const blockers = args.blockers == null ? [] : taskStringList(args.blockers, 'blockers');
        const subtasks = [];
        if (args.subtasks != null) {
          if (!Array.isArray(args.subtasks)) throw new Error('subtasks must be an array');
          const ids = new Set();
          for (const item of args.subtasks) {
            const normalized = normalizeTaskSubtask(item, { requireDescription: true });
            if (ids.has(normalized.id)) throw new Error(`duplicate subtask id: ${normalized.id}`);
            ids.add(normalized.id);
            subtasks.push(normalized);
          }
        }
        const result = transaction(s.db, () => {
          let taskId = '';
          for (let attempt = 0; attempt < 10; attempt += 1) {
            const candidate = `task:${ts}:${Math.random().toString(36).slice(2, 8)}`;
            const exists = prepareCached(s.db, 'SELECT 1 FROM task_states WHERE task_id = ?').get(candidate);
            if (!exists) { taskId = candidate; break; }
          }
          if (!taskId) throw new Error('could not allocate a taskId');
          prepareCached(s.db, `
            INSERT INTO task_states(
              task_id, scope, title, goal, baseline_commit, subtasks_json,
              decisions_json, blockers_json, next_action, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
          `).run(
            taskId, scope, title, goal, baselineCommit, JSON.stringify(subtasks),
            JSON.stringify(decisions), JSON.stringify(blockers), nextAction, ts, ts,
          );
          return taskId;
        });
        const row = prepareCached(s.db, 'SELECT * FROM task_states WHERE task_id = ?').get(result);
        return taskFromRow(row);
      }
      const taskId = String(args.taskId ?? '').trim();
      if (!taskId) throw new Error('taskId is required for update and get');
      const current = prepareCached(s.db, 'SELECT * FROM task_states WHERE task_id = ?').get(taskId);
      if (!current || !taskVisible(current, scope)) throw new Error(`task not found: ${taskId}`);
      if (action === 'get') return taskFromRow(current);
      // update: only fields present in the call change.
      const next = taskFromRow(current);
      if (args.title !== undefined) next.title = taskString(args.title, 'title', 300);
      if (args.goal !== undefined) next.goal = args.goal == null ? null : taskOptionalString(args.goal, 'goal', 4000);
      if (args.baselineCommit !== undefined) next.baselineCommit = args.baselineCommit == null ? null : taskOptionalString(args.baselineCommit, 'baselineCommit', 200);
      if (args.nextAction !== undefined) next.nextAction = args.nextAction == null ? null : taskOptionalString(args.nextAction, 'nextAction', 2000);
      if (args.status !== undefined) {
        const status = String(args.status).trim().toLowerCase();
        if (!TASK_STATUSES.has(status)) throw new Error('status must be active, paused, done, or abandoned');
        next.status = status;
      }
      if (args.subtasks !== undefined) {
        if (!Array.isArray(args.subtasks)) throw new Error('subtasks must be an array');
        for (const item of args.subtasks) {
          const id = taskString(item?.id, 'subtask.id', 120);
          const index = next.subtasks.findIndex(existing => existing.id === id);
          if (index === -1) {
            next.subtasks.push(normalizeTaskSubtask(item, { requireDescription: true }));
          } else {
            const patch = normalizeTaskSubtask({ id, ...item }, { requireDescription: false });
            const merged = { ...next.subtasks[index] };
            for (const [key, value] of Object.entries(patch)) {
              if (key !== 'id') merged[key] = value;
            }
            next.subtasks[index] = merged;
          }
        }
      }
      if (args.decisions !== undefined) {
        const additions = taskStringList(args.decisions, 'decisions');
        const seen = new Set(next.decisions);
        for (const item of additions) if (!seen.has(item)) { seen.add(item); next.decisions.push(item); }
      }
      if (args.blockers !== undefined) {
        const additions = taskStringList(args.blockers, 'blockers');
        const seen = new Set(next.blockers);
        for (const item of additions) if (!seen.has(item)) { seen.add(item); next.blockers.push(item); }
      }
      next.updatedAt = ts;
      transaction(s.db, () => {
        prepareCached(s.db, `
          UPDATE task_states SET title = ?, goal = ?, baseline_commit = ?, subtasks_json = ?,
            decisions_json = ?, blockers_json = ?, next_action = ?, status = ?, updated_at = ?
          WHERE task_id = ?
        `).run(
          next.title, next.goal, next.baselineCommit, JSON.stringify(next.subtasks),
          JSON.stringify(next.decisions), JSON.stringify(next.blockers), next.nextAction, next.status, ts, taskId,
        );
      });
      return next;
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_search',
    description: "Recall stored notes, facts, transcripts and problem-solving experience. When blocked by an error or tool failure, search the exact problemKey first: verified solutions rank above unverified notes, while failed attempts stay visible but lower. Then widen to keywords or the web only if the stored experience is absent or weak.",
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'Keywords, an entity, a file path, or a phrase from the original wording. Optional when problemKey is supplied.' },
        problemKey: {
          type: 'string',
          description: 'Exact normalized error signature, e.g. "EADDRINUSE: port 8000" or "npm test fails on node 22". Exact matches are returned first.',
        },
        status: {
          type: 'string',
          enum: ['all', 'verified', 'unverified', 'failed', 'expired'],
          description: 'Optional note status filter. all (default) keeps every layer; a concrete status restricts results to notes with that real-world outcome.',
        },
        kind: {
          type: 'string',
          enum: ['all', 'note', 'fact', 'chunk'],
          description: 'Optional layer filter: note, fact, chunk, or all (default).',
        },
        subtype: {
          type: 'string',
          enum: ['skill'],
          description: 'Optional note subtype filter. "skill" returns only reusable experience cards.',
        },
        cwd: {
          type: 'string',
          description: 'Derive the project layer from a working directory when scope is omitted. CLI --dir uses this.',
        },
        limit: { type: 'number', description: 'Maximum hits, default 8, max 30.' },
        offset: { type: 'number', description: 'Skip this many ranked candidates before returning hits, 0..100 (default 0).' },
        semantic: {
          type: 'boolean',
          description: 'Set false to skip the bundled semantic model and use lexical + hashed-vector recall (CLI default for short-lived processes); MCP/HTTP default true.',
        },
        rerank: { type: 'boolean', description: 'Set false to skip the optional cross-encoder reranker (OMNI_RERANK_*); defaults to the configured provider.' },
        expand: { type: 'boolean', description: 'Set true to pull the nearest members of the same source family (same conversation or document section) behind a strong hit, so single-turn retrieval returns the surrounding rounds as well.' },
        scope: {
          type: 'string',
          description: "Optional layer filter: a project scope (returns that project plus global), 'global', or 'all'. Omit to use the current project when one is known.",
        },
        mode: {
          type: 'string',
          enum: ['ranked', 'enumerate', 'events', 'hybrid'],
          description: "ranked (default) answers 'what best matches this query'. enumerate answers 'everything in this time window', in event-time order with no relevance ranking — use it for list questions such as what someone ate, visited or did in a period. enumerate requires timeRange. events answers 'who did what, when, where' from the derived event index: filter by participants and/or eventTypes, optionally inside a timeRange; every hit carries a real date when one was extractable. hybrid locates events, hydrates each hit with the owner note/chunk original text, then fills the remaining budget from ranked results; use it for who/when/order/quantity questions where an event summary is only a pointer. hybrid defaults to 22 candidates when limit is omitted.",
        },
        participants: {
          type: 'array',
          items: { type: 'string' },
          description: 'events mode (and a soft facet on ranked hits): only rows whose event names this person. Use the name as the conversation wrote it.',
        },
        eventTypes: {
          type: 'array',
          items: { type: 'string', enum: ['action', 'state_change', 'achievement', 'plan', 'social', 'routine'] },
          description: 'events mode: restrict to one or more event kinds, e.g. ["state_change"] for started/stopped/moved facts.',
        },
        hydrate: {
          type: 'boolean',
          description: 'events mode: attach the original note/chunk text behind each event hit. hybrid always hydrates; use it when the event summary is a pointer and the answer needs the exact wording (names, order, quantities) rather than the tuple.',
        },
        timeRange: {
          type: 'object',
          description: 'Optional event-time window, inclusive. Dates are when the thing happened, not when it was written; rows without an event time fall back to their write time. from/to accept "2023-05-01", "8 May, 2023", "May 8, 2023" or epoch ms, and either end may be omitted.',
          properties: {
            from: { type: 'string' },
            to: { type: 'string' },
          },
          additionalProperties: false,
        },
        groupBy: {
          type: 'string',
          enum: ['source', 'day', 'month'],
          description: "enumerate only: how to group the window. source (default) keeps each conversation or document together, day and month bucket by date. Each group returns up to `limit` items plus a `more` count, so a long window stays readable.",
        },
      },
      required: [],
    },
    output: {
      schema: { type: 'object', properties: { total: { type: 'number' }, returned: { type: 'number' }, offset: { type: 'number' }, truncated: { type: 'boolean' }, scope: { type: 'string' }, problemKey: { type: 'string' }, mode: { type: 'string' }, groupCount: { type: 'number' }, groups: { type: 'array', items: { type: 'object' } }, citationOrder: { type: 'array', items: { type: 'string' } }, hits: { type: 'array', items: { type: 'object' } } } },
      render: (_args, value) => {
        if (value.mode === 'hybrid') {
          const span = value.timeRange ? `${value.timeRange.from ?? '…'} .. ${value.timeRange.to ?? '…'}` : 'all time';
          if (!value.hits?.length) return textBlock(`no memory matched (hybrid, ${span}, scope ${value.scope ?? 'all'})`);
          const lines = value.hits.map((hit, index) => {
            const rawDate = hit.date ?? (Number(hit.eventAt) ? new Date(Number(hit.eventAt)).toISOString().slice(0, 10) : null);
            const date = rawDate ?? 'undated';
            const people = hit.participants?.length ? ` · ${hit.participants.join(', ')}` : '';
            const pointer = hit.source ? ` · ${hit.source}` : '';
            const body = String(hit.text ?? hit.snippet ?? hit.eventWhat ?? hit.what ?? '').replace(/\s+/g, ' ');
            return `${index + 1}. [${date}${people}] ${body}${pointer}`;
          });
          return textBlock(`matched ${value.total} candidate(s) · showing ${value.returned} (hybrid: event locate + hydrated text, ${span}, scope ${value.scope ?? 'all'})\n${lines.join('\n')}`);
        }
        if (value.mode === 'events') {
          const span = value.timeRange ? `${value.timeRange.from ?? '…'} .. ${value.timeRange.to ?? '…'}` : 'all time';
          if (!value.hits?.length) return textBlock(`no event matched (${span}, scope ${value.scope ?? 'all'})`);
          const lines = value.hits.map((hit, index) => {
            const date = hit.date ?? 'undated';
            const people = hit.participants?.length ? ` · ${hit.participants.join(', ')}` : '';
            const where = hit.where ? ` · at ${hit.where}` : '';
            const pointer = hit.source ? ` · ${hit.source}` : '';
            const body = hit.text ? String(hit.text).replace(/\s+/g, ' ').slice(0, 320) : hit.what;
            return `${index + 1}. [${date}${people}${where}] ${body}${pointer}`;
          });
          return textBlock(`matched ${value.total} event(s) · showing ${value.returned} (${span}, scope ${value.scope ?? 'all'})\n${lines.join('\n')}`);
        }
        if (value.mode === 'enumerate') {
          const span = value.timeRange ? `${value.timeRange.from ?? '…'} .. ${value.timeRange.to ?? '…'}` : 'all time';
          if (!value.groups?.length) return textBlock(`no memory in ${span} (scope ${value.scope ?? 'all'})`);
          const lines = [`enumerated ${value.total} item(s) in ${span} · ${value.groupCount} group(s), showing ${value.groups.length}${value.offset ? ` from ${value.offset}` : ''} (scope ${value.scope ?? 'all'})`];
          for (const group of value.groups) {
            lines.push('', `${group.label} · ${group.count} item(s)`);
            for (const hit of group.hits) {
              const when = Number(hit.at) ? new Date(Number(hit.at)).toISOString().slice(0, 10) : 'unknown';
              const pointer = hit.source ? ` · ${hit.source}` : '';
              lines.push(`- [${hit.kind}#${hit.id} · ${when}] ${String(hit.snippet ?? hit.text ?? '')}${pointer}`);
            }
            if (group.more) lines.push(`- … +${group.more} more in this group`);
          }
          if (value.capped) lines.push('', 'window was capped at 4000 rows; narrow timeRange for complete coverage');
          return textBlock(lines.join('\n'));
        }
        if (!value.hits.length) return textBlock(`no memory matched (scope ${value.scope ?? 'all'})`);
        const total = Number(value.total ?? value.hits.length);
        const returned = Number(value.returned ?? value.hits.length);
        const offset = Number(value.offset ?? 0);
        const lines = value.hits.map((hit, index) => {
          const pointer = hit.source ? ` · ${hit.source}` : '';
          const flag = hit.contested ? ' · contested' : '';
          const layer = hit.scope && hit.scope !== 'global' ? ` · ${hit.scope}` : '';
          const solution = hit.solutionStatus && hit.solutionStatus !== 'unverified'
            ? ` · ${hit.solutionStatus}${hit.reuseCount ? ` ×${hit.reuseCount}` : ''}`
            : '';
          const problem = hit.problemKey ? ` · key: ${hit.problemKey}` : '';
          const feedback = (hit.usefulCount || hit.misleadingCount)
            ? ` · feedback +${hit.usefulCount ?? 0}/-${hit.misleadingCount ?? 0}`
            : '';
          const score = Number.isFinite(Number(hit.score)) ? ` · ${Number(hit.score).toFixed(3)}` : '';
          const why = hit.why ? ` · ${hit.why}` : '';
          const stale = hit.staleVersion ? ` · old:v${hit.staleVersion}` : '';
          const staleRef = hit.staleRefs?.length ? ' · 源码已变' : '';
          const when = Number(hit.ts) ? ` · ${new Date(Number(hit.ts)).toISOString().slice(0, 10)}` : '';
          const eventDay = hit.eventAt && Number(hit.eventAt) !== Number(hit.ts)
            ? ` · happened ${new Date(Number(hit.eventAt)).toISOString().slice(0, 10)}`
            : '';
          const people = hit.participants?.length ? ` · ${hit.participants.join(', ')}` : '';
          const body = String(hit.snippet ?? hit.text ?? '').replace(/\s+/g, ' ');
          return `${offset + index + 1}. [${hit.kind}#${hit.id}${layer}${flag}${solution}${problem}${feedback}${score}${stale}${staleRef}${when}${eventDay}${people}${why}] ${body}${pointer}`;
        });
        return textBlock(`matched ${total} candidate(s) · showing ${returned}${offset ? ` from ${offset}` : ''} (scope ${value.scope ?? 'all'})\n${lines.join('\n')}`);
      },
    },
    async execute(args, toolContext = {}) {
      const s = openStore();
      let limit = 8;
      if (args.limit != null) {
        const value = Number(args.limit);
        if (!Number.isFinite(value) || value < 1 || value > 30) {
          throw new Error('limit must be a number between 1 and 30');
        }
        limit = Math.floor(value);
      }
      let offset = 0;
      if (args.offset != null) {
        const value = Number(args.offset);
        if (!Number.isFinite(value) || value < 0 || value > 100) {
          throw new Error('offset must be a number between 0 and 100');
        }
        offset = Math.floor(value);
      }
      const query = String(args.query ?? '');
      const problemKey = normalizeProblemKey(args.problemKey);
      const requestedStatus = String(args.status ?? 'all').trim().toLowerCase();
      if (!['all', ...SOLUTION_STATUSES].includes(requestedStatus)) {
        throw new Error('status must be all, verified, unverified, failed, or expired');
      }
      const requestedKind = String(args.kind ?? 'all').trim().toLowerCase();
      if (!['all', 'note', 'fact', 'chunk'].includes(requestedKind)) {
        throw new Error('kind must be all, note, fact, or chunk');
      }
      const requestedSubtype = args.subtype == null ? null : String(args.subtype).trim().toLowerCase();
      if (requestedSubtype && requestedSubtype !== 'skill') {
        throw new Error('subtype must be skill');
      }
      const requested = normalizeScopeInput(args.scope);
      // Retrieval judgement: an explicit request wins; otherwise scope to the
      // current project (plus the global layer), never to every project.
      const project = args.cwd ? resolveProjectKey(s.db, String(args.cwd)) : currentProject(toolContext);
      const scope = requested === 'all' ? null : (requested || project || SCOPE_GLOBAL);
      const range = normalizeTimeRange(args.timeRange);
      const requestedMode = String(args.mode ?? '').trim().toLowerCase();
      if (requestedMode && !['ranked', 'enumerate', 'events', 'hybrid'].includes(requestedMode)) {
        throw new Error('mode must be ranked, enumerate, events, or hybrid');
      }
      const participants = (Array.isArray(args.participants) ? args.participants : args.participants ? [args.participants] : [])
        .map(name => String(name ?? '').trim()).filter(Boolean).slice(0, 8);
      const eventTypes = (Array.isArray(args.eventTypes) ? args.eventTypes : args.eventTypes ? [args.eventTypes] : [])
        .map(type => String(type ?? '').trim()).filter(Boolean).slice(0, 6);
      // A time window is a list question by default: the caller asked "what is in
      // this period", not "what resembles this sentence". Ranking inside a window
      // still needs an explicit mode=ranked.
      const mode = requestedMode || (range ? 'enumerate' : 'ranked');
      const requestedGroupBy = String(args.groupBy ?? 'source').trim().toLowerCase();
      const groupBy = ['source', 'day', 'month'].includes(requestedGroupBy) ? requestedGroupBy : 'source';
      const rangeOut = {
        from: range?.fromMs == null ? null : localDateKey(range.fromMs),
        to: range?.toMs == null ? null : localDateKey(range.toMs),
      };
      // Hybrid is the product-side version of the D arm: event hits locate the
      // owner, hydration replaces the summary with the original wording, and
      // ranked fills the remaining budget. 22 is the validated cat2 budget;
      // an explicit limit still wins.
      const answerLimit = mode === 'hybrid' && args.limit == null ? 22 : limit;
      if (mode === 'hybrid') {
        const terms = queryTerms(query);
        if (!terms.length && !participants.length && !range) {
          return { mode: 'hybrid', scope: scope ?? 'all', total: 0, returned: 0, hits: [], participants, eventTypes, timeRange: rangeOut };
        }
        const eventLimit = Math.min(answerLimit, Math.max(4, Math.floor(answerLimit * 0.55)));
        const eventFound = searchEvents(s.db, {
          scope, range, participants, types: eventTypes, terms, limit: eventLimit, offset: 0, hydrate: true,
        });
        const eventHits = requestedKind && requestedKind !== 'all'
          ? eventFound.hits.filter(hit => hit.ownerKind === requestedKind)
          : eventFound.hits;
        const ranked = terms.length
          ? await runSearch(s, query, Math.min(60, Math.max(answerLimit, 24)), scope, {
            status: requestedStatus,
            kind: requestedKind,
            subtype: requestedSubtype,
            rerank: args.rerank,
            semantic: args.semantic !== false,
            expand: args.expand === true || args.expand === 'true',
          })
          : { hits: [] };
        const rankedHits = attachEventFacts(s.db, ranked.hits ?? []);
        const merged = mergeHybridHits(requestedSubtype ? [] : eventHits, rankedHits, answerLimit, offset);
        let window = merged.hits;
        if (requestedSubtype) {
          window = window.filter(hit => hit.kind === 'note' && hit.subtype === requestedSubtype);
        }
        return {
          ...buildSearchResult({
            total: merged.total,
            returned: window.length,
            offset,
            truncated: offset + window.length < merged.total,
            scope: scope ?? 'all',
            problemKey,
            hits: window,
          }),
          mode: 'hybrid',
          participants,
          eventTypes,
          timeRange: rangeOut,
          citationOrder: merged.citationOrder,
          eventHits: window.filter(hit => hit.kind === 'event').length,
          hydratedEventHits: window.filter(hit => hit.kind === 'event' && hit.hydrated).length,
        };
      }
      if (mode === 'events') {
        // Faceted recall over the derived event index. A bare participant filter
        // or a bare time window is legal: "what happened last May" needs no topic
        // words.
        if (!queryTerms(query).length && !participants.length && !eventTypes.length && !range) {
          return { mode: 'events', scope: scope ?? 'all', total: 0, returned: 0, hits: [], participants, eventTypes, timeRange: rangeOut };
        }
        const found = searchEvents(s.db, {
          scope, range, participants, types: eventTypes, terms: queryTerms(query), limit, offset,
          hydrate: Boolean(args.hydrate),
        });
        return { ...found, mode: 'events', scope: scope ?? 'all', participants, eventTypes, timeRange: rangeOut };
      }
      if (mode === 'enumerate') {
        if (!range) throw new Error('mode=enumerate requires timeRange, for example {from:"2023-05-01", to:"2023-05-31"}');
        const enumerated = enumerateByTime(s, {
          scope, range, kind: requestedKind, status: requestedStatus, groupBy, limit, offset,
        });
        return {
          ...enumerated,
          timeRange: {
            from: range.fromMs == null ? null : localDateKey(range.fromMs),
            to: range.toMs == null ? null : localDateKey(range.toMs),
          },
        };
      }
      if (!queryTerms(query).length && !problemKey) {
        return buildSearchResult({ offset, scope: scope ?? 'all', hits: [] });
      }
      const poolLimit = Math.min(60, Math.max(limit + offset, limit * 3, 24));
      const exact = problemKey && (requestedKind === 'all' || requestedKind === 'note')
        ? searchProblemKey(s, problemKey, poolLimit, scope, { status: requestedStatus, subtype: requestedSubtype })
        : [];
      const result = queryTerms(query).length
        ? await runSearch(s, query, poolLimit, scope, { status: requestedStatus, kind: requestedKind, subtype: requestedSubtype, rerank: args.rerank, semantic: args.semantic !== false, expand: args.expand === true || args.expand === 'true' })
        : { total: 0, returned: 0, truncated: false, hits: [] };
      const merged = [];
      const seen = new Set();
      for (const hit of [...exact, ...result.hits]) {
        if (requestedSubtype && !(hit.kind === 'note' && hit.subtype === requestedSubtype)) continue;
        const key = `${hit.kind}:${hit.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(hit);
      }
      const total = merged.length;
      let window = merged.slice(offset, offset + limit);
      if (range) {
        // Explicit mode=ranked with a window: rank as usual, then drop hits whose
        // event time falls outside it, and expose that time so the reader can see
        // why a hit survived.
        window = window
          .map(hit => ({ ...hit, at: hitEventAt(s, hit) }))
          .filter(hit => (range.fromMs == null || hit.at >= range.fromMs) && (range.toMs == null || hit.at <= range.toMs));
      }
      // Facet enrichment, not ranking: the tuple adds `eventAt` / `participants`
      // so the caller can read a real date instead of parsing prose.
      window = attachEventFacts(s.db, window);
      if (participants.length) {
        const wanted = participants.map(name => name.toLowerCase());
        const escapeRe = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        window = window.filter(hit => {
          const names = (hit.participants ?? []).map(name => String(name).toLowerCase());
          // Exact whole-name match first: Ann must not match Anna.
          if (names.some(name => wanted.includes(name))) return true;
          // Fallback for rows without an event tuple: match the body, but keep
          // Latin names boundary-aware for the same reason.
          const body = String(hit.eventWhat ?? hit.text ?? '').toLowerCase();
          return wanted.some(want => /[\u4e00-\u9fa5]/u.test(want)
            ? body.includes(want)
            : new RegExp(`(^|[^\\p{L}])${escapeRe(want)}($|[^\\p{L}])`, 'u').test(body));
        });
      }
      return {
        ...buildSearchResult({
          total,
          returned: window.length,
          offset,
          truncated: offset + window.length < total,
          scope: scope ?? 'all',
          problemKey,
          hits: window,
        }),
        mode: 'ranked',
      };
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_solution_report',
    description: 'Close the loop after trying a stored solution or reusing a skill card. success marks the note verified and increments its reuse count; failed records a dead end; expired marks it as no longer applicable. Call this after the result is known, not before.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        id: { type: 'number', description: 'Note id returned by memory_write or memory_search.' },
        outcome: {
          type: 'string',
          enum: ['success', 'failed', 'expired'],
          description: 'success: the solution worked in practice; failed: it did not solve the problem; expired: it no longer applies in the current environment.',
        },
        evidence: {
          type: 'string',
          description: 'Optional: command output, test result, URL, or a short note showing why the outcome is credible.',
        },
      },
      required: ['id', 'outcome'],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          id: { type: 'number' }, solutionStatus: { type: 'string' },
          reuseCount: { type: 'number' }, lastUsedAt: { type: 'number' },
        },
      },
      render: (_args, value) => textBlock(
        `solution #${value.id} -> ${value.solutionStatus} (reused ${value.reuseCount}×)`,
      ),
    },
    async execute(args = {}, toolContext = {}) {
      const id = Number(args.id);
      const outcome = String(args.outcome ?? '').trim().toLowerCase();
      if (!Number.isFinite(id) || id <= 0) throw new Error('id is required');
      if (!['success', 'failed', 'expired'].includes(outcome)) {
        throw new Error('outcome must be success, failed, or expired');
      }
      const s = openStore();
      const scope = writeScopeForTool(toolContext, args.scope);
      const filter = scopeClause('scope', scope);
      const note = prepareCached(s.db, `
        SELECT id, solution_status, reuse_count, problem_key
        FROM notes WHERE id = ? AND deleted_at IS NULL AND superseded_by IS NULL ${filter.sql}
      `).get(id, ...filter.params);
      if (!note) throw new Error(`note ${id} not found, inactive, or outside the current project`);
      const ts = now();
      const status = outcome === 'success' ? 'verified' : outcome === 'failed' ? 'failed' : 'expired';
      transaction(s.db, () => {
        prepareCached(s.db, `
          UPDATE notes
          SET solution_status = ?, reuse_count = reuse_count + 1,
            last_used_at = ?, solution_verified_at = ?, evidence = COALESCE(?, evidence)
          WHERE id = ?
        `).run(status, ts, outcome === 'success' ? ts : null, String(args.evidence ?? '').trim() || null, id);
      });
      invalidateProfile();
      const updated = prepareCached(s.db, `
        SELECT solution_status, reuse_count, last_used_at, solution_verified_at
        FROM notes WHERE id = ?
      `).get(id);
      return {
        id,
        solutionStatus: solutionStatusOf(updated?.solution_status),
        reuseCount: Number(updated?.reuse_count ?? 0),
        lastUsedAt: updated?.last_used_at ?? ts,
        verifiedAt: updated?.solution_verified_at ?? null,
      };
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_feedback',
    description: 'Record whether a recalled note or fact was useful or misleading. This is the quality signal for ranking: useful votes lift a memory, misleading votes push it down. Call it after actually using the memory and observing the outcome.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['note', 'fact'], description: 'Which memory type the id belongs to.' },
        id: { type: 'number', description: 'Id returned by memory_search or memory_get.' },
        rating: { type: 'string', enum: ['useful', 'misleading'], description: 'useful: it helped solve the task; misleading: it was stale, wrong, or sent you down a dead end.' },
        scope: { type: 'string', description: 'Omit for the current project plus global. Pass all only for an explicit cross-project audit.' },
      },
      required: ['kind', 'id', 'rating'],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          kind: { type: 'string' }, id: { type: 'number' }, rating: { type: 'string' },
          usefulCount: { type: 'number' }, misleadingCount: { type: 'number' },
          feedbackCount: { type: 'number' }, lastFeedbackAt: { type: 'number' }, quality: { type: 'number' },
        },
      },
      render: (_args, value) => textBlock(
        `feedback ${value.kind}#${value.id} -> ${value.rating} (quality ${value.quality}; useful ${value.usefulCount}, misleading ${value.misleadingCount})`,
      ),
    },
    async execute(args = {}, toolContext = {}) {
      const kind = String(args.kind ?? '').trim().toLowerCase();
      if (kind !== 'note' && kind !== 'fact') throw new Error('kind must be note or fact');
      const id = Number(args.id);
      if (!Number.isFinite(id) || id <= 0) throw new Error('id is required');
      const rating = String(args.rating ?? '').trim().toLowerCase();
      if (rating !== 'useful' && rating !== 'misleading') throw new Error('rating must be useful or misleading');
      const requestedScope = args.scope;
      const scope = writeScopeForTool(toolContext, requestedScope, { allowAll: true });
      const s = openStore();
      if (scope === null) auditCrossScope(s.db, 'memory_feedback', id);
      const table = kind === 'note' ? 'notes' : 'facts';
      const activeSql = kind === 'fact' ? 'AND valid_to IS NULL' : 'AND superseded_by IS NULL';
      const filter = scopeClause('scope', scope);
      const row = prepareCached(s.db, `SELECT id FROM ${table} WHERE id = ? AND deleted_at IS NULL ${activeSql} ${filter.sql}`).get(id, ...filter.params);
      if (!row) throw new Error(`${kind} ${id} not found, inactive, or outside the current project`);
      const ts = now();
      const useful = rating === 'useful' ? 1 : 0;
      const misleading = rating === 'misleading' ? 1 : 0;
      transaction(s.db, () => {
        prepareCached(s.db, `
          UPDATE ${table}
          SET recall_count = recall_count + 1, last_recall_at = ?,
            useful_count = useful_count + ?, misleading_count = misleading_count + ?
          WHERE id = ?
        `).run(ts, useful, misleading, id);
      });
      const updated = prepareCached(s.db, `
        SELECT recall_count, useful_count, misleading_count, last_recall_at FROM ${table} WHERE id = ?
      `).get(id);
      return {
        kind, id, rating,
        feedbackCount: Number(updated?.recall_count ?? 0),
        lastFeedbackAt: updated?.last_recall_at ?? null,
        usefulCount: Number(updated?.useful_count ?? 0),
        misleadingCount: Number(updated?.misleading_count ?? 0),
        quality: Number(feedbackFields(updated ?? {}).quality),
      };
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_get',
    description: 'Progressive disclosure: fetch full records by id after memory_search returned a compact hit. Accepts up to 20 items. Scope defaults to the current project; pass all only when auditing across projects.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        items: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              kind: { type: 'string', enum: ['note', 'fact', 'chunk'] },
              id: { type: 'number' },
            },
            required: ['kind', 'id'],
          },
        },
        scope: { type: 'string', description: 'Optional scope filter: a project key, global, project, or all. Defaults to the current project plus global.' },
      },
      required: ['items'],
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { type: 'object' } },
          missing: { type: 'array', items: { type: 'object' } },
          scope: { type: 'string' },
        },
      },
      render: (_args, value) => textBlock(
        `loaded ${value.items.length} item(s)${value.missing.length ? `; missing ${value.missing.length}` : ''}\n`
        + value.items.map(item => `- [${item.kind}#${item.id}] ${String(item.text ?? '').replace(/\s+/g, ' ').slice(0, 180)}`).join('\n'),
      ),
    },
    async execute(args = {}, toolContext = {}) {
      const items = Array.isArray(args.items) ? args.items : [];
      if (!items.length) throw new Error('items must contain at least one item');
      if (items.length > 20) throw new Error('items may contain at most 20 entries');
      const requested = normalizeScopeInput(args.scope);
      const scope = requested === 'all' ? null : (requested || currentProject(toolContext) || SCOPE_GLOBAL);
      const s = openStore();
      const loaded = [];
      const missing = [];
      for (const item of items) {
        const kind = String(item?.kind ?? '').trim().toLowerCase();
        const id = Number(item?.id);
        if (!['note', 'fact', 'chunk'].includes(kind) || !Number.isFinite(id) || id <= 0) {
          missing.push({ kind, id: Number.isFinite(id) ? id : null, reason: 'invalid item' });
          continue;
        }
        try {
          if (kind === 'note') {
            const filter = scopeClause('scope', scope, false);
            const row = prepareCached(s.db, `
              SELECT * FROM notes
              WHERE id = ? AND deleted_at IS NULL AND superseded_by IS NULL ${filter.sql}
            `).get(id, ...filter.params);
            if (!row) { missing.push({ kind, id, reason: 'not active or out of scope' }); continue; }
            const staleRefs = staleRefsForNotes(s.db, [{ kind: 'note', id }]).get(id) ?? [];
            loaded.push({
              kind, id: Number(row.id), ts: Number(row.ts), scope: row.scope ?? 'global',
              text: beforeNul(row.text), importance: Number(row.importance ?? 0.5),
              source: beforeNul(row.source ?? ''), revision: Number(row.revision ?? 1),
              contested: Number(row.contested ?? 0) === 1,
              ...(row.subtype === 'skill' ? { subtype: 'skill', struct: parseSkillStruct(row.struct_json) } : {}),
              ...solutionFields(row), ...feedbackFields(row),
              ...(staleRefs.length ? { staleRefs } : {}),
            });
          } else if (kind === 'fact') {
            const filter = scopeClause('scope', scope);
            const row = prepareCached(s.db, `
              SELECT * FROM facts
              WHERE id = ? AND deleted_at IS NULL AND valid_to IS NULL ${filter.sql}
            `).get(id, ...filter.params);
            if (!row) { missing.push({ kind, id, reason: 'not active or out of scope' }); continue; }
            loaded.push({
              kind, id: Number(row.id), ts: Number(row.valid_from), scope: row.scope ?? 'global',
              subject: beforeNul(row.subject), relation: beforeNul(row.relation), object: beforeNul(row.object),
              text: beforeNul(row.text ?? `${row.subject} ${row.relation} ${row.object}`),
              validFrom: Number(row.valid_from), validTo: row.valid_to === null ? null : Number(row.valid_to),
              confidence: Number(row.confidence ?? 0.7), source: beforeNul(row.source ?? ''),
              contested: Number(row.contested ?? 0) === 1, ...feedbackFields(row),
            });
          } else {
            const filter = scopeClause('scope', scope);
            const row = prepareCached(s.db, `
              SELECT * FROM chunks
              WHERE id = ? AND deleted_at IS NULL ${filter.sql}
            `).get(id, ...filter.params);
            if (!row) { missing.push({ kind, id, reason: 'not active or out of scope' }); continue; }
            loaded.push({
              kind, id: Number(row.id), ts: Number(row.ts), scope: row.scope ?? null,
              role: row.role, sessionId: row.session_id ?? null, source: beforeNul(row.source ?? ''),
              text: beforeNul(row.text), importance: Number(row.importance ?? 0.5),
            });
          }
        } catch (error) {
          missing.push({ kind, id, reason: String(error?.message ?? error) });
        }
      }
      return { items: loaded, missing, scope: scope ?? 'all' };
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_amend',
    description: 'Amend one note by creating a new revision. The old row is superseded, not deleted, so the revision chain remains auditable. Use this instead of write + contradicts + forget for a corrected note.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        id: { type: 'number', description: 'Active note id to revise.' },
        text: { type: 'string', description: 'The complete corrected note text, max 4000 characters.' },
        reason: { type: 'string', description: 'Optional short reason for the amendment; stored as an [amend] entry in evidence.' },
        scope: { type: 'string', description: 'Omit for the current project plus global. Pass all only for an explicit cross-project audit.' },
      },
      required: ['id', 'text'],
    },
    output: {
      schema: { type: 'object', properties: { id: { type: 'number' }, revision: { type: 'number' }, superseded: { type: 'number' }, scope: { type: 'string' } } },
      render: (_args, value) => textBlock(`amended note #${value.superseded} -> #${value.id} (revision ${value.revision})`),
    },
    async execute(args = {}, toolContext = {}) {
      const id = Number(args.id);
      if (!Number.isFinite(id) || id <= 0) throw new Error('id is required');
      const text = String(args.text ?? '').trim();
      assertNoNul(text, 'text');
      if (!text) throw new Error('text is required');
      if (text.length > 4000) throw new Error(`note is ${text.length} characters; split it into smaller notes (max 4000)`);
      // Amending a real note down to "x" would re-create exactly the junk the
      // write gate now rejects, so the same information floor applies here.
      const shortCount = contentCharCount(text);
      if (shortCount < MIN_WRITE_CONTENT_CHARS) {
        throw new Error(`text is too short (${shortCount} content character${shortCount === 1 ? '' : 's'}); store a statement that carries meaning`);
      }
      const requestedScope = args.scope;
      const scope = writeScopeForTool(toolContext, requestedScope, { allowAll: true });
      const s = openStore();
      if (scope === null) auditCrossScope(s.db, 'memory_amend', id);
      const filter = scopeClause('scope', scope);
      const old = prepareCached(s.db, `
        SELECT * FROM notes
        WHERE id = ? AND deleted_at IS NULL AND superseded_by IS NULL ${filter.sql}
      `).get(id, ...filter.params);
      if (!old) throw new Error(`note ${id} not found, inactive, or outside the current project`);
      if (String(old.text ?? '') === text) throw new Error('new text is identical to the current revision');
      const duplicate = findNoteByTextIndex(
        s.db, old.scope, text, 'AND deleted_at IS NULL AND superseded_by IS NULL AND id <> ?', [id],
      );
      if (duplicate) throw new Error(`an active note with the same text already exists: #${duplicate.id}`);
      const reason = String(args.reason ?? '').trim();
      const evidence = reason
        ? `${old.evidence ? `${old.evidence}\n` : ''}[amend] ${reason}`
        : (old.evidence ?? null);
      const ts = now();
      const result = transaction(s.db, () => {
        const info = prepareCached(s.db, `
          INSERT INTO notes(
            ts, scope, text, text_hash, importance, source, revision, contested,
            problem_key, solution_status, solution_verified_at, reuse_count, last_used_at, evidence,
            verification, verified_at, recall_count, last_recall_at, useful_count, misleading_count,
            subtype, struct_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          ts, old.scope, text, hash(text), Number(old.importance ?? 0.5), old.source ?? null,
          Number(old.revision ?? 1) + 1, Number(old.contested ?? 0),
          old.problem_key ?? null, old.solution_status ?? null, old.solution_verified_at ?? null,
          Number(old.reuse_count ?? 0), old.last_used_at ?? null, evidence,
          old.verification ?? null, old.verified_at ?? null,
          Number(old.recall_count ?? 0), old.last_recall_at ?? null,
          Number(old.useful_count ?? 0), Number(old.misleading_count ?? 0),
          old.subtype ?? null, old.struct_json ?? null,
        );
        const newId = Number(info.lastInsertRowid);
        prepareCached(s.db, 'UPDATE notes SET superseded_by = ? WHERE id = ?').run(newId, id);
        dropDerivedIndexes(s, 'note', id);
        reindexRow(s, 'note', newId, text);
        return newId;
      });
      invalidateProfile();
      bindMemoryRefs(s.db, { noteId: Number(result), scope: old.scope, text });
      return {
        id: Number(result),
        revision: Number(old.revision ?? 1) + 1,
        superseded: id,
        scope: old.scope,
      };
    },
  }));

  return disposers;
}

/** Maintenance: reindex, persona, graph links, backup and forgetting. */
function defineMaintenanceTools(ctx, registerLocalTool) {
  const disposers = [];

  disposers.push(registerLocalTool({
    name: 'memory_reindex',
    description: 'Rebuild derived indexes. Vectors: backfill for the active embedding backend (after switching OMNI_EMBED_URL/model or restoring an old database). semantic: backfill the bundled local semantic index. bigrams: rebuild the whole CJK two-character index in one call (a large legacy store otherwise needs many restarts).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        limit: { type: 'number', description: 'Maximum rows to process this call, default 200, max 1000.' },
        bigrams: { type: 'boolean', description: 'true rebuilds the entire CJK bigram index (explicit, can take a while on large stores).' },
        vectors: { type: 'boolean', description: 'Also run the active hashed/remote vector backfill.' },
        semantic: { type: 'boolean', description: 'true backfills the bundled local semantic index (BGE-small-zh int8, no model download).' },
        semanticForce: { type: 'boolean', description: 'With semantic: true, delete the current model signature first and rebuild it from source text (repairs stale vectors).' },
      },
    },
    output: {
      schema: { type: 'object', properties: { processed: { type: 'number' }, queued: { type: 'number' }, backend: { type: 'string' }, bigrams: { type: 'object' }, semantic: { type: 'object' } } },
      render: (_args, value) => textBlock(`reindexed ${value.processed} rows (${value.backend}${value.queued ? `, ${value.queued} queued` : ''})${value.semantic ? `; semantic ${value.semantic.processed ?? 0} (${value.semantic.enabled === false ? value.semantic.reason : value.semantic.model})` : ''}${value.bigrams ? `; bigrams ${value.bigrams.scanned} in ${value.bigrams.passes} pass(es)` : ''}`),
    },
    async execute(args = {}) {
      const s = openStore();
      const bigrams = args.bigrams === true ? reindexBigrams(s) : null;
      const config = backendConfig();
      const limit = Math.min(1000, Math.max(1, Number(args.limit ?? 200)));
      const wantSemantic = args.semantic === true;
      const wantSemanticForce = args.semanticForce === true;
      if (wantSemanticForce && !wantSemantic) throw new Error('semanticForce requires semantic: true');
      const wantVectors = args.vectors === true || (args.semantic !== true && args.bigrams !== true);
      const semantic = wantSemantic ? await reindexSemantic(s, limit, { force: wantSemanticForce }) : null;
      if (!wantVectors) {
        return {
          processed: semantic?.processed ?? 0,
          queued: semantic?.pending ?? 0,
          backend: semantic?.enabled === false ? config.kind : 'local',
          bigrams,
          semantic,
        };
      }
      if (config.kind === 'hashed') {
        const before = Number(prepareCached(s.db, 'SELECT COUNT(*) AS n FROM vectors').get().n);
        backfillVectors(s.db, { limit });
        const after = Number(prepareCached(s.db, 'SELECT COUNT(*) AS n FROM vectors').get().n);
        return { processed: Math.max(0, after - before), queued: 0, backend: 'hashed', ...(bigrams ? { bigrams } : {}), ...(semantic ? { semantic } : {}) };
      }
      const dim = await ensureRemoteDim(s);
      if (!dim) throw new Error('remote embedding endpoint did not return a dimension');
      let processed = 0;
      while (processed < limit) {
        await backfillRemoteBatch(s);
        const before = pendingVectors.size;
        if (!before) break;
        await flushPendingVectors(s);
        const after = pendingVectors.size;
        if (after >= before) break;
        processed += before - after;
      }
      return { processed, queued: pendingVectors.size, backend: `remote:${dim}`, ...(bigrams ? { bigrams } : {}), ...(semantic ? { semantic } : {}) };
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_persona',
    description: 'Read or write the long-lived user settings (name, personality, habits, preferences, custom fields). These are injected into the system prompt; values are plain text.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['get', 'set', 'refresh'], description: 'get reads, set replaces, refresh synthesizes settings from recent global memory.' },
        values: {
          type: 'object',
          additionalProperties: true,
          description: 'set only: map of field -> text. Empty values are removed; total length is capped at 4000 characters.',
        },
        apply: { type: 'boolean', description: 'refresh only: false previews; true (default) writes the merged result. Unknown fields already in persona are preserved.' },
        useModel: { type: 'boolean', description: 'refresh only: true sends evidence to the host model for refinement; false (default) uses offline rules only.' },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object', properties: { persona: { type: 'object' } } },
      render: (_args, value) => textBlock(
        Object.keys(value.persona).length
          ? Object.entries(value.persona).map(([key, text]) => `${key}：${text}`).join('\n')
          : 'no persona settings',
      ),
    },
    async execute(args = {}) {
      const s = openStore();
      if (String(args.action) === 'refresh') {
        return personaRefresh(getHostCtx(), {
          apply: args.apply !== false,
          model: args.useModel === true,
        });
      }
      if (String(args.action) === 'set') {
        if (!args.values || typeof args.values !== 'object') throw new Error('values is required for set');
        return { persona: personaSet(s.db, args.values) };
      }
      return { persona: personaGet(s.db) };
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_link_entity',
    description: 'Register an entity alias and merge existing facts/edges written under that alias into the canonical name. Dry run by default; apply=true rewrites the rows.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        alias: { type: 'string', description: 'The alternate spelling, e.g. "deploy" or "上线".' },
        canonical: { type: 'string', description: 'The canonical entity name to merge into.' },
        apply: { type: 'boolean', description: 'false (default) reports how many facts/edges would move; true rewrites them.' },
      },
      required: ['alias', 'canonical'],
    },
    output: {
      schema: { type: 'object', properties: { alias: { type: 'string' }, canonical: { type: 'string' }, affectedFacts: { type: 'number' }, affectedEdges: { type: 'number' }, applied: { type: 'boolean' } } },
      render: (_args, value) => textBlock(`${value.applied ? 'linked' : 'would link'} "${value.alias}" -> "${value.canonical}" (${value.affectedFacts} facts, ${value.affectedEdges} edges)`),
    },
    async execute(args = {}) {
      return linkEntity(openStore(), args.alias, args.canonical, { apply: args.apply === true });
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_export',
    description: 'Write a portable JSON backup (notes, facts, transcripts, edges, entities, relations, entity aliases, persona). Vectors are derived and excluded. Tombstones are included by default so a later restore can revive them.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        path: { type: 'string', description: 'Backup file name (single basename, .json only) inside $OMNI_HOME/memory/backups. Defaults to a timestamped name; absolute paths and subdirectories are rejected.' },
        activeOnly: { type: 'boolean', description: 'true exports only live rows (no tombstones, superseded notes or expired facts).' },
      },
    },
    output: {
      schema: { type: 'object', properties: { path: { type: 'string' }, counts: { type: 'object' } } },
      render: (_args, value) => textBlock(`exported ${value.counts.notes} notes, ${value.counts.facts} facts, ${value.counts.chunks} transcripts -> ${value.path}`),
    },
    async execute(args = {}) {
      const s = openStore();
      return exportBackup(s, { path: args.path, audit: !args.activeOnly });
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_import',
    description: 'Merge a JSON backup written by memory_export. Dry run by default: pass dryRun=false to write. Rows are deduplicated by content, not by id; vectors are rebuilt.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        path: { type: 'string', description: 'Backup file name (single basename, .json only) inside $OMNI_HOME/memory/backups.' },
        dryRun: { type: 'boolean', description: 'true (default) reports what would be imported without writing.' },
      },
      required: ['path'],
    },
    output: {
      schema: { type: 'object', properties: { notes: { type: 'number' }, facts: { type: 'number' }, chunks: { type: 'number' }, edges: { type: 'number' }, relations: { type: 'number' }, entityAliases: { type: 'number' }, persona: { type: 'number' }, skipped: { type: 'number' }, dryRun: { type: 'boolean' } } },
      render: (_args, value) => textBlock(`${value.dryRun ? 'would import' : 'imported'} ${value.notes} notes, ${value.facts} facts, ${value.chunks} transcripts, ${value.edges} edges, ${value.relations} relations, ${value.entityAliases} aliases, ${value.persona} persona (skipped ${value.skipped})`),
    },
    async execute(args = {}) {
      const s = openStore();
      if (!args.path) throw new Error('path is required');
      return importBackup(s, { path: String(args.path), dryRun: args.dryRun !== false });
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_restore',
    description: 'Revive one tombstoned memory (kind + id). Derived indexes are rebuilt; use the audit view to find deleted rows.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['note', 'fact', 'chunk'], description: 'Which layer the row belongs to.' },
        id: { type: 'number', description: 'Row id from the audit view.' },
      },
      required: ['kind', 'id'],
    },
    output: {
      schema: { type: 'object', properties: { restored: { type: 'boolean' }, reason: { type: 'string' }, activeId: { type: 'number' } } },
      render: (_args, value) => textBlock(value.restored ? 'restored' : `nothing to restore${value.reason ? `: ${value.reason}` : ''}`),
    },
    async execute(args = {}, toolContext = {}) {
      const s = openStore();
      return restoreMemory(s, String(args.kind), Number(args.id), writeScopeForTool(toolContext, args.scope));
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_forget',
    description: 'Tombstone one memory by kind and id. The row stays auditable; it stops appearing in recall and the profile.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['note', 'fact', 'chunk'] },
        id: { type: 'number' },
        scope: { type: 'string', description: 'Optional layer; omit to use the current project. Use the row scope when forgetting a cross-project record.' },
      },
      required: ['kind', 'id'],
    },
    output: {
      schema: { type: 'object', properties: { forgotten: { type: 'boolean' }, reason: { type: 'string' } } },
      render: (_args, value) => textBlock(value.forgotten ? 'tombstoned' : `nothing to forget${value.reason ? `: ${value.reason}` : ''}`),
    },
    async execute(args = {}, toolContext = {}) {
      const s = openStore();
      const kind = String(args.kind);
      const id = Number(args.id);
      const forgotten = forgetMemory(s, kind, id, writeScopeForTool(toolContext, args.scope));
      invalidateProfile();
      return forgotten
        ? { forgotten: true }
        : { forgotten: false, reason: `no active ${kind} #${id}` };
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_compact',
    description: 'Bound transcript growth by tombstoning the oldest chunks beyond a keep limit. Rows stay auditable and recoverable; the raw record is never destroyed. Dry run by default. Requires the host to have captured a transcript stream; under a plain MCP host with no sessions this is a no-op that reports total 0.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        keepChunks: { type: 'number', description: 'How many newest chunks to keep. Default 5000, minimum 50.' },
        apply: { type: 'boolean', description: 'false (default) reports only; true tombstones the excess rows.' },
      },
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          total: { type: 'number' },
          excess: { type: 'number' },
          tombstoned: { type: 'number' },
          applied: { type: 'boolean' },
        },
      },
      render: (_args, value) => textBlock(
        `${value.applied ? 'applied' : 'dry-run'} · total ${value.total} · excess ${value.excess} · tombstoned ${value.tombstoned}`
      ),
    },
    async execute(args) {
      const s = openStore();
      const keep = Math.max(50, Number(args.keepChunks ?? 5000) || 5000);
      const apply = args.apply === true;
      const total = Number(prepareCached(s.db, 'SELECT COUNT(*) AS n FROM chunks WHERE deleted_at IS NULL').get().n);
      const excess = Math.max(0, total - keep);
      let tombstoned = 0;
      if (apply && excess > 0) {
        transaction(s.db, () => {
          const rows = prepareCached(s.db,
            'SELECT id FROM chunks WHERE deleted_at IS NULL ORDER BY ts ASC, id ASC LIMIT ?'
          ).all(excess);
          const stmt = prepareCached(s.db, 'UPDATE chunks SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL');
          for (const row of rows) {
            const changed = Number(stmt.run(now(), Number(row.id)).changes);
            tombstoned += changed;
            if (changed > 0) dropDerivedIndexes(s, 'chunk', row.id);
          }
        });
      }
      return { total, excess, tombstoned, applied: apply };
    },
  }));

  return disposers;
}

/** Graph/dream: proposals, replace/rollback, profile, timeline and dream. */
function defineGraphTools(ctx, registerLocalTool) {
  const disposers = [];

  disposers.push(registerLocalTool({
    name: 'memory_dream_proposals',
    description: 'List replacement candidates produced by dream: flagged notes plus the evidence text that would replace them. Read-only.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { limit: { type: 'number', description: 'Maximum proposals, default 50, max 200.' } },
    },
    output: {
      schema: { type: 'object', properties: { proposals: { type: 'array', items: { type: 'object' } } } },
      render: (_args, value) => {
        if (!value.proposals.length) return textBlock('no replacement proposals');
        const lines = value.proposals.map(item => `#${item.noteId} [${item.verdict}] <- ${item.evidence}: ${item.proposedText.slice(0, 120)}`);
        return textBlock(`${value.proposals.length} proposal(s)\n${lines.join('\n')}`);
      },
    },
    async execute(args = {}) {
      return { proposals: dreamProposals(openStore(), args.limit) };
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_dream_replace',
    description: 'Replace one flagged note with its evidence text. Requires confirm=true; the old note is superseded (kept for audit) and the replacement can be rolled back.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        noteId: { type: 'number', description: 'Note id from memory_dream_proposals.' },
        confirm: { type: 'boolean', description: 'Must be true; replacement is a semantic decision, not automatic.' },
      },
      required: ['noteId', 'confirm'],
    },
    output: {
      schema: { type: 'object', properties: { oldId: { type: 'number' }, replacementId: { type: 'number' } } },
      render: (_args, value) => textBlock(`replaced #${value.oldId} with #${value.replacementId} (rollback with memory_dream_rollback)`),
    },
    async execute(args = {}, toolContext = {}) {
      if (args.confirm !== true) throw new Error('confirm=true is required');
      return dreamReplace(openStore(), args.noteId, writeScopeForTool(toolContext, args.scope));
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_dream_rollback',
    description: 'Undo a dream replacement: revive the original note and tombstone the generated replacement. Only works on replacements created by memory_dream (source dream:<id>).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { noteId: { type: 'number', description: 'The original (superseded) note id.' } },
      required: ['noteId'],
    },
    output: {
      schema: { type: 'object', properties: { restored: { type: 'boolean' }, replacementId: { type: 'number' } } },
      render: (_args, value) => textBlock(value.restored ? `restored #${_args.noteId}` : `not rolled back: ${value.reason}`),
    },
    async execute(args = {}, toolContext = {}) {
      return dreamRollback(openStore(), args.noteId, writeScopeForTool(toolContext, args.scope));
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_profile',
    description: 'Read the hot memory profile: the highest-importance notes that fit the always-injected budget, plus store statistics. Scope defaults to the current project, or global when unknown.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scope: {
          type: 'string',
          description: "Optional layer filter: a project scope (returns that project plus global), 'global', or 'all'. Omit to use the current project when known.",
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          stats: { type: 'object' },
          picked: { type: 'number' },
          budget: { type: 'number' },
          budgetUsed: { type: 'number' },
          included: { type: 'array', items: { type: 'number' } },
          omitted: { type: 'array', items: { type: 'object' } },
        },
      },
      render: (_args, value) => textBlock(value.text || 'memory is empty'),
    },
    async execute(args = {}, toolContext = {}) {
      const s = openStore();
      const requested = normalizeScopeInput(args.scope);
      const includeAll = requested === 'all';
      const projectKey = requested === 'all' || requested === 'global'
        ? null
        : (requested === 'project' ? currentProject(toolContext) : (requested || currentProject(toolContext))) || null;
      const report = {};
      const text = buildProfileText(projectKey, { includeAll, report });
      const picked = text ? text.split('\n').filter(line => line.startsWith('- ')).length : 0;
      const count = table => Number(prepareCached(s.db, `SELECT COUNT(*) AS n FROM ${table} WHERE deleted_at IS NULL`).get().n);
      const stats = {
        notes: count('notes'),
        facts: Number(prepareCached(s.db, 'SELECT COUNT(*) AS n FROM facts WHERE deleted_at IS NULL AND valid_to IS NULL').get().n),
        chunks: count('chunks'),
        db: path.basename(DB_FILE),
        fts: s.ftsMode,
      };
      return {
        text, stats, picked, budget: PROFILE_BUDGET,
        budgetUsed: report.used ?? 0,
        included: report.included ?? [],
        omitted: report.omitted ?? [],
      };
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_timeline',
    description: 'Show how knowledge about one entity changed over time: facts with their validity spans, plus notes that mention the entity.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        entity: { type: 'string', description: 'Subject or object name.' },
        scope: {
          type: 'string',
          description: "Optional layer filter: a project scope (returns that project plus global), 'global', or 'all'. Omit to use the current project when known.",
        },
      },
      required: ['entity'],
    },
    output: {
      schema: { type: 'object', properties: { entries: { type: 'array', items: { type: 'object' } } } },
      render: (_args, value) => {
        if (!value.entries.length) return textBlock('no entries for this entity');
        return textBlock(value.entries.map(entry => {
          if (entry.kind === 'note') {
            const date = localDateKey(entry.ts);
            return `${date}  [note #${entry.id}] ${String(entry.text).replace(/\s+/g, ' ')}`;
          }
          const from = localDateKey(entry.validFrom);
          const span = entry.validTo
            ? `${from} → ${localDateKey(entry.validTo)}`
            : `${from} → now`;
          return `${span}  ${entry.subject} ${entry.relation} ${entry.object}`;
        }).join('\n'));
      },
    },
    async execute(args = {}, toolContext = {}) {
      const s = openStore();
      const rawName = String(args.entity ?? '').trim();
      if (!rawName) throw new Error('entity is required');
      // Facts are stored under their canonical subject; object values are not
      // canonicalised, so both spellings are matched.
      const name = canonicalEntity(s.db, rawName);
      const requested = normalizeScopeInput(args.scope);
      const scope = requested === 'all' ? null : (requested || currentProject(toolContext) || SCOPE_GLOBAL);
      const factFilter = scope ? scopeClause('scope', scope) : { sql: '', params: [] };
      const noteFilter = scope ? scopeClause('scope', scope, false) : { sql: '', params: [] };
      // Compare the visible prefix, not the raw bytes: a legacy subject/object
      // may carry a NUL suffix that beforeNul() hides on output.
      const visibleColumn = column => `(CASE WHEN instr(${column}, char(0)) > 0 THEN substr(${column}, 1, instr(${column}, char(0)) - 1) ELSE ${column} END)`;
      const facts = prepareCached(s.db, `
        SELECT * FROM facts
        WHERE (${visibleColumn('subject')} = ? OR ${visibleColumn('object')} LIKE ? OR ${visibleColumn('object')} LIKE ?)
          AND deleted_at IS NULL ${factFilter.sql}
        ORDER BY valid_from ASC LIMIT 50
      `).all(name, `%${rawName}%`, `%${name}%`, ...factFilter.params).map(row => ({
        kind: 'fact',
        subject: beforeNul(row.subject),
        relation: beforeNul(row.relation),
        object: beforeNul(row.object),
        source: beforeNul(row.source ?? ''),
        validFrom: Number(row.valid_from),
        validTo: row.valid_to === null ? null : Number(row.valid_to),
      }));
      const notes = prepareCached(s.db, `
        SELECT id, ts, text, scope FROM notes
        WHERE deleted_at IS NULL AND text LIKE ? ${noteFilter.sql}
        ORDER BY ts ASC LIMIT 30
      `).all(`%${name}%`, ...noteFilter.params).map(row => ({
        kind: 'note',
        id: Number(row.id),
        ts: Number(row.ts),
        scope: row.scope,
        text: beforeNul(row.text).slice(0, 200),
      }));
      const entries = [...facts, ...notes]
        .sort((a, b) => (a.validFrom ?? a.ts) - (b.validFrom ?? b.ts));
      return { entries };
    },
  }));

  disposers.push(registerLocalTool({
    name: 'memory_dream',
    description: 'Verify stored notes against the transcripts they came from. Dry run by default; apply=true records each verdict and flags unsupported notes as contested, but never replaces anything. commit=true (with apply) or memory_dream_replace performs a reversible replacement. Needs a captured session stream and an LLM; under a plain MCP host it reports no_source.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        apply: { type: 'boolean', description: 'false (default) reports only; true writes verdicts and flags contested notes. It never replaces anything.' },
        commit: { type: 'boolean', description: 'Only with apply: also replace flagged notes with their evidence text. Off by default; replacement is reversible with memory_dream_rollback.' },
      },
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          scanned: { type: 'number' },
          applied: { type: 'boolean' },
          actions: { type: 'array', items: { type: 'object' } },
        },
      },
      render: (_args, value) => {
        if (!value.scanned) return textBlock('no notes to verify');
        const counts = {};
        for (const action of value.actions) counts[action.verdict] = (counts[action.verdict] ?? 0) + 1;
        const summary = Object.entries(counts).map(([key, count]) => `${key}=${count}`).join(' ');
        const flagged = value.actions
          .filter(action => ['unsupported', 'weak', 'contradicted'].includes(action.verdict))
          .slice(0, 10);
        const lines = flagged.map(action =>
          `- note#${action.noteId} ${action.verdict} (coverage ${action.score})${action.replacementId ? ` -> note#${action.replacementId}` : ''}`
        );
        return textBlock(`${value.applied ? 'applied' : 'dry-run'} · scanned ${value.scanned} · ${summary}${lines.length ? '\n' + lines.join('\n') : ''}`);
      },
    },
    async execute(args) {
      const s = openStore();
      return dreamRun(s, args.apply === true, { commit: args.commit === true });
    },
  }));

  return disposers;
}

function projectScopeFor(args = {}, toolContext = {}) {
  const explicit = normalizeScopeInput(args.scope);
  const project = currentProject(toolContext);
  if (explicit && explicit !== 'all' && explicit !== 'project') return explicit;
  if (explicit === 'project') return project || SCOPE_GLOBAL;
  const cwd = String(args.root ?? args.cwd ?? toolContext.cwd ?? '').trim();
  if (cwd) {
    try { return resolveProjectKey(openStore().db, cwd); } catch { /* fall through */ }
  }
  return project || SCOPE_GLOBAL;
}

function projectRootFor(args = {}, toolContext = {}) {
  const explicit = String(args.root ?? args.cwd ?? '').trim();
  if (explicit) return explicit;
  // A caller that only names the scope (notably memory_context forwarding the
  // project it just resolved) must validate files against that scope's indexed
  // root, not against the process's startup checkout (review OM-15).
  const scope = projectScopeFor(args, toolContext);
  if (scope && scope !== 'all' && scope !== 'global' && scope !== 'project') {
    try {
      const indexed = indexedProjectRoot(openStore().db, scope);
      if (indexed) return indexed;
    } catch { /* fall through to the host context */ }
  }
  return String(toolContext.cwd ?? toolContext.session?.cwd ?? process.cwd()).trim();
}

function projectSearchText(value) {
  const lines = [];
  if (value.modules.length) {
    lines.push('## 模块');
    for (const row of value.modules) lines.push(`- \`${row.key}\` ${row.name} — ${row.description || '(no summary)'}`);
  }
  if (value.symbols.length) {
    lines.push('## 符号');
    for (const row of value.symbols) lines.push(`- \`${row.path}:${row.line}\` ${row.kind} \`${row.qualifiedName}\`${row.signature ? ` ${row.signature}` : ''}${row.stale ? ' · stale' : ''}`);
  }
  if (value.apis.length) {
    lines.push('## API');
    for (const row of value.apis) lines.push(`- ${row.method} \`${row.route}\`${row.summary ? ` — ${row.summary}` : ''}${row.stale ? ' · stale' : ''} · ${row.path}:${row.line}`);
  }
  if (value.files.length) {
    lines.push('## 文件');
    for (const row of value.files) lines.push(`- \`${row.path}\` ${row.lang} · ${row.loc} loc${row.stale ? ' · stale' : ''}`);
  }
  if (!lines.length) lines.push(`未命中：${value.query || '(empty)'}`);
  return lines.join('\n');
}

function defineProjectTools(ctx, registerLocalTool) {
  const disposers = [];

  disposers.push(registerLocalTool({
    name: 'project_sync',
    description: 'Build or incrementally rebuild the derived code index for one project checkout. Stores paths, line numbers, signatures and API contracts only; never source bodies. Run this once per project, then use project_search/project_context/project_impact.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        root: { type: 'string', description: 'Project directory. Defaults to the host working directory.' },
        cwd: { type: 'string', description: 'Alias for root, used to resolve the project layer.' },
        scope: { type: 'string', description: 'Project layer; defaults to the layer derived from root/cwd.' },
        full: { type: 'boolean', description: 'Drop the previous cache for this scope and rescan everything.' },
        ctags: { type: 'boolean', description: 'Set false to skip optional universal-ctags enrichment.' },
        gitCommit: { type: 'string', description: 'Optional commit sha to stamp on scanned files.' },
      },
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, error: { type: 'string' }, root: { type: 'string' }, scope: { type: 'string' }, files: { type: 'number' }, parsed: { type: 'number' }, unchanged: { type: 'number' }, touched: { type: 'number' }, reimported: { type: 'number' }, removed: { type: 'number' }, symbols: { type: 'number' }, apis: { type: 'number' }, modules: { type: 'number' }, edges: { type: 'number' }, scanComplete: { type: 'boolean' }, scanErrors: { type: 'array', items: {} }, durationMs: { type: 'number' } } },
      render: (_args, value) => textBlock(value.ok === false
        ? `index skipped: ${value.error || 'scan incomplete'}${value.scanErrors?.length ? ` · ${value.scanErrors.slice(0, 3).map(item => `${item.path} (${item.code})`).join(' · ')}` : ''}`
        : `indexed ${value.files} files (${value.parsed} parsed, ${value.unchanged} unchanged, ${value.removed} removed) · ${value.modules} modules · ${value.symbols} symbols · ${value.apis} APIs · ${value.edges} edges · ${value.durationMs}ms`),
    },
    async execute(args = {}, toolContext = {}) {
      const root = projectRootFor(args, toolContext);
      const scope = projectScopeFor(args, toolContext);
      const report = indexProject(openStore().db, root, {
        scope, full: args.full === true, ctags: args.ctags !== false, gitCommit: args.gitCommit,
      });
      return report;
    },
  }));

  disposers.push(registerLocalTool({
    name: 'project_search',
    description: 'Exact-first search over the derived project index: modules, files, symbols, signatures and API routes. Fall back to memory_search for why/history/pitfalls. Every row carries sourceRef, line, sha and stale so the source file remains authoritative.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'Symbol, module, path, route or API name.' },
        scope: { type: 'string', description: 'Project layer; defaults to the current/root project.' },
        root: { type: 'string', description: 'Project directory used to compute stale marks.' },
        kind: { type: 'string', description: 'all, symbol, api, module, file, or a symbol kind such as function/class.' },
        path: { type: 'string', description: 'Path substring filter.' },
        module: { type: 'string', description: 'Module key or name filter.' },
        method: { type: 'string', description: 'HTTP method filter for API results.' },
        limit: { type: 'number', description: 'Per-category result limit, max 80.' },
      },
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, query: { type: 'string' }, scope: { type: 'string' }, modules: { type: 'array', items: {} }, symbols: { type: 'array', items: {} }, apis: { type: 'array', items: {} }, files: { type: 'array', items: {} }, stale: { type: 'number' }, elapsedMs: { type: 'number' } } },
      render: (_args, value) => textBlock(projectSearchText(value)),
    },
    async execute(args = {}, toolContext = {}) {
      const scope = projectScopeFor(args, toolContext);
      return projectSearch(openStore().db, String(args.query ?? ''), {
        scope, root: projectRootFor(args, toolContext), kind: args.kind, path: args.path,
        module: args.module, method: args.method, limit: args.limit,
      });
    },
  }));

  disposers.push(registerLocalTool({
    name: 'project_context',
    description: 'Return a module memory card for one module/dir/symbol/file/route: identity, responsibility, public surface, code locations, relations, blast radius, history and how to change it. Set includeCode to read an authoritative line slice from disk; the index itself never stores source bodies.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'module:key, dir:path, code:path#Lx, spec:..., path, symbol name or HTTP route.' },
        scope: { type: 'string', description: 'Project layer.' },
        root: { type: 'string', description: 'Project directory used to compute stale marks and read code slices.' },
        budget: { type: 'number', description: 'Character budget, default 1800, max 8000.' },
        includeCode: { type: 'boolean', description: 'Read the authoritative source slice from disk. Default false.' },
        startLine: { type: 'number', description: 'First line for includeCode; defaults to the symbol line or 1.' },
        endLine: { type: 'number', description: 'Last line for includeCode; clamped by maxLines.' },
        maxLines: { type: 'number', description: 'Maximum code lines, default 120, max 400.' },
        maxBytes: { type: 'number', description: 'Maximum UTF-8 source bytes, default 32768, min 256, max 131072. Line prefixes are not counted.' },
      },
      required: ['ref'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, text: { type: 'string' }, refs: { type: 'array', items: {} }, stale: { type: 'number' }, chars: { type: 'number' }, root: { type: 'string' }, requestedRoot: { type: 'string' }, rootMismatch: { type: 'boolean' }, sync: { oneOf: [{ type: 'object', additionalProperties: true }, { type: 'null' }] }, syncError: { oneOf: [{ type: 'object', additionalProperties: true }, { type: 'null' }] } } },
      render: (_args, value) => textBlock(value.text),
    },
    async execute(args = {}, toolContext = {}) {
      const scope = projectScopeFor(args, toolContext);
      return projectContext(openStore().db, String(args.ref ?? ''), {
        scope, root: projectRootFor(args, toolContext), budget: args.budget,
        includeCode: args.includeCode === true, startLine: args.startLine, endLine: args.endLine,
        maxLines: args.maxLines, maxBytes: args.maxBytes,
      });
    },
  }));

  disposers.push(registerLocalTool({
    name: 'project_status',
    description: 'Show index coverage for one project: files, modules, symbols, APIs, edges, last index time and how many files drifted or disappeared since indexing.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scope: { type: 'string', description: 'Project layer.' },
        root: { type: 'string', description: 'Project directory; defaults to the root recorded at index time.' },
      },
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, scope: { type: 'string' }, root: { type: 'string' }, counts: { type: 'object' }, stale: { type: 'number' }, missing: { type: 'number' }, indexedAt: { oneOf: [{ type: 'number' }, { type: 'null' }] } } },
      render: (_args, value) => textBlock(`project ${value.scope} · ${value.counts.files} files · ${value.counts.modules} modules · ${value.counts.symbols} symbols · ${value.counts.apis} APIs · ${value.counts.edges} edges · stale ${value.stale} · missing ${value.missing}`),
    },
    async execute(args = {}, toolContext = {}) {
      return projectStatus(openStore().db, args.root ? projectRootFor(args, toolContext) : '', { scope: projectScopeFor(args, toolContext) });
    },
  }));

  disposers.push(registerLocalTool({
    name: 'project_impact',
    description: 'Blast-radius lookup for one module/file/symbol/route: reverse static imports, owning modules and related tests. The first version covers static import/test edges, not a runtime call graph.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ref: { type: 'string', description: 'module:key, path, symbol name or HTTP route.' },
        scope: { type: 'string', description: 'Project layer.' },
        root: { type: 'string', description: 'Project directory used to compute stale marks.' },
        depth: { type: 'number', description: 'Reverse import depth, default 4, max 8.' },
      },
      required: ['ref'],
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, targets: { type: 'array', items: {} }, files: { type: 'array', items: {} }, modules: { type: 'array', items: {} }, importers: { type: 'array', items: {} }, tests: { type: 'array', items: {} }, stale: { type: 'number' } } },
      render: (_args, value) => textBlock(`impact ${value.ok ? 'ok' : 'not found'} · ${value.importers?.length ?? 0} importer(s) · ${value.tests?.length ?? 0} test(s)${value.importers?.length ? '\n- ' + value.importers.slice(0, 12).join('\n- ') : ''}`),
    },
    async execute(args = {}, toolContext = {}) {
      const scope = projectScopeFor(args, toolContext);
      return projectImpact(openStore().db, String(args.ref ?? ''), {
        scope, root: projectRootFor(args, toolContext), depth: args.depth,
      });
    },
  }));

  return disposers;
}

const TOOL_META = {
  memory_ingest: { riskLevel: 'L2', destructive: false, idempotent: false },
  memory_candidate: { riskLevel: 'L2', destructive: false, idempotent: false },
  memory_consolidate: { riskLevel: 'L2', destructive: true, idempotent: false },
  memory_write: { riskLevel: 'L2', destructive: false, idempotent: false },
  memory_task: { riskLevel: 'L2', destructive: false, idempotent: false },
  memory_search: { riskLevel: 'L0', destructive: false, idempotent: true },
  memory_solution_report: { riskLevel: 'L2', destructive: false, idempotent: false },
  memory_feedback: { riskLevel: 'L2', destructive: false, idempotent: false },
  memory_get: { riskLevel: 'L0', destructive: false, idempotent: true },
  memory_amend: { riskLevel: 'L2', destructive: true, idempotent: false },
  memory_reindex: { riskLevel: 'L1', destructive: false, idempotent: true },
  memory_persona: { riskLevel: 'L2', destructive: false, idempotent: false },
  memory_link_entity: { riskLevel: 'L2', destructive: false, idempotent: false },
  memory_export: { riskLevel: 'L1', destructive: false, idempotent: false },
  memory_import: { riskLevel: 'L2', destructive: true, idempotent: false },
  memory_restore: { riskLevel: 'L2', destructive: true, idempotent: false },
  memory_forget: { riskLevel: 'L2', destructive: true, idempotent: false },
  memory_compact: { riskLevel: 'L2', destructive: true, idempotent: false },
  memory_dream_proposals: { riskLevel: 'L0', destructive: false, idempotent: true },
  memory_dream_replace: { riskLevel: 'L2', destructive: true, idempotent: false },
  memory_dream_rollback: { riskLevel: 'L2', destructive: true, idempotent: false },
  memory_profile: { riskLevel: 'L0', destructive: false, idempotent: true },
  memory_timeline: { riskLevel: 'L0', destructive: false, idempotent: true },
  memory_dream: { riskLevel: 'L2', destructive: false, idempotent: false },
  project_context: { riskLevel: 'L0', destructive: false, idempotent: true },
  project_impact: { riskLevel: 'L0', destructive: false, idempotent: true },
  project_search: { riskLevel: 'L0', destructive: false, idempotent: true },
  project_status: { riskLevel: 'L0', destructive: false, idempotent: true },
  project_sync: { riskLevel: 'L1', destructive: false, idempotent: true },
};

function metaForTool(meta) {
  const readOnly = meta.riskLevel === 'L0';
  return {
    annotations: {
      readOnlyHint: readOnly,
      destructiveHint: meta.destructive,
      idempotentHint: meta.idempotent,
      openWorldHint: false,
    },
    riskLevel: meta.riskLevel,
  };
}

export function defineTools(ctx) {
  const disposers = [];

  const registerLocalTool = definition => {
    const meta = TOOL_META[definition.name];
    if (meta) {
      const bundled = metaForTool(meta);
      if (!definition.annotations) definition.annotations = bundled.annotations;
      if (!definition.riskLevel) definition.riskLevel = bundled.riskLevel;
    }
    for (const problem of inspectToolDefinitions([definition])) {
      console.warn(`[omni-memory] ${problem}`);
    }
    localToolDefinitions.set(definition.name, definition);
    const dispose = ctx.tools.register(definition);
    return () => {
      if (localToolDefinitions.get(definition.name) === definition) localToolDefinitions.delete(definition.name);
      if (typeof dispose === 'function') dispose();
    };
  };

  for (const group of [defineCaptureTools, defineWriteReadTools, defineMaintenanceTools, defineGraphTools, defineProjectTools]) {
    disposers.push(...group(ctx, registerLocalTool));
  }

  return disposers;
}
