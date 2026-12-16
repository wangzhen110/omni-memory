// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * omni — the command line adapter.
 *
 * Three jobs, all of them about closing the gap MCP leaves open:
 *  - `rules`   writes the working rules into the client's own rule file, so the
 *              model reads them without anyone remembering to ask
 *  - `context` prints the profile + recalled memories as plain text, which is
 *              exactly what a SessionStart / UserPromptSubmit hook needs to splice
 *  - `serve`   starts the local panel and the HTTP MCP endpoint
 *
 * Runners like Claude Code hooks have no MCP session, so they need a CLI that
 * answers instantly and prints to stdout. That is this file.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasProjectIdentity, nearestProjectRoot } from './shared/project-root.mjs';

// Keep node:sqlite's ExperimentalWarning off stderr; hook runs read stderr as an error.
process.removeAllListeners('warning');
process.on('warning', warning => {
  if (warning && warning.name !== 'ExperimentalWarning') console.error(`[omni] ${warning.message ?? warning}`);
});

const USAGE = `全息记忆 · omni

用法:
  omni rules   [--file <路径>]... [--write] [--create]
               默认只预览；--write 落盘（区块幂等，可重复执行）
               不给 --file 时，自动查找 CLAUDE.md / AGENTS.md / .cursorrules
  omni context [--query <文本>] [--scope <层级>] [--limit <n>] [--semantic] [--dir <目录>]
               输出画像与相关记忆，适合给 hooks 拼接上下文；默认词法+哈希向量
  omni search  <关键词> [--scope <层级>] [--limit <n>] [--offset <n>] [--kind note|fact|chunk] [--subtype skill] [--mode ranked|enumerate|events|hybrid] [--participants a,b] [--event-types action,social] [--hydrate] [--json] [--rerank] [--semantic] [--dir <目录>]
               文本模式显示分数、命中理由与候选总数；--json 输出完整命中对象
               默认不加载 37.5MiB 语义模型；--semantic 或 OMNI_CLI_SEMANTIC=1 开启
  omni ingest  (--text <文本> | --stdin | --file <路径>) [--role user|assistant|system|tool]
               [--session <id>] [--source <来源>] [--cwd <目录>] [--dir <目录>] [--scope <层级>]
               [--no-extract]   把一轮对话写入转录层；默认生成待确认候选 note
  omni candidates [--status pending|accepted|rejected|all] [--scope <层级>] [--cwd <目录>] [--dir <目录>]
               查看候选 note 队列
  omni candidate --id <候选id> --action accept|reject [--reason <原因>] [--scope <层级>] [--dir <目录>]
               接受或拒绝一条候选 note
  omni consolidate --problem-key <指纹> [--scope <层级>] [--min-notes <n>] [--apply] [--dir <目录>]
               把同问题指纹的活跃笔记浓缩成来源链摘要；默认 dry-run
  omni write   --kind note|fact|episode (--text <文本> | --stdin | --file <路径>)
               [--scope <层级>] [--importance <0..1>] [--source <来源>]
               [--problem-key <指纹>] [--status verified|unverified|failed|expired]
               [--evidence <证据>] [--subject <实体> --relation <关系> --object <值>]
               [--cardinality single|multi] [--contradicts <id,id>]
               [--subtype skill --struct <JSON>]
  omni feedback --kind note|fact --id <id> --rating useful|misleading [--dir <目录>] [--scope <层级>]
               记录一次真实召回反馈；这是 quality 排序的闭环信号
  omni task    start|update|get [--task-id <id>] [--title <标题>] [--goal <目标>] [--next-action <下一步>]
               [--subtasks <JSON数组>] [--decisions <JSON数组|逗号分隔>] [--blockers <JSON数组|逗号分隔>]
               [--status active|paused|done|abandoned] [--scope <层级>] [--dir <目录>]
               跨会话任务连续性包；start 返回 taskId，update 增量合并，get 恢复全貌
  omni report  --id <笔记id> --outcome success|failed|expired [--evidence <证据>]
               记录方案的真实结果；success 标 verified，failed/expired 留死路
  omni forget  --kind note|fact|chunk --id <行id> [--scope <层级>]
  omni export  [--path <文件名.json>] [--active-only] [--json]
               把可移植备份写到 $OMNI_HOME/memory/backups；默认含墓碑，便于恢复
  omni import  --path <文件名.json> [--apply] [--json]
               从备份目录合并导入；默认预览，不写入；--apply 才落盘
  omni scope-alias --from <旧proj键> --to <新proj键> [--apply]
               旧项目键没有 project_path 证据时，显式合并 scope；默认只预览
  omni scope-alias --list
               列出已记录的旧键 → canonical 键映射
  omni project show [--dir <目录>]
               显示当前目录解析到的项目键、身份文件与路径回退键
  omni index   [--dir <目录>] [--scope <层级>] [--full] [--no-ctags] [--json]
               建立/增量重建项目代码索引；一条命令即可让当前项目可查询
  omni project status [--dir <目录>] [--root <目录>] [--scope <层级>] [--json]
               显示代码索引覆盖、stale/missing 与最近索引时间
  omni project search <关键词> [--dir <目录>] [--scope <层级>] [--kind <类型>] [--limit <n>] [--json]
  omni project context <模块|符号|路径|路由> [--dir <目录>] [--scope <层级>] [--budget <字符>] [--code] [--start <行>] [--end <行>] [--max-lines <n>] [--max-bytes <n>]
  omni project impact <模块|符号|路径|路由> [--dir <目录>] [--scope <层级>] [--depth <n>] [--json]
               精确代码事实；为什么/历史/坑仍用 memory_search
  omni project init [--dir <目录>] [--force]
               在当前目录写 .omni-project；已有文件默认不覆盖
  omni project link --from <旧proj键> --to <新proj键> [--apply]
               合并同一项目的两个历史键；默认只预览
  omni kb-migrate [--source-prefix 专业知识/] [--from global] [--to proj:专业知识#967a81] [--apply]
               把导入的领域知识从 global 移到独立项目层；默认 dry-run
  omni serve   [--port <端口>] [--bind <地址>]
  omni doctor  [--home <目录>] [--port <端口>] [--task <任务名>] [--json] [--strict]
               只读诊断：Node、数据目录、SQLite 完整性、语义资产、HTTP、计划任务
  omni mcp     以 stdio 方式启动 MCP 服务（等同 hosts/mcp/bin.mjs）

环境变量:
  OMNI_HOME         数据根目录，默认 $DSH_HOME 再退回 ~/.dsh
  OMNI_PROJECT_DIR  项目层绑定的目录；默认向上查找 .omni-project，再退回 CLI 所在仓库根
  OMNI_CLI_SEMANTIC 设为 1 时，context/search 默认加载语义模型；等价于逐次传 --semantic
  OMNI_HTTP_PORT    7788 服务端口，默认 7788

通用选项:
  --dir <目录>      把本次命令的项目层绑定到该目录；context/search/write/ingest 都适用
                    不传时自动使用最近的项目身份文件；写入时若未显式 --scope 则强制项目层
                    全局规则请显式 --scope global
  --scope global    显式写全局层；--scope project 表示当前项目；--scope all 只读
`;

