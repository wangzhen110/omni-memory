#!/usr/bin/env node
/**
 * Documentation consistency gate.
 *
 * Every review that found drift found it the same way: the docs claimed a
 * version / test count / route count that the code no longer had. This script
 * fails `npm run check` when the two disagree, so drift cannot ship silently.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { designTestHookMatches } from '../lib/design-contract.mjs';
import { durationNoteMatchesShardCount, parseShardLedger, shardLedgerMatchesEvidence } from '../lib/evidence-contract.mjs';
import { GIT } from '../lib/git-bin.mjs';

const root = path.resolve(import.meta.dirname, '..');
const SOURCE_PATHS = [
  'package.json', 'package-lock.json', 'index.js', 'client.js', 'lib', 'test', 'scripts',
  'hosts', 'models', 'locale', 'cordis.patch.yml', 'icon.svg', 'Dockerfile', '.github', '.omni-project',
];
const releaseGate = process.argv.includes('--release') || process.env.OMNI_RELEASE_GATE === '1';
const tapArg = process.argv.indexOf('--tap');
const tapArgValue = tapArg >= 0 ? process.argv[tapArg + 1] : undefined;
if (tapArg >= 0 && !tapArgValue) {
  console.error('--tap requires a path');
  process.exit(1);
}
const tapFile = tapArg >= 0
  ? path.resolve(process.cwd(), tapArgValue)
  : path.join(root, '.test-results.tap');
if (tapArg >= 0 && !existsSync(tapFile)) {
  console.error(`TAP file missing: ${tapFile}`);
  process.exit(1);
}
const read = file => {
  const full = path.join(root, file);
  if (!existsSync(full)) {
    console.error(`missing required doc: ${file}`);
    process.exit(1);
  }
  return readFileSync(full, 'utf8');
};

const pkg = JSON.parse(read('package.json'));
const index = read('index.js');
const toolSource = index + read('lib/tool-definitions.mjs');
const routeSource = index + read('lib/read-routes.mjs');
const readme = read('README.md');
const design = read('docs/DESIGN.md');
const changelog = read('docs/CHANGELOG.md');
const mcpReadme = read('hosts/mcp/README.md');
const hostAdapters = read('docs/HOST-ADAPTERS.md');
const reference = read('docs/REFERENCE.md');
const profileSource = read('lib/profile.mjs');
const adapterSource = read('hosts/shared/context-tool.mjs') + read('hosts/shared/rules.mjs');

const tools = [...new Set([...toolSource.matchAll(/name:\s*'((?:memory|project)_[a-z_]+)'/g)].map(match => match[1]))].sort();
const adapterTools = [...new Set([...adapterSource.matchAll(/name:\s*'(memory_[a-z_]+)'/g)].map(match => match[1]))]
  .filter(tool => !tools.includes(tool))
  .sort();
const mcpTools = tools.length + adapterTools.length;
const routes = [...new Set([...routeSource.matchAll(/path:\s*'\/omni-memory\/([a-z/.]+)'/g)].map(match => match[1]))].sort();
const adrCount = readdirSync(path.join(root, 'docs', 'ADR')).filter(file => file.endsWith('.md')).length;

// OpenAPI is a separate surface from the 26 REST routes: only a documented
// subset is published to C-class hosts. Count the actual `paths` block so the
// three docs cannot drift back to stale path counts.
const openapiStart = profileSource.indexOf('const HOST_OPENAPI');
const openapiEnd = profileSource.indexOf('export {', openapiStart);
const openapiSource = openapiStart >= 0 && openapiEnd > openapiStart
  ? profileSource.slice(openapiStart, openapiEnd)
  : '';
const openapiPaths = [...new Set(
  [...openapiSource.matchAll(/'\/omni-memory\/([a-z./]+)':\s*\{/g)].map(match => match[1]),
)].sort();

// `npm test` emits TAP; when present it is the truth. A standalone
// `npm run check` falls back to counting declarations, but never claims the
// declarations actually ran.
function readTapSummary() {
  let tap;
  try {
    tap = readFileSync(tapFile, 'utf8');
  } catch {
    return null;
  }
  const value = label => {
    const match = new RegExp(`^# ${label} (\\d+)$`, 'm').exec(tap);
    return match ? Number(match[1]) : null;
  };
  const summary = {
    tests: value('tests'),
    pass: value('pass'),
    fail: value('fail'),
    cancelled: value('cancelled'),
    skipped: value('skipped') ?? 0,
  };
  // An existing but truncated TAP must not silently fall back to the
  // declaration count: that is exactly the "test file never ran" blind spot
  // this gate exists to catch.
  return summary.tests === null ? { invalid: true } : summary;
}

let declaredTests = 0;
for (const file of readdirSync(path.join(root, 'test')).filter(name => name.endsWith('.test.mjs'))) {
  declaredTests += (readFileSync(path.join(root, 'test', file), 'utf8').match(/^test\(/gm) ?? []).length;
}
const documentedTests = (() => {
  const match = /\*\*(\d+) \/ \1 通过\*\*/.exec(readme);
  return match ? Number(match[1]) : null;
})();
const tap = readTapSummary();
// A clean checkout without a TAP has only 714 top-level declarations while the
// README reports 718 (four subtests). Treating 714 as the count made a plain
// `npm run check` fail before any test ran. Without TAP, use the documented
// count and say it is unverified; the declaration count stays a lower bound
// only when TAP is present.
const tests = tap && !tap.invalid ? tap.tests : (documentedTests ?? declaredTests);
const countsVerified = Boolean(tap && !tap.invalid);
if (!countsVerified) {
  console.log(`warn test counts are unverified without a TAP file; using ${documentedTests ? 'README' : 'declared'} count ${tests}`);
}

