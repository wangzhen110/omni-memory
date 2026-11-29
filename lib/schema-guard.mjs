// JSON Schema shape guard for tool definitions.
//
// DeepSeek Harness (DSH) parses tool schemas against its own JSON Schema subset
// where `type` must be a single type string; a `type: [...]` array aborts the
// whole plugin mount (fiberPhase: failed) and none of the memory_* tools get
// registered. Nullable values must be expressed as
// `oneOf: [{ type: X }, { type: 'null' }]` — DSH does not support `anyOf`.

const TYPE_ARRAY = 'type arrays are not supported';

/**
 * Collect the paths of every node whose `type` is an array.
 * @param {unknown} node
 * @param {string} path
 * @param {string[]} out
 * @returns {string[]}
 */
export function findTypeArrays(node, path = 'schema', out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node.type)) out.push(path);
  const properties = node.properties;
  if (properties && typeof properties === 'object') {
    for (const [key, value] of Object.entries(properties)) {
      findTypeArrays(value, `${path}.properties.${key}`, out);
    }
  }
  if (Array.isArray(node.oneOf)) {
    node.oneOf.forEach((branch, index) => findTypeArrays(branch, `${path}.oneOf[${index}]`, out));
  }
  if (Array.isArray(node.anyOf)) {
    node.anyOf.forEach((branch, index) => findTypeArrays(branch, `${path}.anyOf[${index}]`, out));
  }
  if (node.items) findTypeArrays(node.items, `${path}.items`, out);
  if (node.additionalProperties && typeof node.additionalProperties === 'object') {
    findTypeArrays(node.additionalProperties, `${path}.additionalProperties`, out);
  }
  return out;
}

/**
 * Throw if a schema uses a `type` array. Used by tests and by callers that want
 * a hard failure instead of a host-side mount failure.
 * @param {unknown} node
 * @param {string} path
 */
export function assertSingleTypes(node, path = 'schema') {
  for (const bad of findTypeArrays(node, path)) {
    throw new Error(`unsupported JSON schema: ${bad}.type must be a single type string (${TYPE_ARRAY})`);
  }
}

/**
 * Non-fatal check for every tool definition: report schemas a host like DSH
 * would reject, without taking the plugin down on hosts that tolerate them.
 * @param {Iterable<{ name?: string, parameters?: unknown, output?: { schema?: unknown } }>} definitions
 * @returns {string[]} human-readable problems, empty when clean
 */
export function inspectToolDefinitions(definitions) {
  const problems = [];
  for (const definition of definitions) {
    const name = definition?.name ?? '<unnamed>';
    const candidates = [
      ['parameters', definition?.parameters],
      ['output.schema', definition?.output?.schema],
    ];
    for (const [where, schema] of candidates) {
      if (!schema) continue;
      for (const bad of findTypeArrays(schema, where)) {
        problems.push(`${name}: ${bad}.type uses a type array (${TYPE_ARRAY})`);
      }
    }
  }
  return problems;
}
