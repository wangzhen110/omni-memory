import test from 'node:test';
import assert from 'node:assert/strict';
import { backendConfig } from '../lib/embed-provider.mjs';
import { rerankConfig, rerankRemote } from '../lib/rerank-provider.mjs';
import { semanticConfig } from '../lib/semantic-embed.mjs';
import { classifyScope } from '../lib/store.mjs';
import { timeGroupKey } from '../lib/time-range.mjs';

test('invalid numeric env values fall back instead of producing NaN', () => {
  const old = { ...process.env };
  try {
    process.env.OMNI_SEMANTIC_BATCH = 'abc';
    assert.equal(semanticConfig().batch, 8);
    process.env.OMNI_SEMANTIC_BATCH = '0';
    assert.equal(semanticConfig().batch, 1);

    process.env.OMNI_EMBED_URL = 'http://example.test/embeddings';
    process.env.OMNI_EMBED_BATCH = 'nope';
    process.env.OMNI_EMBED_RETRIES = '';
    assert.equal(backendConfig().batch, 64);
    assert.equal(backendConfig().retries, 2);

    process.env.OMNI_RERANK_URL = 'http://example.test/rerank';
    process.env.OMNI_RERANK_TIMEOUT_MS = 'not-a-number';
    assert.equal(rerankConfig().timeoutMs, 5000);
  } finally {
    process.env = old;
  }
});

test('absolute path wording classifies the same on Windows and POSIX text', () => {
  for (const text of ['改一下 D:\\项目\\全息记忆\\lib\\store.mjs', '改一下 /home/user/proj/lib/store.mjs', '改一下 C:/work/proj/file.js']) {
    assert.equal(classifyScope(text, 'proj:demo').scope, 'proj:demo', text);
  }
});

test('timeGroupKey uses the local calendar day, not UTC', () => {
  const localOneAm = new Date(2026, 0, 1, 1, 0, 0).getTime();
  assert.equal(timeGroupKey(localOneAm, 'day'), '2026-01-01');
  assert.equal(timeGroupKey(localOneAm, 'month'), '2026-01');
  assert.equal(timeGroupKey(localOneAm, 'year'), '2026');
});

test('non-finite rerank scores are ignored instead of poisoning the order', async () => {
  const fetchImpl = async () => ({
    ok: true,
    async json() {
      return { results: [{ index: 0, relevance_score: Number.NaN }, { index: 1, relevance_score: Number.POSITIVE_INFINITY }] };
    },
  });
  const scores = await rerankRemote('query', ['a', 'b'], {
    kind: 'remote', url: 'http://example.test/rerank', model: 'test', timeoutMs: 500,
  }, fetchImpl);
  assert.deepEqual(scores, [0, 0]);
});