const failures = [];
const check = (label, ok, detail) => {
  if (ok) {
    console.log(`ok   ${label}`);
    return;
  }
  failures.push(`${label}: ${detail}`);
  console.log(`FAIL ${label}: ${detail}`);
};

check('package version equals DESIGN', design.includes(`| 插件版本 | ${pkg.version} |`), `DESIGN does not claim ${pkg.version}`);
check('README badge test count', readme.includes(`tests-${tests}%2F${tests}`), `README badge is not ${tests}/${tests}`);
check('README test count line', readme.includes(`**${tests} / ${tests} 通过**`), `README does not say ${tests}/${tests} 通过`);
check('README npm test hint', readme.includes(`# ${tests} 个用例`), `README does not say ${tests} 个用例`);
check('DESIGN test reliability', design.includes(`${tests}/${tests}`), `DESIGN NFR does not say ${tests}/${tests}`);
check('README ADR count', readme.includes(`（${adrCount} 份）`), `README does not say ${adrCount} 份`);
check('DESIGN route list', routes.every(route => design.includes(route)) && design.includes(`${routes.length} 条 loopback HTTP`), `DESIGN routes do not match ${routes.join(',')}`);
check('README tool count', tools.every(tool => readme.includes(tool)), `README misses a tool (${tools.join(',')})`);
check('README MCP tool count', readme.includes(`${mcpTools} 个 MCP 工具`), `README does not say ${mcpTools} 个 MCP 工具`);
check('MCP README tool count', mcpReadme.includes(`${mcpTools} 个 MCP 工具`), `hosts/mcp/README.md does not say ${mcpTools} 个 MCP 工具`);
check('MCP README route count', mcpReadme.includes(`${routes.length} 条 REST 路由`), `hosts/mcp/README.md does not say ${routes.length} 条 REST 路由`);
check('DESIGN core tool count', design.includes(`${tools.length} 个插件工具`), `DESIGN does not say ${tools.length} 个插件工具`);
check('CHANGELOG has current version', new RegExp(`## \\[${pkg.version.replaceAll('.', '\\.')}\\]`).test(changelog), `CHANGELOG has no ${pkg.version} entry`);
check('TAP summary is complete', !tap?.invalid,
  'TAP file exists but has no # tests summary; refusing to fall back to declared test count');