const BOOLEAN_FLAGS = new Set([
  'active-only', 'apply', 'check', 'create', 'force', 'help', 'json', 'list', 'no-extract', 'no-ctags',
  'full', 'rerank', 'semantic', 'skip-http', 'skip-task', 'stdin', 'strict', 'write', 'code',
]);

function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token.startsWith('--')) {
      const [rawKey, inline] = token.slice(2).split('=');
      const key = rawKey.trim();
      if (inline !== undefined) {
        flags[key] = inline;
        continue;
      }
      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = true;
        continue;
      }
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        index += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(token);
    }
  }
  return { flags, positional };
}

function listFlag(flags, key) {
  const value = flags[key];
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

const { flags, positional } = parseArgs(process.argv.slice(2));
const command = (positional.shift() ?? 'help').toLowerCase();

// The CLI is often run from a chat/agent working directory that is not the
// project it belongs to. Prefer an explicit --dir, then OMNI_PROJECT_DIR,
// then the nearest .omni-project going upward, then the checkout that owns
// this CLI. Only fall back to the raw cwd when none of those identify a
// project, so `omni search` does not silently land in `proj:new-chat`.
const cliRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const explicitDir = flags.dir === undefined || flags.dir === true ? '' : String(flags.dir).trim();
const envProjectDir = String(process.env.OMNI_PROJECT_DIR ?? '').trim();
const workdir = path.resolve(
  explicitDir
  || envProjectDir
  || nearestProjectRoot(process.cwd())
  || (hasProjectIdentity(cliRoot) ? cliRoot : process.cwd()),
);

const log = message => console.error(`[omni] ${message}`);

function semanticRequested() {
  if (process.env.OMNI_CLI_SEMANTIC === '1') return true;
  const value = flags.semantic;
  if (value === undefined) return false;
  if (value === true) return true;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

if (flags.help === true || process.argv.includes('-h')) {
  process.stdout.write(USAGE);
  process.exit(0);
}

function readStdin() {
  return new Promise(resolve => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => { data += chunk; });
    process.stdin.on('end', () => resolve(data));
  });
}

async function boot() {
  const { bootHost } = await import('./shared/boot.mjs');
  return bootHost({ workdir, sessionId: process.env.OMNI_SESSION_ID });
}

