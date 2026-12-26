import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { isPlayerAccountsEnabled, PLAYER_ACCOUNTS_ENABLED } from '../src/config/featureFlags.js';
import { AximPassportClient, passportClient } from '../src/services/passportClient.js';
import { AximCoreGamingClient, DEFAULT_CATALOG, isFreeCatalogItem } from '../src/services/coreGamingClient.js';
import { submitMatchTelemetry } from '../src/services/engineApi.js';
import { useChessStore } from '../src/store/useChessStore.js';
import worker from '../worker/index.js';

const ROOT = path.resolve(import.meta.dirname, '..');

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    clear: () => map.clear(),
  };
}

async function loadJsxComponent(relativePath) {
  const absPath = path.join(ROOT, relativePath);
  const result = await esbuild.build({
    entryPoints: [absPath],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    packages: 'external',
    define: {
      'import.meta.env.VITE_PLAYER_ACCOUNTS_ENABLED': 'undefined',
      'import.meta.env.VITE_AXIM_CORE_URL': 'undefined',
      'import.meta.env.BASE_URL': '"/games/neon-chess/"',
    },
  });
  const tmpFile = path.join(
    ROOT,
    'tests',
    `.tmp-${path.basename(relativePath, '.jsx')}-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`
  );
  await fs.writeFile(tmpFile, result.outputFiles[0].text, 'utf8');
  try {
    const mod = await import(pathToFileURL(tmpFile).href);
    return mod.default;
  } finally {
    await fs.unlink(tmpFile).catch(() => {});
  }
}

test('VITE_PLAYER_ACCOUNTS_ENABLED is off unless exactly "true"', () => {
  assert.equal(PLAYER_ACCOUNTS_ENABLED, false);
  assert.equal(isPlayerAccountsEnabled(undefined), false);
  assert.equal(isPlayerAccountsEnabled(''), false);
  assert.equal(isPlayerAccountsEnabled('false'), false);
  assert.equal(isPlayerAccountsEnabled('1'), false);
  assert.equal(isPlayerAccountsEnabled('TRUE'), false);
  assert.equal(isPlayerAccountsEnabled(true), false);
  assert.equal(isPlayerAccountsEnabled('true'), true);
});

test('loginWithDemo is removed from AximPassportClient', () => {
  assert.equal('loginWithDemo' in AximPassportClient.prototype, false);
  assert.equal(passportClient.loginWithDemo, undefined);
});

test('with no token, a guest can start, finish, and restart a game without sending a fake token', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    return { ok: true, status: 200, json: async () => ({}) };
  };

  try {
    useChessStore.setState({ soundEnabled: false, passportJwt: null });
    useChessStore.getState().setGameMode('pvp');

    assert.equal(useChessStore.getState().gameOver, null);
    assert.equal(useChessStore.getState().passportJwt, null);

    // Play Fool's Mate from start to finish
    assert.equal(await useChessStore.getState().makeMove({ from: 'f2', to: 'f3' }), true);
    assert.equal(await useChessStore.getState().makeMove({ from: 'e7', to: 'e5' }), true);
    assert.equal(await useChessStore.getState().makeMove({ from: 'g2', to: 'g4' }), true);
    assert.equal(await useChessStore.getState().makeMove({ from: 'd8', to: 'h4' }), true);

    assert.equal(useChessStore.getState().gameOver, 'Black wins by checkmate');
    assert.equal(fetchCalled, false, 'guest match completion should not send a fake dev token');

    // Restart the game
    useChessStore.getState().resetGame();
    assert.equal(useChessStore.getState().gameOver, null);
    assert.equal(useChessStore.getState().fen, 'start');
    assert.equal(useChessStore.getState().moveHistory.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('submitMatchTelemetry returns null without a token and worker still refuses unauthenticated requests', async () => {
  const status = await submitMatchTelemetry('1. e4 e5', '1-0', 'ai', null);
  assert.equal(status, null);

  const req = new Request('https://chess.example/games/neon-chess/api/v1/chess/submit-match', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pgn_string: '1. e4 e5', result: '1-0', match_type: 'ai' }),
  });
  const res = await worker.fetch(req, {
    AXIM_CORE_URL: 'https://core.example',
    CHESS_ANALYTICS: { writeDataPoint() {} },
  });
  assert.equal(res.status, 401);
});