if (!tap && documentedTests !== null) {
  check('README test count covers declared tests', documentedTests >= declaredTests,
    `README says ${documentedTests}, but ${declaredTests} top-level test declarations exist`);
}

// TAP is the truth for pass/fail, but a smaller TAP can also mean a whole test
// file failed to load and was never seen by the runner. Keep the declaration
// count as a lower bound so a silently smaller run cannot pass as green.
if (tap && !tap.invalid) {
  // `# tests` counts skipped tests, but some runners emit them only in the
  // skipped bucket. Count both explicitly collected and skipped/todo items so a
  // legitimate platform skip cannot look like a whole file that never loaded.
  const collected = tap.tests + (tap.skipped ?? 0) + (tap.todo ?? 0);
  check('TAP covers every declared test', collected >= declaredTests,
    `TAP ran ${tap.tests}, but ${declaredTests} test declarations exist (collected ${collected} including skipped/todo)`);
}

// The rules text used to exist in three long-lived copies plus a summary per
// host. Every doc must now say the same thing, or a future edit will silently
// reintroduce the fork.
for (const [label, doc] of [
  ['README', readme],
  ['HOST-ADAPTERS', hostAdapters],
  ['REFERENCE', reference],
  ['MCP README', mcpReadme],
]) {
  check(`${label} rules channels share RULES_TEXT`,
    doc.includes('共享同一份 `RULES_TEXT`'),
    `${label} must say all rule channels share the same RULES_TEXT`);
}
check('README drops the never-drift claim',
  !readme.includes('永不漂移'),
  'README still uses the old "永不漂移" wording instead of naming RULES_TEXT');

check('REFERENCE documents REST /search limit',
  reference.includes('默认 30，上限 60'),
  'REFERENCE must document the /search limit default 30 and cap 60');
check('REFERENCE assigns persona clear to HTTP only',
  reference.includes('仅 HTTP 管理面') && reference.includes('MCP 工具不支持 clear'),
  'REFERENCE must mark persona clear as HTTP-only and absent from MCP');

// Documentation index and the 4.10 planning set must stay discoverable.
const docIndex = existsSync(path.join(root, 'docs', 'INDEX.md')) ? read('docs/INDEX.md') : '';
check('docs/INDEX.md exists', Boolean(docIndex), 'docs/INDEX.md is missing');
for (const title of [
  '全息记忆 · 产品目标、方向与调整计划',
  '全息记忆 · 方向与调整计划复核裁决',
  '全息记忆 · 项目调整方案（详细执行版）',
  '两个 AI 产品经理知识库的全景梳理，以及对全息记忆的启发',
]) {
  check(`docs/INDEX.md lists ${title}`, docIndex.includes(title), `docs/INDEX.md misses "${title}"`);
}

check('no retired OMNI_TEST_KEY_FILE name',
  ![readme, design, changelog, reference, hostAdapters, mcpReadme].some(doc => doc.includes('OMNI_TEST_KEY_FILE')),
  'a doc still uses the retired OMNI_TEST_KEY_FILE variable');
check('test public key file variable is documented',
  design.includes('OMNI_TEST_UPDATE_PUBLIC_KEY_FILE') && changelog.includes('OMNI_TEST_UPDATE_PUBLIC_KEY_FILE'),
  'DESIGN/CHANGELOG must name OMNI_TEST_UPDATE_PUBLIC_KEY_FILE');

check('OpenAPI path count is consistent',
  openapiPaths.length > 0
  && [design, hostAdapters, reference].every(doc => doc.includes(`${openapiPaths.length} 条 path`)),
  `OpenAPI paths=${openapiPaths.length}; docs must all say "${openapiPaths.length} 条 path"`);

check('DESIGN test hook matches child-only contract',
  designTestHookMatches(design),
  'DESIGN must say the test hook accepts only child / child-vN and is not a security boundary');