async function callTool(booted, name, args) {
  const def = booted.host.tools.get(name);
  if (!def) throw new Error(`tool not found: ${name}`);
  return def.execute(args, booted.toolContext);
}

class CliUsageStop extends Error {}

async function callToolSafe(booted, name, args) {
  try {
    return await callTool(booted, name, args);
  } catch (error) {
    // Tool argument errors are user-facing. Command functions have try/finally,
    // so throwing this sentinel still disposes the host.
    log(String(error?.message ?? error));
    process.exitCode = 2;
    throw new CliUsageStop();
  }
}

async function commandRules() {
  const { RULES_TEXT, applyManagedBlock } = await import('./shared/rules.mjs');
  const write = flags.write === true;
  const create = flags.create === true;
  let targets = listFlag(flags, 'file').map(file => path.resolve(workdir, file));

  if (!targets.length) {
    const defaults = ['CLAUDE.md', 'AGENTS.md', '.cursorrules', '.clinerules'];
    targets = defaults.map(name => path.join(workdir, name)).filter(file => existsSync(file));
  }

  if (!targets.length && !create) {
    process.stdout.write(RULES_TEXT + '\n\n');
    log('没有找到规则文件。用 --file <路径> --create 生成一份，或直接复制上面的文本。');
    return;
  }

  if (!targets.length && create) targets = [path.join(workdir, 'AGENTS.md')];

  for (const target of targets) {
    const exists = existsSync(target);
    if (!exists && !create) {
      log(`跳过不存在的文件：${target}（加 --create 可创建）`);
      continue;
    }

    const current = exists ? readFileSync(target, 'utf8') : '';
    let applied;
    try {
      applied = applyManagedBlock(current);
    } catch (error) {
      // A malformed marker must never be auto-repaired by deleting prose.
      log(`跳过 ${target}：${error?.message ?? error}`);
      continue;
    }
    const { changed, text } = applied;

    if (!write) {
      process.stdout.write(`--- ${target} ${exists ? '' : '（将新建）'}\n`);
      process.stdout.write(text + '\n');
      continue;
    }

    if (!changed && exists) {
      log(`已是最新：${target}`);
      continue;
    }

    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text, 'utf8');
    log(`已写入：${target}`);
  }

  if (!write) log('预览结束。加 --write 落盘。');
}

async function commandContext() {
  const booted = await boot();
  try {
    let query = String(flags.query ?? '');
    if (flags.stdin === true && !query) {
      // Hook payloads (Claude Code UserPromptSubmit / SessionStart) arrive as JSON
      // on stdin. Only `prompt` is meaningful; everything else is metadata.
      const raw = await readStdin();
      try {
        const payload = JSON.parse(raw);
        query = String(payload?.prompt ?? payload?.user_prompt ?? payload?.text ?? '');
      } catch {
        query = raw.trim();
      }
    }
    const args = { query, limit: Number(flags.limit ?? 5) };
    if (flags.scope) args.scope = String(flags.scope);
    args.semantic = semanticRequested();
    const value = await callToolSafe(booted, 'memory_context', args);
    // `--json` used to be ignored here, so scripts got prose on the empty-store
    // path and could never parse the same command twice.
    process.stdout.write((flags.json === true ? JSON.stringify(value, null, 2) : value.text) + '\n');
  } finally {
    booted.host.dispose();
  }
}

function hookPayloadText(raw) {
  try {
    const payload = JSON.parse(raw);
    const candidates = [
      payload?.prompt,
      payload?.user_prompt,
      payload?.text,
      payload?.last_assistant_message,
      payload?.message?.content,
      payload?.message,
      payload?.content,
    ];
    for (const value of candidates) {
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (Array.isArray(value)) {
        const text = value
          .filter(block => block?.type === 'text' || typeof block === 'string')
          .map(block => typeof block === 'string' ? block : block.text ?? '')
          .join('\n').trim();
        if (text) return text;
      }
    }
  } catch { /* not JSON; treat as plain text */ }
  return String(raw ?? '').trim();
}

async function commandIngest() {
  let text = String(flags.text ?? '');
  if (!text && flags.stdin === true) text = hookPayloadText(await readStdin());
  if (!text && flags.file) text = readFileSync(path.resolve(workdir, String(flags.file)), 'utf8').trim();
  if (!text) {
    log('需要内容：--text、--stdin 或 --file');
    process.exitCode = 2;
    return;
  }
  const args = { text, cwd: String(flags.cwd ?? workdir) };
  if (flags.role) args.role = String(flags.role);
  if (flags.session) args.sessionId = String(flags.session);
  if (flags.source) args.source = String(flags.source);
  if (flags.scope) args.scope = String(flags.scope);
  else if (flags.dir) args.scope = 'project';
  if (flags['no-extract'] === true) args.extract = false;
  const booted = await boot();
  try {
    const value = await callToolSafe(booted, 'memory_ingest', args);
    process.stdout.write(JSON.stringify(value) + '\n');
  } finally {
    booted.host.dispose();
  }
}

