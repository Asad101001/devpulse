import { encryptToken, decryptToken } from '../utils/tokenCrypto.js';

import test from 'node:test';
import assert from 'node:assert/strict';
import { chunkCommits, normalizeAiAnalysis } from '../services/aiService.js';

test('AI analysis values are clamped and malformed values receive safe defaults', () => {
  assert.deepEqual(normalizeAiAnalysis({
    score: 140,
    burnout: -10,
    vibe: 'Focused',
    briefing: 'A concise summary',
    recommendation: 'Keep changes small',
  }), {
    score: 100,
    burnout: 0,
    vibe: 'Focused',
    briefing: 'A concise summary',
    recommendation: 'Keep changes small',
    degraded: false,
  });

  const fallback = normalizeAiAnalysis({ score: 'not-a-number', burnout: null, vibe: '', briefing: null });
  assert.equal(fallback.score, 50);
  assert.equal(fallback.burnout, 0);
  assert.equal(fallback.vibe, 'Unrated');
  assert.equal(fallback.degraded, false);
});

test('chunkCommits returns stable chunks and rejects invalid sizes', () => {
  assert.deepEqual(chunkCommits([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunkCommits([], 2), []);
  assert.throws(() => chunkCommits([1], 0), TypeError);
  assert.throws(() => chunkCommits('not-an-array', 2), TypeError);
});

test('AI analysis degrades safely when no provider key is configured', async () => {
  const { analyzeCommitSentiment } = await import('../services/aiService.js');
  const originalKey = process.env.GROQ_API_KEY;
  try {
    delete process.env.GROQ_API_KEY;
    const result = await analyzeCommitSentiment('test commit');
    assert.equal(result.degraded, true);
    assert.equal(result.score, 50);
  } finally {
    if (originalKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalKey;
  }
});

test('GitHub tokens are encrypted with authenticated AES-GCM and decrypt correctly', () => {
  const originalKey = process.env.TOKEN_ENCRYPTION_KEY;
  process.env.TOKEN_ENCRYPTION_KEY = 'ab'.repeat(32);
  try {
    const plaintext = 'gho_example_sensitive_token';
    const encrypted = encryptToken(plaintext);
    assert.notEqual(encrypted, plaintext);
    assert.equal(encrypted.startsWith('enc:v1:'), true);
    assert.equal(decryptToken(encrypted), plaintext);
    assert.equal(encryptToken(encrypted), encrypted);
    assert.equal(decryptToken('legacy-plaintext-token'), 'legacy-plaintext-token');
  } finally {
    if (originalKey === undefined) delete process.env.TOKEN_ENCRYPTION_KEY;
    else process.env.TOKEN_ENCRYPTION_KEY = originalKey;
  }
});