// A deleted report left five dead links in the published README/UPDATES. Check
// local Markdown links in every doc that ships with the package, so a future
// cleanup cannot silently leave a 404 behind.
function checkLocalLinks(label, file) {
  const text = read(file);
  const missing = [];
  for (const match of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    let target = match[1].trim();
    if (!target || /^(?:[a-z]+:|#)/i.test(target)) continue;
    target = target.split('#')[0];
    if (!target) continue;
    const resolved = target.startsWith('/')
      ? path.join(root, target)
      : path.resolve(path.dirname(path.join(root, file)), target);
    if (!existsSync(resolved)) missing.push(target);
  }
  check(`${label} local links resolve`, missing.length === 0, `missing: ${missing.join(', ')}`);
}
// Only shipped Markdown is checked. Internal review/audit reports are excluded
// from the package and may legitimately point at files that were never
// published, so scanning them would fail every release for the wrong reason.
function isExcludedDoc(file) {
  // Match the package.json `files` exclusions, not every AUDIT-* file:
  // docs/AUDIT-CHECKLIST.md ships in the tarball and its links must resolve.
  return /^docs\/(?:REVIEW-|.*REVIEW-|AUDIT-2|AUDIT-TOOLING-|AUDIT-TOOLS-|AUDIT-YASA-|WEB-UI-|PRODUCTION-READINESS-|EXTERNAL-ENV-DEPENDENCIES-|OPTIMIZATION-BACKLOG-|GOAL-|GAP-REVIEW-|INTEGRATION-PROBE-|RECHECK-|复核报告-|整改复核报告-|全面体检报告-)/.test(file);
}

function shippedMarkdownFiles() {
  const files = new Set();
  const skip = name => name === 'node_modules' || name === '.git' || name === 'test' || name === 'bench' || name === '宣传视频' || name === '.workbuddy';
  const visit = (absolute, relative) => {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (skip(entry.name)) continue;
      const next = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) visit(path.join(absolute, entry.name), next);
      else if (entry.name.endsWith('.md')) files.add(next);
    }
  };
  for (const file of ['README.md', 'AGENTS.md', 'LICENSING.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CODE_OF_CONDUCT.md', 'GOVERNANCE.md', 'ATTRIBUTION.md']) {
    if (existsSync(path.join(root, file))) files.add(file);
  }
  for (const directory of ['docs', 'hosts', 'lib', 'scripts', 'models']) {
    const absolute = path.join(root, directory);
    if (existsSync(absolute)) visit(absolute, directory);
  }
  return [...files].filter(file => !isExcludedDoc(file)).sort();
}

for (const file of shippedMarkdownFiles()) {
  checkLocalLinks(file, file);
}

// Reports used to hand-copy measurements from a different run. Once a release
// has a tracked TAP evidence file, the completion report must quote those
// exact lines, so a number cannot drift away from the archived artifact.
// During development the current version has no archive yet: normal mode must
// still be able to run its first full test. The release gate requires it.
const evidenceFile = `docs/evidence/${pkg.version}.json`;
const completion = readdirSync(path.join(root, 'docs'))
  .find(name => name.startsWith(`COMPLETION-${pkg.version}-`) && name.endsWith('.md'));
