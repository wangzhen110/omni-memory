// SPDX-License-Identifier: AGPL-3.0-only
// © 2026 wangzhen110 · https://github.com/wangzhen110/omni-memory

/**
 * Relation registry: a small, explicit contract for the object layer.
 *
 * SQLite only stores a relation name. That is enough for cardinality, but not
 * enough to tell a version predicate from a filesystem location or a
 * credential. This module classifies relation names into stable categories and
 * records direction / validity expectations. Unknown names stay valid and are
 * marked `unclassified`; the registry never rejects historical data.
 */

export const RELATION_CATEGORIES = Object.freeze({
  VERSION: 'version',
  LOCATION: 'location',
  HOST: 'host',
  CREDENTIAL: 'credential',
  ATTRIBUTE: 'attribute',
  RELATION: 'relation',
  UNCLASSIFIED: 'unclassified',
});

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
    test: /(?:代码位置|仓库|接口手册|路径|目录|文件|文档|location|path|repo|url)/i,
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
    test: /(?:appid|token|令牌|密钥|密码|secret|credential|grant)/i,
    direction: 'forward',
    subjectKind: 'object',
    objectKind: 'credential',
    validity: 'history',
    description: 'Credential or identifier metadata; never store the secret value itself.',
  },
  {
    category: RELATION_CATEGORIES.ATTRIBUTE,
    test: /(?:状态|方式|职责|约定|习惯|口径|结果|模式|类型|作用域|输出|清档|阈值|准确率|status|mode|role|policy|scope|output|threshold|accuracy|cleanup)/i,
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
  if (!text) {
    return {
      name: text,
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
    if (rule.test.test(text)) {
      return {
        name: text,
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
  for (const item of items) byCategory[item.category] = (byCategory[item.category] ?? 0) + 1;
  const known = items.filter(item => item.known).length;
  return {
    total: items.length,
    known,
    unclassified: items.length - known,
    coverage: items.length ? Number((known / items.length).toFixed(4)) : 0,
    byCategory,
    items,
  };
}