async function commandCandidates() {
  const args = { action: 'list' };
  if (flags.status) args.status = String(flags.status);
  if (flags.scope) args.scope = String(flags.scope);
  if (flags.cwd) args.cwd = String(flags.cwd);
  else if (flags.dir) args.cwd = workdir;
  if (flags.limit) args.limit = Number(flags.limit);
  const booted = await boot();
  try {
    const value = await callToolSafe(booted, 'memory_candidate', args);
    process.stdout.write(JSON.stringify(value) + '\n');
  } finally {
    booted.host.dispose();
  }
}

async function commandCandidate() {
  const id = Number(flags.id);
  const action = String(flags.action ?? '').trim().toLowerCase();
  if (!Number.isFinite(id) || id <= 0 || !['accept', 'reject'].includes(action)) {
    log('需要 --id <正整数> 与 --action accept|reject');
    process.exitCode = 2;
    return;
  }
  const args = { action, id };
  if (flags.scope) args.scope = String(flags.scope);
  if (flags.cwd) args.cwd = String(flags.cwd);
  else if (flags.dir) args.cwd = workdir;
  if (flags.reason) args.reason = String(flags.reason);
  const booted = await boot();
  try {
    const value = await callToolSafe(booted, 'memory_candidate', args);
    process.stdout.write(JSON.stringify(value) + '\n');
  } finally {
    booted.host.dispose();
  }
}

async function commandConsolidate() {
  const problemKey = String(flags['problem-key'] ?? '').trim();
  if (!problemKey) {
    log('需要 --problem-key <指纹>');
    process.exitCode = 2;
    return;
  }
  const args = { problemKey };
  if (flags.scope) args.scope = String(flags.scope);
  else if (flags.dir) args.scope = 'project';
  if (flags['min-notes']) args.minNotes = Number(flags['min-notes']);
  if (flags.apply === true) args.apply = true;
  const booted = await boot();
  try {
    const value = await callToolSafe(booted, 'memory_consolidate', args);
    process.stdout.write(JSON.stringify(value) + '\n');
  } finally {
    booted.host.dispose();
  }
}

async function commandWrite() {
  const kind = String(flags.kind ?? 'note');
  let text = String(flags.text ?? '');

  if (!text && flags.stdin === true) text = (await readStdin()).trim();
  if (!text && flags.file) text = readFileSync(path.resolve(workdir, String(flags.file)), 'utf8').trim();

  if (!text) {
    log('需要内容：--text、--stdin 或 --file');
    process.exitCode = 2;
    return;
  }

  const args = { kind, text };
  if (flags.scope) args.scope = String(flags.scope);
  else if (flags.dir) args.scope = 'project';
  if (flags.importance) args.importance = Number(flags.importance);
  if (flags.source) args.source = String(flags.source);
  if (flags['problem-key']) args.problemKey = String(flags['problem-key']);
  if (flags.status) args.solutionStatus = String(flags.status);
  if (flags.evidence) args.evidence = String(flags.evidence);
  if (flags.subject) args.subject = String(flags.subject);
  if (flags.relation) args.relation = String(flags.relation);
  if (flags.object) args.object = String(flags.object);
  if (flags.cardinality) args.cardinality = String(flags.cardinality);
  if (flags.contradicts) args.contradicts = String(flags.contradicts).split(',').map(Number).filter(Boolean);
  if (flags.subtype) args.subtype = String(flags.subtype);
  if (flags.struct) {
    try {
      args.struct = JSON.parse(String(flags.struct));
    } catch {
      log('--struct 需要合法 JSON 对象');
      process.exitCode = 2;
      return;
    }
  }

  const booted = await boot();
  try {
    const value = await callToolSafe(booted, 'memory_write', args);
    process.stdout.write(JSON.stringify(value) + '\n');
  } finally {
    booted.host.dispose();
  }
}

async function commandReport() {
  const id = Number(flags.id);
  const outcome = String(flags.outcome ?? '');
  if (!id || !outcome) {
    log('需要 --id 与 --outcome');
    process.exitCode = 2;
    return;
  }
  const booted = await boot();
  try {
    const args = { id, outcome };
    if (flags.evidence) args.evidence = String(flags.evidence);
    const value = await callToolSafe(booted, 'memory_solution_report', args);
    process.stdout.write(JSON.stringify(value) + '\n');
  } finally {
    booted.host.dispose();
  }
}