const completionText = completion ? read(`docs/${completion}`) : '';
if (!existsSync(path.join(root, evidenceFile))) {
  if (releaseGate) {
    check('completion report quotes archived TAP evidence', false, `${evidenceFile} is missing; run scripts/tap-evidence.mjs`);
  }
} else {
  const evidence = JSON.parse(read(evidenceFile));
  const required = [
    evidence.summaryLine,
    evidence.durationLine,
    evidence.durationLineNote,
    ...(evidence.adrLines ?? []),
    evidence.indexLine,
  ].filter(Boolean);
  check('completion report quotes archived TAP evidence',
    Boolean(completion) && required.every(line => completionText.includes(line)),
    `completion report must quote ${evidenceFile} exactly (${required.length} line(s))`);
  const evidenceShardCount = evidence.shardCount ?? 1;
  check('TAP evidence shard count matches its duration note',
    durationNoteMatchesShardCount(evidenceShardCount, evidence.durationLineNote),
    `${evidenceFile}.shardCount=${evidenceShardCount} contradicts durationLineNote=${JSON.stringify(evidence.durationLineNote)}`);
  // `shardCount` and the note can agree with each other and still be a pair of
  // self-reported fields. The shard ledger is the artifact that makes the
  // number falsifiable: every row, the duration sum, and the merged TAP hash
  // must account for the archive. 4.9.29 predates this gate but already ships
  // the ledger, so the check is exercised before the next release.
  const shardLedgerFile = `docs/evidence/${pkg.version}-shards.txt`;
  const shardLedger = evidenceShardCount > 1 && existsSync(path.join(root, shardLedgerFile))
    ? parseShardLedger(read(shardLedgerFile))
    : [];
  const shardLedgerResult = shardLedgerMatchesEvidence(shardLedger, evidence);
  check('TAP shard ledger accounts for every segment', shardLedgerResult.ok,
    `${shardLedgerFile}: ${shardLedgerResult.reason}`);
  // A fresh `npm test` necessarily changes the TAP bytes, so a hash check here
  // would make every CI run fail after it regenerated the file. The hash binds
  // the archived evidence to the archived TAP only at release time; normal CI
  // still validates completeness and counts from the fresh TAP.
  if (releaseGate) {
    if (!existsSync(tapFile)) {
      check('archived TAP evidence matches the TAP on disk', false,
        `${path.relative(root, tapFile)} is missing; a release cannot be verified without the archived TAP`);
    } else {
      const tapHash = createHash('sha256').update(readFileSync(tapFile)).digest('hex');
      check('archived TAP evidence matches the TAP on disk', tapHash === evidence.tapSha256,
        `${evidenceFile}.tapSha256 does not match ${path.relative(root, tapFile)}`);
    }
  }
  if (releaseGate) {
    // The evidence file itself is a trust anchor. If it can be edited in the
    // worktree (or left untracked) after the evidence commit, syncing
    // tapSha256 and the report's quoted lines would turn every check green
    // without a new test run. Require it to be tracked and byte-identical to
    // the committed version.
    let tracked = true;
    let dirty = '';
    try {
      execFileSync(GIT, ['ls-files', '--error-unmatch', evidenceFile], {
        cwd: root, stdio: 'ignore', timeout: 30_000,
      });
    } catch { tracked = false; }
    try {
      dirty = execFileSync(GIT, ['diff', '--name-only', 'HEAD', '--', evidenceFile], {
        cwd: root, encoding: 'utf8', timeout: 30_000,
      }).trim();
    } catch { dirty = 'git diff failed'; }
    check('TAP evidence file is committed and unchanged', tracked && dirty === '',
      `${evidenceFile} must be committed and byte-identical to HEAD${dirty ? ` (dirty: ${dirty})` : ''}`);
    // A committed evidence file can still be rewritten by a later docs commit
    // and the gate above would stay green. Bind the trust anchor to the one
    // commit that created it: evidence is written once, then read-only.
    let evidenceHistory = [];
    try {
      evidenceHistory = execFileSync(GIT, ['log', '--format=%H', '--', evidenceFile], {
        cwd: root, encoding: 'utf8', timeout: 30_000,
      }).trim().split('\n').filter(Boolean);
    } catch { evidenceHistory = []; }
    check('TAP evidence file was created once and never rewritten', evidenceHistory.length === 1,
      `${evidenceFile} must have exactly one commit in its history, found ${evidenceHistory.length}`);
    if (evidence.commitShaSource === 'flag' && evidence.commitSha && evidenceHistory[0]) {
      let flagged = '';
      try {
        flagged = execFileSync(GIT, ['diff', '--name-only', `${evidence.commitSha}..${evidenceHistory[0]}`, '--', ...SOURCE_PATHS], {
          cwd: root, encoding: 'utf8', timeout: 30_000,
        }).trim();
      } catch { flagged = 'git diff failed'; }
      check('flag evidence has no source changes before its evidence commit', flagged === '',
        `source changed between ${evidence.commitSha} and ${evidenceHistory[0]}: ${flagged.split('\n').slice(0, 8).join(', ')}`);
    }
  }
  let head = null;
  try {
    head = execFileSync(GIT, ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 30_000 }).trim();
  } catch { /* handled below in release mode */ }
  if (releaseGate && !head) {
    check('release gate has git metadata', false,
      'git rev-parse HEAD failed; an evidence commit cannot be checked from a source archive');
  }
  if (releaseGate && head) {
    for (const [label, args, failure] of [
      ['release worktree has no tracked changes', ['status', '--porcelain', '--untracked-files=no'], 'tracked changes'],
      ['release worktree has no deleted tracked files', ['ls-files', '-d'], 'deleted tracked files'],
      ['release worktree has no docs changes', ['status', '--porcelain', '--', 'docs'], 'docs changes'],
    ]) {
      let dirty = '';
      try {
        dirty = execFileSync(GIT, args, { cwd: root, encoding: 'utf8', timeout: 30_000 }).trim();
      } catch { dirty = 'git command failed'; }
      check(label, dirty === '', `${failure}: ${dirty.split('\n').slice(0, 8).join(', ')}`);
    }
    check('TAP evidence names a commit', Boolean(evidence.commitSha), `${evidenceFile}.commitSha is missing`);
    if (evidence.commitSha) {
      let ancestor = false;
      try {
        execFileSync(GIT, ['merge-base', '--is-ancestor', evidence.commitSha, head], {
          cwd: root, stdio: 'ignore', timeout: 30_000,
        });
        ancestor = true;
      } catch { ancestor = false; }
      check('TAP evidence commit is an ancestor of HEAD', ancestor,
        `${evidenceFile}.commitSha=${evidence.commitSha} is not an ancestor of ${head}`);
      if (ancestor) {
        let changed = '';
        try {
          changed = execFileSync(GIT, ['diff', '--name-only', `${evidence.commitSha}..${head}`, '--', ...SOURCE_PATHS], {
            cwd: root, encoding: 'utf8', timeout: 30_000,
          }).trim();
        } catch { changed = 'git diff failed'; }
        check('no source changed after the TAP evidence commit', changed === '', `source changed after evidence: ${changed.split('\n').slice(0, 8).join(', ')}`);
        let worktree = '';
        try {
          worktree = execFileSync(GIT, ['status', '--porcelain', '--', ...SOURCE_PATHS], {
            cwd: root, encoding: 'utf8', timeout: 30_000,
          }).trim();
        } catch { worktree = 'git status failed'; }
        check('release worktree has no source changes', worktree === '', `dirty source paths: ${worktree.split('\n').slice(0, 8).join(', ')}`);
      }
    }
  }
}

check('stdio and HTTP initialize use RULES_TEXT',
  read('hosts/mcp/bin.mjs').includes('instructions: RULES_TEXT')
  && read('hosts/http/server.mjs').includes('instructions: RULES_TEXT'),
  'one host still sends a separate initialize summary');

if (tap && !tap.invalid) {
  check('TAP run has no failures', tap.fail === 0,
    `TAP reports ${tap.fail} failure(s)`);
}

console.log(`\n${tests} tests${tap && !tap.invalid ? ' (TAP)' : ' (declared)'}, ${tools.length} core tools / ${mcpTools} MCP tools, ${routes.length} routes, ${openapiPaths.length} OpenAPI paths, ${adrCount} ADRs, version ${pkg.version}`);
if (failures.length) {
  console.error(`\n${failures.length} documentation mismatch(es). Update the docs before shipping.`);
  process.exit(1);
}
console.log('documentation is consistent');