test('a failed profile request never invents balances (network error or HTTP error)', async () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const storage = createMemoryStorage();
  storage.setItem('axim_earned_points', '500');
  storage.setItem('axim_paid_credits', '100');
  globalThis.localStorage = storage;

  try {
    // Network failure
    globalThis.fetch = async () => {
      throw new Error('Network down');
    };
    const client = new AximCoreGamingClient(() => 'header.payload.signature');
    const networkFailProfile = await client.fetchProfile();

    assert.equal(networkFailProfile.isGuest, false);
    assert.equal(networkFailProfile.credits, null);
    assert.ok(networkFailProfile.error, 'expected error message on network failure');
    await assert.rejects(() => client.spendCredits('neon', 150), /unavailable/i);

    // HTTP 500 failure
    globalThis.fetch = async () => ({ ok: false, status: 500 });
    const httpFailProfile = await client.fetchProfile();

    assert.equal(httpFailProfile.isGuest, false);
    assert.equal(httpFailProfile.credits, null);
    assert.match(httpFailProfile.error, /500/);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalLocalStorage;
  }
});

test('guests can switch between free piece and board styles and persist locally', async () => {
  const originalLocalStorage = globalThis.localStorage;
  const storage = createMemoryStorage();
  globalThis.localStorage = storage;

  try {
    const client = new AximCoreGamingClient(() => null);
    const guestProfile = await client.fetchProfile();

    assert.equal(guestProfile.isGuest, true);
    assert.equal(guestProfile.credits, null);
    assert.ok(guestProfile.inventory.every(isFreeCatalogItem));
    assert.ok(DEFAULT_CATALOG.some((i) => i.id === 'retro' && isFreeCatalogItem(i)));
    assert.ok(DEFAULT_CATALOG.some((i) => i.id === 'neon_grid_cyan' && isFreeCatalogItem(i)));

    await client.equipItem('piece_set', 'neon');
    await client.equipItem('board_theme', 'neon_grid_cyan');
    assert.deepEqual(JSON.parse(storage.getItem('axim_user_equipped')), {
      piece_set: 'neon',
      board_theme: 'neon_grid_cyan',
    });

    // Reloading guest profile preserves saved local style
    const reloaded = await client.fetchProfile();
    assert.equal(reloaded.equipped.piece_set, 'neon');
    assert.equal(reloaded.equipped.board_theme, 'neon_grid_cyan');

    // Store allows switching between all free piece styles and board theme
    for (const style of ['retro', 'neon', 'digital', 'classic']) {
      useChessStore.getState().setPieceSet(style);
      assert.equal(useChessStore.getState().pieceSet, style);
    }
    useChessStore.getState().setBoardTheme('neon_grid_cyan');
    assert.equal(useChessStore.getState().boardTheme, 'neon_grid_cyan');
  } finally {
    globalThis.localStorage = originalLocalStorage;
  }
});

test('with accounts off, header has no sign-in link, points balance, or credit balance and links to axim.us.com/games', async () => {
  const AximPassportHeader = await loadJsxComponent('src/components/AximPassportHeader.jsx');
  const html = renderToStaticMarkup(React.createElement(AximPassportHeader, { accountsEnabled: false }));

  assert.doesNotMatch(html, /Connect Passport/i);
  assert.doesNotMatch(html, /axim\.us\.com\/passport/i);
  assert.doesNotMatch(html, /Sign in/i);
  assert.doesNotMatch(html, /Earned Points/i);
  assert.doesNotMatch(html, /Paid Credits/i);
  assert.doesNotMatch(html, /\bPTS\b/);
  assert.doesNotMatch(html, /\bCR\b/);
  assert.match(html, /https:\/\/axim\.us\.com\/games/);
});

test('with accounts off, cosmetic loadout modal hides points, shops, and sign-in prompts', async () => {
  const CosmeticLoadoutModal = await loadJsxComponent('src/components/CosmeticLoadoutModal.jsx');
  const html = renderToStaticMarkup(
    React.createElement(CosmeticLoadoutModal, {
      isOpen: true,
      onClose: () => {},
      accountsEnabled: false,
    })
  );

  assert.doesNotMatch(html, /Earned Points/i);
  assert.doesNotMatch(html, /Paid Credits/i);
  assert.doesNotMatch(html, /Selldone/i);
  assert.doesNotMatch(html, /shop\.axim\.us\.com/i);
  assert.doesNotMatch(html, /Sign in/i);
  assert.match(html, /In development/i);
  assert.match(html, /Retro Synthwave/i);
});