async function commandFeedback() {
  const kind = String(flags.kind ?? '');
  const id = Number(flags.id);
  const rating = String(flags.rating ?? '');
  if (!id || !kind || !rating) {
    log('需要 --kind note|fact、--id 与 --rating useful|misleading');
    process.exitCode = 2;
    return;
  }
  const booted = await boot();
  try {
    const args = { kind, id, rating };
    if (flags.scope) args.scope = String(flags.scope);
    const value = await callToolSafe(booted, 'memory_feedback', args);
    process.stdout.write(JSON.stringify(value) + '\n');
  } finally {
    booted.host.dispose();
  }
}

async function commandForget() {
  const id = Number(flags.id);
  const kind = String(flags.kind ?? '');
  if (!id || !kind) {
    log('需要 --kind 与 --id');
    process.exitCode = 2;
    return;
  }
  const booted = await boot();
  try {
    const args = { kind, id };
    if (flags.scope) args.scope = String(flags.scope);
    const value = await callToolSafe(booted, 'memory_forget', args);
    process.stdout.write(JSON.stringify(value) + '\n');
  } finally {
    booted.host.dispose();
  }
}

async function commandExport() {
  const booted = await boot();
  try {
    const args = {};
    if (flags.path && flags.path !== true) args.path = String(flags.path);
    if (flags['active-only'] === true) args.activeOnly = true;
    const value = await callToolSafe(booted, 'memory_export', args);
    if (flags.json === true) {
      process.stdout.write(JSON.stringify(value, null, 2) + '\n');
      return;
    }
    process.stdout.write(`备份已写入 ${value.path}\n`);
    process.stdout.write(`notes ${value.counts.notes} · facts ${value.counts.facts} · transcripts ${value.counts.chunks} · audit ${value.audit ? '含墓碑' : '仅活跃行'}\n`);
  } finally {
    booted.host.dispose();
  }
}

async function commandImport() {
  const file = String(flags.path ?? '').trim();
  if (!file || file === 'true') {
    log('需要 --path <备份文件名.json>；文件必须位于当前 OMNI_HOME 的 memory/backups 目录');
    process.exitCode = 2;
    return;
  }
  const apply = flags.apply === true;
  const booted = await boot();
  try {
    const args = { path: file, dryRun: !apply };
    const value = await callToolSafe(booted, 'memory_import', args);
    if (flags.json === true) {
      process.stdout.write(JSON.stringify(value, null, 2) + '\n');
    } else {
      const def = booted.host.tools.get('memory_import');
      process.stdout.write(def.output.render(args, value).map(block => block.text).join('\n') + '\n');
      if (!apply) process.stdout.write('预览未写入；确认后加 --apply。\n');
    }
  } finally {
    booted.host.dispose();
  }
}

async function commandTask() {
  const action = String(positional[0] ?? flags.action ?? '').trim().toLowerCase();
  if (!['start', 'update', 'get'].includes(action)) {
    log('需要动作：start|update|get');
    process.exitCode = 2;
    return;
  }
  const args = { action };
  const taskId = flags['task-id'] ?? flags.taskId;
  if (taskId !== undefined && taskId !== true) args.taskId = String(taskId);
  if (flags.title !== undefined && flags.title !== true) args.title = String(flags.title);
  if (flags.goal !== undefined && flags.goal !== true) args.goal = String(flags.goal);
  if (flags['baseline-commit'] !== undefined && flags['baseline-commit'] !== true) args.baselineCommit = String(flags['baseline-commit']);
  if (flags['next-action'] !== undefined && flags['next-action'] !== true) args.nextAction = String(flags['next-action']);
  if (flags.status !== undefined && flags.status !== true) args.status = String(flags.status);
  if (flags.scope !== undefined && flags.scope !== true) args.scope = String(flags.scope);
  const parseList = (raw, label) => {
    if (raw === undefined || raw === true) return undefined;
    const text = String(raw).trim();
    if (text.startsWith('[')) return JSON.parse(text);
    return text.split(',').map(item => item.trim()).filter(Boolean);
  };
  try {
    if (flags.subtasks !== undefined) {
      if (flags.subtasks === true) throw new Error('--subtasks requires a JSON array');
      args.subtasks = JSON.parse(String(flags.subtasks));
    }
    const decisions = parseList(flags.decisions, 'decisions');
    if (decisions !== undefined) args.decisions = decisions;
    const blockers = parseList(flags.blockers, 'blockers');
    if (blockers !== undefined) args.blockers = blockers;
  } catch (error) {
    log(`参数解析失败：${error?.message ?? error}`);
    process.exitCode = 2;
    return;
  }
  const booted = await boot();
  try {
    const value = await callToolSafe(booted, 'memory_task', args);
    process.stdout.write(JSON.stringify(value, null, 2) + '\n');
  } finally {
    booted.host.dispose();
  }
}

