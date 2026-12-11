// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Relation registry: a small, explicit contract for the object layer.
 *
 * SQLite only stores a relation name. That is enough for cardinality, but not
 * enough to tell a version predicate from a filesystem location or a
 * credential. This module classifies relation names into stable categories,
 * records direction / validity expectations, and maps historical spellings to
 * a small canonical predicate vocabulary. Unknown names stay valid and are
 * marked `unclassified`; the registry never rejects historical data.
 */

import { readFileSync } from 'node:fs';

export const RELATION_CATEGORIES = Object.freeze({
  VERSION: 'version',
  LOCATION: 'location',
  HOST: 'host',
  CREDENTIAL: 'credential',
  ATTRIBUTE: 'attribute',
  RELATION: 'relation',
  UNCLASSIFIED: 'unclassified',
});

function relationKey(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

const RELATION_DATA = JSON.parse(readFileSync(new URL('./relation-aliases.json', import.meta.url), 'utf8'));

export const RELATION_CANONICALS = Object.freeze(Object.keys(RELATION_DATA.canonical ?? {}).filter(Boolean));

/**
 * Cardinality of a canonical group, not of every alias.
 *
 * `版本` is one predicate spelled many ways: a new current version must close
 * the previous one even when the two writes used different aliases. `位置`,
 * `属性`, `主机`, `凭据` and `关联` are categories: `代码位置` and `仓库` are
 * both locations but are different facts, so collapsing the whole category
 * would delete legitimate values. Per-name rows still carry their own
 * cardinality; this map only decides cross-alias behaviour.
 */
export const RELATION_CANONICAL_CARDINALITIES = Object.freeze({
  版本: 'single',
  位置: 'multi',
  主机: 'multi',
  凭据: 'multi',
  属性: 'multi',
  关联: 'multi',
});

/** Cardinality for a canonical group, defaulting to single for unknown names. */
export function canonicalRelationCardinality(name) {
  const canonical = canonicalRelationName(name);
  return RELATION_CANONICAL_CARDINALITIES[canonical] === 'multi' ? 'multi' : 'single';
}

const RELATION_ALIASES = (() => {
  const map = new Map();
  for (const [canonical, aliases] of Object.entries(RELATION_DATA.canonical ?? {})) {
    if (!canonical) continue;
    map.set(relationKey(canonical), canonical);
    for (const alias of Array.isArray(aliases) ? aliases : []) {
      if (alias) map.set(relationKey(alias), canonical);
    }
  }
  return map;
})();

const RELATION_NAMES_BY_CANONICAL = (() => {
  const map = new Map();
  for (const [canonical, aliases] of Object.entries(RELATION_DATA.canonical ?? {})) {
    if (!canonical) continue;
    map.set(relationKey(canonical), [canonical, ...(Array.isArray(aliases) ? aliases : [])]);
  }
  return map;
})();

// Version labels are generated per release, so an exact alias list is always
// one release behind. Keep the pattern narrow: a bare version number or a
// version plus `Release` is the same predicate, not a new relation.
const RELATION_PATTERNS = [
  { canonical: '版本', test: /^v?\d+(?:\.\d+){1,3}(?:[-+][\w.-]+)?(?:\s+release)?$/i },
];

/** Return the canonical predicate for a historical spelling, or the input. */
export function canonicalRelationName(name) {
  const text = String(name ?? '').trim();
  const key = relationKey(text);
  if (RELATION_ALIASES.has(key)) return RELATION_ALIASES.get(key);
  const pattern = RELATION_PATTERNS.find(item => item.test.test(text));
  return pattern ? pattern.canonical : text;
}

/** Return every known spelling for a relation's canonical predicate. */
export function relationNamesForCanonical(name) {
  const canonical = canonicalRelationName(name);
  return RELATION_NAMES_BY_CANONICAL.get(relationKey(canonical)) ?? [canonical];
}

/** True when the name is already one of the canonical predicates. */
export function isCanonicalRelationName(name) {
  return RELATION_CANONICALS.includes(String(name ?? '').trim());
}

/** True when the name is a known canonical predicate or mapped alias. */
export function isKnownRelationName(name) {
  const text = String(name ?? '').trim();
  return RELATION_ALIASES.has(relationKey(text)) || RELATION_PATTERNS.some(item => item.test.test(text));
}

const RULES = [
  {
    category: RELATION_CATEGORIES.VERSION,
    test: /(?:版本|version|发布|release|tag|提交|commit)/i,
    direction: 'forward',
    subjectKind: 'project-or-object',
    objectKind: 'version',
    validity: 'history',
    description: 'A versioned state; old values remain historical, only one current value per subject.',
  },
  {
    category: RELATION_CATEGORIES.LOCATION,
    test: /(?:代码位置|位置|仓库|接口手册|路径|目录|文件|文档|location|path|repo|url)/i,
    direction: 'forward',
    subjectKind: 'object',
    objectKind: 'path-or-url',
    validity: 'current',
    description: 'A location reference; can change without changing the subject identity.',
  },
  {
    category: RELATION_CATEGORIES.HOST,
    test: /(?:主机|电脑|机器|运行|host|machine|launcher|启动器)/i,
    direction: 'forward',
    subjectKind: 'object',
    objectKind: 'host',
    validity: 'history',
    description: 'Where an object runs or is operated; host changes are historical.',
  },
  {
    category: RELATION_CATEGORIES.CREDENTIAL,
    test: /(?:appid|token|令牌|密钥|密码|凭据|secret|credential|grant)/i,
    direction: 'forward',
    subjectKind: 'object',
    objectKind: 'credential',
    validity: 'history',
    description: 'Credential or identifier metadata; never store the secret value itself.',
  },
  {
    category: RELATION_CATEGORIES.ATTRIBUTE,
    test: /(?:状态|方式|职责|约定|习惯|口径|结果|模式|类型|作用域|输出|清档|阈值|准确率|属性|status|mode|role|policy|scope|output|threshold|accuracy|cleanup)/i,
    direction: 'forward',
    subjectKind: 'object',
    objectKind: 'value',
    validity: 'history',
    description: 'A descriptive attribute; may be single- or multi-valued.',
  },
  {
    category: RELATION_CATEGORIES.RELATION,
    test: /(?:指向|导致|影响|依赖|包含|属于|关联|使用|采用|points?|causes?|depends?|contains?|uses?)/i,
    direction: 'forward',
    subjectKind: 'object',
    objectKind: 'object',
    validity: 'interval',
    description: 'An object-to-object association; edges are the traversable projection.',
  },
];

/**
 * Describe one relation name. The returned object is intentionally stable so
 * audit output and tests can compare it directly.
 */
export function describeRelation(name) {
  const text = String(name ?? '').trim();
  const canonical = canonicalRelationName(text);
  const mapped = isKnownRelationName(text);
  const aliased = mapped && canonical !== text;
  if (!text) {
    return {
      name: text,
      canonical,
      mapped: false,
      aliased: false,
      category: RELATION_CATEGORIES.UNCLASSIFIED,
      direction: 'forward',
      subjectKind: 'unknown',
      objectKind: 'unknown',
      validity: 'unknown',
      known: false,
      description: 'Empty relation name.',
    };
  }
  for (const rule of RULES) {
    if (rule.test.test(text) || (mapped && rule.test.test(canonical))) {
      return {
        name: text,
        canonical,
        mapped,
        aliased,
        category: rule.category,
        direction: rule.direction,
        subjectKind: rule.subjectKind,
        objectKind: rule.objectKind,
        validity: rule.validity,
        known: true,
        description: rule.description,
      };
    }
  }
  return {
    name: text,
    canonical,
    mapped,
    aliased,
    category: RELATION_CATEGORIES.UNCLASSIFIED,
    direction: 'forward',
    subjectKind: 'unknown',
    objectKind: 'unknown',
    validity: 'unknown',
    known: false,
    description: 'No registry rule matches this name; it remains valid but unclassified.',
  };
}

/** Summarize coverage of a list of relation names. */
export function summarizeRelationSchema(names) {
  const items = [...new Set((Array.isArray(names) ? names : []).map(name => String(name ?? '').trim()).filter(Boolean))]
    .map(describeRelation);
  const byCategory = {};
  const byCanonical = {};
  for (const item of items) {
    byCategory[item.category] = (byCategory[item.category] ?? 0) + 1;
    byCanonical[item.canonical] = (byCanonical[item.canonical] ?? 0) + 1;
  }
  const known = items.filter(item => item.known).length;
  const definedCanonicals = [...RELATION_CANONICALS];
  const hitCanonicals = definedCanonicals.filter(canonical => byCanonical[canonical]);
  const zeroHitCanonicals = definedCanonicals.filter(canonical => !byCanonical[canonical]);
  return {
    total: items.length,
    known,
    unclassified: items.length - known,
    coverage: items.length ? Number((known / items.length).toFixed(4)) : 0,
    canonicalTotal: definedCanonicals.length,
    canonicalDefinedTotal: definedCanonicals.length,
    canonicalHitTotal: hitCanonicals.length,
    zeroHitCanonicals,
    aliasCount: items.filter(item => item.aliased).length,
    unmapped: items.filter(item => !item.mapped).length,
    byCategory,
    byCanonical,
    items,
  };
}
