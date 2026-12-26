import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';

const SUBMIT_URL = 'https://chess.example/games/neon-chess/api/v1/chess/submit-match';

const makeEnv = () => ({
  AXIM_CORE_URL: 'https://core.example',
  CHESS_ANALYTICS: { writeDataPoint() {} }
});

const makeRequest = (body, token = 'test-token') =>
  new Request(SUBMIT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(body)
  });

const submitAndCapture = async (body, token = 'test-token') => {
  const captured = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    captured.push({ url, init, body: JSON.parse(init.body) });
    return { ok: true, text: async () => '{}' };
  };

  try {
    const response = await worker.fetch(makeRequest(body, token), makeEnv());
    assert.equal(response.status, 200);
    assert.equal(captured.length, 1);
    assert.equal(captured[0].url, 'https://core.example/v1/gaming/credits/award');
    return captured[0].body;
  } finally {
    globalThis.fetch = originalFetch;
  }
};

test('submit-match sends a deterministic match_<32 hex> reference_id', async () => {
  const payload = {
    pgn_string: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6',
    result: '1-0',
    match_type: 'standard'
  };

  const awardBody = await submitAndCapture(payload);
  assert.match(awardBody.reference_id, /^match_[0-9a-f]{32}$/);
});

test('two identical submit-match requests produce the same reference_id', async () => {
  const payload = {
    pgn_string: '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#',
    result: '1-0',
    match_type: 'ai_normal'
  };

  const first = await submitAndCapture(payload);
  const second = await submitAndCapture(payload);
  assert.equal(first.reference_id, second.reference_id);
});

test('changing pgn_string produces a different reference_id', async () => {
  const base = {
    pgn_string: '1. e4 e5 2. Nf3 Nc6',
    result: '1-0',
    match_type: 'standard'
  };

  const first = await submitAndCapture(base);
  const second = await submitAndCapture({ ...base, pgn_string: '1. d4 d5 2. c4 e6' });
  assert.notEqual(first.reference_id, second.reference_id);
});

test('changing result, match_type, or token produces a different reference_id', async () => {
  const base = {
    pgn_string: '1. e4 e5 2. Nf3 Nc6',
    result: '1-0',
    match_type: 'standard'
  };

  const baseline = await submitAndCapture(base, 'test-token');
  const diffResult = await submitAndCapture({ ...base, result: '0-1' }, 'test-token');
  const diffType = await submitAndCapture({ ...base, match_type: 'blitz' }, 'test-token');
  const diffToken = await submitAndCapture(base, 'other-token');

  assert.notEqual(baseline.reference_id, diffResult.reference_id);
  assert.notEqual(baseline.reference_id, diffType.reference_id);
  assert.notEqual(baseline.reference_id, diffToken.reference_id);
});