async function commandSearch() {
  const query = String(flags.query ?? positional.join(' ')).trim();
  const problemKey = String(flags['problem-key'] ?? '').trim();
  if (!query && !problemKey) {
    log('需要关键词，或用 --problem-key 精确查；例如 omni search "端口占用"');
    process.exitCode = 2;
    return;
  }
  const booted = await boot();
  try {
    const args = { query, limit: Number(flags.limit ?? 8) };
    if (flags.offset) args.offset = Number(flags.offset);
    if (flags.scope) args.scope = String(flags.scope);
    if (flags.dir) args.cwd = workdir;
    if (problemKey) args.problemKey = problemKey;
    if (flags.status) args.status = String(flags.status);
    if (flags.kind) args.kind = String(flags.kind);
    if (flags.subtype) args.subtype = String(flags.subtype);
    if (flags.mode) args.mode = String(flags.mode);
    if (flags.participants) {
      args.participants = String(flags.participants).split(',').map(name => name.trim()).filter(Boolean);
    }
    if (flags['event-types']) {
      args.eventTypes = String(flags['event-types']).split(',').map(type => type.trim()).filter(Boolean);
    }
    if (flags.hydrate === true) args.hydrate = true;
    if (flags.rerank) args.rerank = true;
    args.semantic = semanticRequested();
    const value = await callToolSafe(booted, 'memory_search', args);
    if (flags.json === true) {
      process.stdout.write(JSON.stringify(value, null, 2) + '\n');
      return;
    }
    const def = booted.host.tools.get('memory_search');
    const blocks = def.output.render(args, value);
    process.stdout.write(blocks.map(block => block.text).join('\n') + '\n');
  } finally {
    booted.host.dispose();
  }
}

async function commandScopeAlias() {
  const booted = await boot();
  try {
    const { openStore, migrateScopeAlias, scopeHasRows } = await import('../index.js');
    const store = openStore();
    if (flags.list === true) {
      const rows = store.db.prepare('SELECT alias, canonical, created_at FROM scope_aliases ORDER BY created_at').all();
      process.stdout.write(JSON.stringify({ aliases: rows }) + '\n');
      return;
    }
    const from = String(flags.from ?? '').trim();
    const to = String(flags.to ?? '').trim();
    if (!from.startsWith('proj:') || !to.startsWith('proj:')) {
      log('--from 与 --to 必须是 proj:<名称>#<哈希> 形式；不允许合并 global');
      process.exitCode = 2;
      return;
    }
    if (from === to) {
      log('--from 与 --to 相同，无需迁移');
      return;
    }
    const preview = {
      from,
      to,
      fromHasRows: scopeHasRows(store.db, from),
      toHasRows: scopeHasRows(store.db, to),
      applied: flags.apply === true,
    };
    if (flags.apply !== true) {
      process.stdout.write(JSON.stringify({ ...preview, hint: '加 --apply 执行合并；默认只预览' }) + '\n');
      return;
    }
    const result = migrateScopeAlias(store.db, from, to, { literal: true });
    process.stdout.write(JSON.stringify({ ...preview, ...result }) + '\n');
  } finally {
    booted.host.dispose();
  }
}

async function commandIndex() {
  const { openStore, projectKeyFromCwd } = await import('../index.js');
  const { indexProject } = await import('../lib/project-index.mjs');
  const root = path.resolve(String(flags.root ?? flags.dir ?? workdir));
  if (!existsSync(root)) {
    log(`目录不存在：${root}`);
    process.exitCode = 2;
    return;
  }
  const explicit = String(flags.scope ?? '').trim();
  const scope = explicit && explicit !== 'project'
    ? explicit
    : projectKeyFromCwd(root);
  const report = indexProject(openStore().db, root, {
    scope,
    full: flags.full === true,
    ctags: flags['no-ctags'] !== true,
  });
  if (flags.json === true) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.ok) {
    if (flags.json !== true) {
      const details = (report.scanErrors ?? []).slice(0, 5).map(item => `${item.path} (${item.code})`).join(' · ');
      process.stderr.write(`index skipped: ${report.error || 'scan incomplete'}${details ? ` · ${details}` : ''}\n`);
    }
    process.exitCode = 1;
    return;
  }
  if (flags.json === true) return;
  process.stdout.write(`indexed ${report.files} files (${report.parsed} parsed, ${report.unchanged} unchanged, ${report.removed} removed) · ${report.modules} modules · ${report.symbols} symbols · ${report.apis} APIs · ${report.edges} edges · ${report.durationMs}ms\n`);
  process.stdout.write(`scope ${report.scope} · root ${report.root}\n`);
}

function printProjectSearch(value) {
  const out = [];
  for (const row of value.modules ?? []) out.push(`[module] ${row.key} ${row.name} — ${row.description || ''}`);
  for (const row of value.symbols ?? []) out.push(`[${row.kind}] ${row.path}:${row.line} ${row.qualifiedName}${row.signature ? ` ${row.signature}` : ''}${row.stale ? ' (stale)' : ''}`);
  for (const row of value.apis ?? []) out.push(`[api] ${row.method} ${row.route}${row.summary ? ` — ${row.summary}` : ''} ${row.path}:${row.line}${row.stale ? ' (stale)' : ''}`);
  for (const row of value.files ?? []) out.push(`[file] ${row.path} ${row.lang} ${row.loc} loc${row.stale ? ' (stale)' : ''}`);
  process.stdout.write((out.length ? out.join('\n') : `未命中：${value.query || ''}`) + '\n');
}

async function commandProject() {
  const action = String(positional[0] ?? 'show').trim().toLowerCase();
  const { projectIdentityFromCwd, projectKeyFromCwd, legacyProjectKeyFromCwd, openStore, migrateScopeAlias, scopeHasRows } = await import('../index.js');
  if (action === 'show' || action === 'status') {
    if (action === 'status') {
      const { projectStatus } = await import('../lib/project-index.mjs');
      const root = path.resolve(String(flags.root ?? flags.dir ?? workdir));
      const explicit = String(flags.scope ?? '').trim();
      const scope = explicit && explicit !== 'project' ? explicit : projectKeyFromCwd(root);
      const value = projectStatus(openStore().db, root, { scope });
      if (flags.json === true) process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
      else process.stdout.write(`project ${scope} · ${value.counts.files} files · ${value.counts.modules} modules · ${value.counts.symbols} symbols · ${value.counts.apis} APIs · ${value.counts.edges} edges · stale ${value.stale} · missing ${value.missing}\n`);
      return;
    }
    const identity = projectIdentityFromCwd(workdir);
    const key = projectKeyFromCwd(workdir);
    const legacy = legacyProjectKeyFromCwd(workdir);
    process.stdout.write(JSON.stringify({
      dir: workdir,
      key,
      pathFallback: legacy,
      identity: identity ? { source: identity.source, file: identity.file, root: identity.root, name: identity.name } : null,
    }, null, 2) + '\n');
    return;
  }
  if (action === 'search' || action === 'context' || action === 'impact') {
    const { projectContext, projectImpact, projectSearch } = await import('../lib/project-index.mjs');
    const root = path.resolve(String(flags.root ?? flags.dir ?? workdir));
    const explicit = String(flags.scope ?? '').trim();
    const scope = explicit && explicit !== 'project' ? explicit : projectKeyFromCwd(root);
    const db = openStore().db;
    if (action === 'search') {
      const query = String(positional[1] ?? '').trim();
      const value = projectSearch(db, query, {
        scope, root,
        kind: flags.kind ?? 'all',
        path: flags.path,
        module: flags.module,
        method: flags.method,
        limit: Number(flags.limit ?? 20),
      });
      if (flags.json === true) process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
      else printProjectSearch(value);
      return;
    }
    const ref = String(positional[1] ?? '').trim();
    if (!ref) {
      log(`缺少引用；用法：omni project ${action} <模块|符号|路径|路由>`);
      process.exitCode = 2;
      return;
    }
    if (action === 'context') {
      const value = projectContext(db, ref, {
        scope, root, budget: Number(flags.budget ?? 1800),
        includeCode: flags.code === true || flags.code === 'true',
        startLine: flags.start, endLine: flags.end,
        maxLines: flags['max-lines'], maxBytes: flags['max-bytes'],
      });
      process.stdout.write(value.text + '\n');
      return;
    }
    const value = projectImpact(db, ref, { scope, root, depth: Number(flags.depth ?? 4) });
    if (flags.json === true) process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
    else {
      process.stdout.write(`impact ${value.ok ? 'ok' : 'not found'} · ${value.importers.length} importer(s) · ${value.tests.length} test(s)\n`);
      if (value.importers.length) process.stdout.write(value.importers.map(item => `- ${item}`).join('\n') + '\n');
    }
    return;
  }
  if (action === 'sync') {
    await commandIndex();
    return;
  }
  if (action === 'init') {
    const file = path.join(workdir, '.omni-project');
    if (existsSync(file) && flags.force !== true) {
      log(`已存在：${file}（加 --force 覆盖）`);
      process.stdout.write(JSON.stringify({ dir: workdir, file, key: projectKeyFromCwd(workdir), created: false }) + '\n');
      return;
    }
    const key = projectKeyFromCwd(workdir);
    if (!/^proj:[^#\s]+#[a-z0-9]{6,}$/i.test(key)) {
      log(`无法从 ${workdir} 解析项目键；请在项目目录内执行`);
      process.exitCode = 2;
      return;
    }
    const name = path.basename(workdir) || 'project';
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({ key, name }, null, 2) + '\n', 'utf8');
    } catch (error) {
      // A read-only target (for example the drive root) used to crash with a raw
      // stack trace; report it as a usage error instead.
      log(`无法写入 ${file}：${error?.message ?? error}`);
      process.exitCode = 2;
      return;
    }
    process.stdout.write(JSON.stringify({ dir: workdir, file, key, name, created: true }) + '\n');
    return;
  }
  if (action === 'link') {
    const from = String(flags.from ?? '').trim();
    const to = String(flags.to ?? '').trim();
    if (!from.startsWith('proj:') || !to.startsWith('proj:')) {
      log('--from 与 --to 必须是 proj:<名称>#<哈希> 形式；不允许合并 global');
      process.exitCode = 2;
      return;
    }
    if (from === to) {
      log('--from 与 --to 相同，无需迁移');
      return;
    }
    const booted = await boot();
    try {
      const store = openStore();
      const db = store.db;
      const preview = {
        from, to,
        fromHasRows: scopeHasRows(db, from),
        toHasRows: scopeHasRows(db, to),
        applied: flags.apply === true,
      };
      if (flags.apply !== true) {
        process.stdout.write(JSON.stringify({ ...preview, hint: '加 --apply 执行合并；默认只预览' }) + '\n');
        return;
      }
      process.stdout.write(JSON.stringify({ ...preview, ...migrateScopeAlias(db, from, to, { literal: true }) }) + '\n');
    } finally {
      booted.host.dispose();
    }
    return;
  }
  log(`未知 project 动作：${action}；可用 show / init / link`);
  process.exitCode = 2;
}

async function commandKbMigrate() {
  const { openStore, migrateKnowledgeNotes } = await import('../index.js');
  const store = openStore();
  const result = migrateKnowledgeNotes(store.db, {
    fromScope: String(flags.from ?? 'global'),
    target: String(flags.to ?? 'proj:专业知识#967a81'),
    sourcePrefix: String(flags['source-prefix'] ?? '专业知识/'),
    apply: flags.apply === true,
  });
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

async function commandServe() {
  const { startHttpServer } = await import('./http/server.mjs');
  const { readFileSync } = await import('node:fs');
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const server = await startHttpServer({
    workdir,
    port: Number(flags.port ?? process.env.OMNI_HTTP_PORT ?? 7788),
    bind: String(flags.bind ?? process.env.OMNI_HTTP_BIND ?? '127.0.0.1'),
    version: pkg.version,
    log,
  });
  process.stdout.write(`${server.url}\n`);

  const stop = async () => { await server.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

async function commandMcp() {
  // Same process contract as the dedicated entry point; kept here so a client
  // can use one binary for everything.
  await import('./mcp/bin.mjs');
}

async function commandDoctor() {
  const { runDoctor, formatDoctor } = await import('./shared/doctor.mjs');
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const port = flags['skip-http'] === true ? false : Number(flags.port ?? process.env.OMNI_HTTP_PORT ?? 7788);
  const task = flags['skip-task'] === true ? false : String(flags.task ?? process.env.OMNI_SERVICE_TASK ?? 'OmniMemory7788');
  const result = await runDoctor({
    repo,
    home: flags.home,
    port,
    task,
    strict: flags.strict === true,
  });
  if (flags.json === true) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  else process.stdout.write(`${formatDoctor(result)}\n`);
  if (!result.ok) process.exitCode = 1;
}

try {
  switch (command) {
  case 'rules':
    await commandRules();
    break;
  case 'context':
    await commandContext();
    break;
  case 'search':
    await commandSearch();
    break;
  case 'ingest':
    await commandIngest();
    break;
  case 'candidates':
    await commandCandidates();
    break;
  case 'candidate':
    await commandCandidate();
    break;
  case 'consolidate':
    await commandConsolidate();
    break;
  case 'write':
    await commandWrite();
    break;
  case 'report':
    await commandReport();
    break;
  case 'task':
    await commandTask();
    break;
  case 'feedback':
    await commandFeedback();
    break;
  case 'forget':
    await commandForget();
    break;
  case 'export':
    await commandExport();
    break;
  case 'import':
    await commandImport();
    break;
  case 'scope-alias':
    await commandScopeAlias();
    break;
  case 'project':
    await commandProject();
    break;
  case 'index':
    await commandIndex();
    break;
  case 'kb-migrate':
    await commandKbMigrate();
    break;
  case 'serve':
    await commandServe();
    break;
  case 'doctor':
    await commandDoctor();
    break;
  case 'mcp':
    await commandMcp();
    break;
  case 'help':
  case '--help':
  case '-h':
    process.stdout.write(USAGE);
    break;
  default:
    process.stdout.write(USAGE);
    process.exitCode = 2;
  }
} catch (error) {
  if (!(error instanceof CliUsageStop)) {
    log(String(error?.stack ?? error));
    process.exitCode = 1;
  }
}
