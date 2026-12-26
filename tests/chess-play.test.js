import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Chess } from 'chess.js';
import { useChessStore } from '../src/store/useChessStore.js';
import { resolveSquareTap, canControlPiece } from '../src/utils/boardInteraction.js';
import {
  SAVED_GAME_STORAGE_KEY,
  formatGameOverResult,
  detectGameOverResult,
  deserializeGameState,
} from '../src/utils/gameState.js';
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

async function waitForCondition(predicate, timeoutMs = 2000, intervalMs = 10) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

test('20 quick computer moves in a row all get a reply, with no server call', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async (...args) => {
    fetchCalls += 1;
    throw new Error(`Unexpected network call: ${args[0]}`);
  };

  try {
    useChessStore.setState({ soundEnabled: false, passportJwt: null, thinkingDelayMs: 0 });
    useChessStore.getState().setGameMode('ai');
    useChessStore.getState().setDifficulty('easy');

    let computerReplies = 0;
    while (computerReplies < 20) {
      let state = useChessStore.getState();
      if (state.gameOver) {
        useChessStore.getState().resetGame();
        state = useChessStore.getState();
      }
      const legalMoves = state.game.moves({ verbose: true });
      assert.ok(legalMoves.length > 0, 'Expected White to have legal moves');
      const whiteMove = legalMoves[0];
      const moved = await useChessStore.getState().makeMove({
        from: whiteMove.from,
        to: whiteMove.to,
        promotion: 'q',
      });
      assert.equal(moved, true);

      if (useChessStore.getState().gameOver) {
        continue;
      }

      const replied = await waitForCondition(
        () => !useChessStore.getState().isComputerThinking && (useChessStore.getState().game.turn() === 'w' || Boolean(useChessStore.getState().gameOver)),
        3000
      );
      assert.equal(replied, true, `Computer did not reply on move ${computerReplies + 1}`);
      computerReplies += 1;
    }

    assert.equal(computerReplies, 20);
    assert.equal(fetchCalls, 0, 'Computer moves must run locally without server calls');
  } finally {
    globalThis.fetch = originalFetch;
    useChessStore.setState({ thinkingDelayMs: 500 });
  }
});

test('a reset while the computer is thinking leaves a clean board', async () => {
  useChessStore.setState({ soundEnabled: false, passportJwt: null, thinkingDelayMs: 250 });
  useChessStore.getState().setGameMode('ai');
  useChessStore.getState().setDifficulty('normal');

  const moved = await useChessStore.getState().makeMove({ from: 'e2', to: 'e4' });
  assert.equal(moved, true);
  assert.equal(useChessStore.getState().isComputerThinking, true);
  assert.equal(useChessStore.getState().status, 'COMPUTER THINKING...');

  // Reset immediately while computer is still thinking
  useChessStore.getState().resetGame();
  assert.equal(useChessStore.getState().isComputerThinking, false);
  assert.equal(useChessStore.getState().fen, 'start');
  assert.equal(useChessStore.getState().moveHistory.length, 0);

  // Wait past the thinking delay and verify the late move was discarded
  await new Promise((r) => setTimeout(r, 350));
  assert.equal(useChessStore.getState().fen, 'start');
  assert.equal(useChessStore.getState().moveHistory.length, 0);
  assert.equal(useChessStore.getState().game.turn(), 'w');
  assert.equal(useChessStore.getState().isComputerThinking, false);

  useChessStore.setState({ thinkingDelayMs: 500 });
});

test('tap to move works with hints off and player cannot pick up computer pieces', async () => {
  useChessStore.setState({ soundEnabled: false, showHints: false, thinkingDelayMs: 0 });
  useChessStore.getState().setGameMode('ai');
  assert.equal(useChessStore.getState().showHints, false);

  const game = useChessStore.getState().game;

  // Player cannot select Black's piece against the computer
  assert.equal(canControlPiece({ piece: game.get('e7'), game, gameMode: 'ai' }), false);
  const blackTap = resolveSquareTap({
    square: 'e7',
    selectedSquare: null,
    game,
    gameMode: 'ai',
    isBoardLocked: false,
    pendingPromotion: null,
  });
  assert.equal(blackTap.action, 'clear');

  // Tap 1: select White pawn on e2 even with hints off
  const tap1 = resolveSquareTap({
    square: 'e2',
    selectedSquare: null,
    game,
    gameMode: 'ai',
    isBoardLocked: false,
    pendingPromotion: null,
  });
  assert.equal(tap1.action, 'select');
  assert.equal(tap1.square, 'e2');

  // Tap 2: move to e4
  const tap2 = resolveSquareTap({
    square: 'e4',
    selectedSquare: tap1.square,
    game,
    gameMode: 'ai',
    isBoardLocked: false,
    pendingPromotion: null,
  });
  assert.deepEqual(tap2, { action: 'move', from: 'e2', to: 'e4' });

  const moved = await useChessStore.getState().makeMove({ from: tap2.from, to: tap2.to });
  assert.equal(moved, true);
  assert.equal(useChessStore.getState().moveHistory[0].san, 'e4');

  // Clean up
  useChessStore.getState().resetGame();
  useChessStore.setState({ showHints: true, thinkingDelayMs: 500 });
});

test('draw offer is declined when player is far behind, enforces 5-move cooldown, and accepted when even', () => {
  useChessStore.setState({ soundEnabled: false, passportJwt: null });
  useChessStore.getState().setGameMode('ai');

  // Load a position where White (player) is down a queen and rook
  const behindGame = new Chess('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/1NB1KBN1 w Qkq - 0 1');
  useChessStore.setState({
    game: behindGame,
    fen: behindGame.fen(),
    gameOver: null,
    lastDrawOfferMove: null,
    moveHistory: [],
  });

  const declined = useChessStore.getState().offerDraw();
  assert.equal(declined.status, 'declined');
  assert.equal(useChessStore.getState().gameOver, null);
  assert.equal(useChessStore.getState().status, 'DRAW DECLINED');
  assert.equal(useChessStore.getState().drawOfferFeedback, 'Draw declined');

  // Cooldown prevents offering again immediately
  const blocked = useChessStore.getState().offerDraw();
  assert.equal(blocked.status, 'cooldown');
  assert.equal(blocked.movesRemaining, 5);

  // Even position accepts draw once cooldown has passed
  const evenGame = new Chess();
  useChessStore.setState({
    game: evenGame,
    fen: evenGame.fen(),
    gameOver: null,
    lastDrawOfferMove: null,
    moveHistory: [],
  });

  const accepted = useChessStore.getState().offerDraw();
  assert.equal(accepted.status, 'accepted');
  assert.equal(useChessStore.getState().gameOver, 'Draw by agreement');
});

test('two-player draw offer asks the other player to accept or decline', () => {
  useChessStore.setState({ soundEnabled: false, passportJwt: null });
  useChessStore.getState().setGameMode('local');

  const pending = useChessStore.getState().offerDraw();
  assert.equal(pending.status, 'pending');
  assert.equal(useChessStore.getState().gameOver, null);
  assert.deepEqual(useChessStore.getState().pendingDrawOffer, { from: 'w', moveNumber: 0 });

  // Decline
  useChessStore.getState().respondToDrawOffer(false);
  assert.equal(useChessStore.getState().pendingDrawOffer, null);
  assert.equal(useChessStore.getState().gameOver, null);
  assert.equal(useChessStore.getState().status, 'DRAW DECLINED');

  // Simulate 5 full moves later and accept
  useChessStore.setState({ lastDrawOfferMove: null });
  useChessStore.getState().offerDraw();
  useChessStore.getState().respondToDrawOffer(true);
  assert.equal(useChessStore.getState().gameOver, 'Draw by agreement');
});

test('a forfeit while the computer is thinking is a loss for the player', async () => {
  useChessStore.setState({ soundEnabled: false, passportJwt: null, thinkingDelayMs: 300 });
  useChessStore.getState().setGameMode('ai');

  await useChessStore.getState().makeMove({ from: 'e2', to: 'e4' });
  assert.equal(useChessStore.getState().isComputerThinking, true);
  assert.equal(useChessStore.getState().game.turn(), 'b');

  // Forfeit while it's Black's (computer's) turn and computer is thinking
  useChessStore.getState().resignGame();
  assert.equal(useChessStore.getState().gameOver, 'You lost by forfeit');
  assert.equal(useChessStore.getState().isComputerThinking, false);

  await new Promise((r) => setTimeout(r, 350));
  assert.equal(useChessStore.getState().gameOver, 'You lost by forfeit');
  useChessStore.setState({ thinkingDelayMs: 500 });
});

test('each type of ending shows the right result text', () => {
  // Checkmate (AI & Local)
  const whiteWinsMate = new Chess('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
  assert.equal(detectGameOverResult(whiteWinsMate, 'local'), 'Black wins by checkmate');
  assert.equal(detectGameOverResult(whiteWinsMate, 'ai'), 'Computer wins by checkmate');

  const scholarsMate = new Chess('r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4');
  assert.equal(detectGameOverResult(scholarsMate, 'ai'), 'You won by checkmate');
  assert.equal(detectGameOverResult(scholarsMate, 'local'), 'White wins by checkmate');

  // Stalemate
  const stalemateGame = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  assert.equal(detectGameOverResult(stalemateGame, 'ai'), 'Draw by stalemate');

  // Threefold repetition
  const repGame = new Chess();
  for (let i = 0; i < 2; i++) {
    repGame.move('Nf3');
    repGame.move('Nf6');
    repGame.move('Ng1');
    repGame.move('Ng8');
  }
  assert.equal(repGame.isThreefoldRepetition(), true);
  assert.equal(detectGameOverResult(repGame, 'ai'), 'Draw by repetition');

  // Insufficient material
  const insufficientGame = new Chess('8/8/8/4k3/8/8/8/4K3 w - - 0 1');
  assert.equal(detectGameOverResult(insufficientGame, 'ai'), 'Draw by insufficient material');

  // 50-move rule
  const fiftyMoveGame = new Chess('8/8/8/4k3/8/8/4R3/4K3 w - - 100 60');
  assert.equal(detectGameOverResult(fiftyMoveGame, 'ai'), 'Draw by 50-move rule');

  // Time & Forfeit & Agreement
  assert.equal(formatGameOverResult({ reason: 'time', winner: 'b', gameMode: 'local' }), 'Black wins on time');
  assert.equal(formatGameOverResult({ reason: 'time', winner: 'w', gameMode: 'ai' }), 'You won on time');
  assert.equal(formatGameOverResult({ reason: 'forfeit', winner: 'b', gameMode: 'ai' }), 'You lost by forfeit');
  assert.equal(formatGameOverResult({ reason: 'forfeit', winner: 'w', gameMode: 'local' }), 'White wins by forfeit');
  assert.equal(formatGameOverResult({ reason: 'agreement', gameMode: 'ai' }), 'Draw by agreement');
});

test('a refresh mid-game brings the same position back paused with Resume, and corrupt data starts fresh', async () => {
  const originalLocalStorage = globalThis.localStorage;
  const storage = createMemoryStorage();
  globalThis.localStorage = storage;

  try {
    useChessStore.setState({ soundEnabled: false, passportJwt: null });
    useChessStore.getState().setGameMode('local');
    useChessStore.getState().setDifficulty('hard');
    useChessStore.getState().setPieceSet('digital');
    useChessStore.getState().setInitialTime(300);

    assert.equal(await useChessStore.getState().makeMove({ from: 'e2', to: 'e4' }), true);
    assert.equal(await useChessStore.getState().makeMove({ from: 'e7', to: 'e5' }), true);
    useChessStore.getState().tickTimers();
    const expectedFen = useChessStore.getState().fen;
    const expectedTimers = { ...useChessStore.getState().timers };

    // Simulate reload by hydrating from storage
    const restored = useChessStore.getState().hydrateSavedGame(storage);
    assert.equal(restored, true);
    assert.equal(useChessStore.getState().fen, expectedFen);
    assert.deepEqual(useChessStore.getState().timers, expectedTimers);
    assert.equal(useChessStore.getState().gameMode, 'local');
    assert.equal(useChessStore.getState().difficulty, 'hard');
    assert.equal(useChessStore.getState().pieceSet, 'digital');
    assert.equal(useChessStore.getState().isPaused, true);
    assert.equal(useChessStore.getState().needsResume, true);

    // Resume unpauses the game
    useChessStore.getState().resumeGame();
    assert.equal(useChessStore.getState().isPaused, false);
    assert.equal(useChessStore.getState().needsResume, false);

    // Corrupt saved data starts a fresh game without throwing
    storage.setItem(SAVED_GAME_STORAGE_KEY, '{not-valid-json');
    assert.equal(deserializeGameState('{not-valid-json'), null);
    const restoredCorrupt = useChessStore.getState().hydrateSavedGame(storage);
    assert.equal(restoredCorrupt, false);
    assert.equal(useChessStore.getState().fen, 'start');
    assert.equal(useChessStore.getState().needsResume, false);
  } finally {
    globalThis.localStorage = originalLocalStorage;
  }
});

test('worker move route has no stockfish.wasm fetch and keeps its rate limit', async () => {
  const workerSource = await fs.readFile(path.join(ROOT, 'worker/index.js'), 'utf8');
  assert.doesNotMatch(workerSource, /stockfish\.wasm/i);
  assert.doesNotMatch(workerSource, /unpkg\.com/i);

  const kvStore = new Map();
  const env = {
    CHESS_STATE: {
      async get(key, type) {
        const val = kvStore.get(key);
        if (val == null) return null;
        return type === 'json' ? JSON.parse(val) : val;
      },
      async put(key, val) {
        kvStore.set(key, val);
      },
    },
  };

  for (let i = 0; i < 10; i++) {
    const req = new Request('https://chess.example/games/neon-chess/api/v1/chess/move', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
      body: JSON.stringify({ fen: new Chess().fen(), difficulty: 'easy' }),
    });
    const res = await worker.fetch(req, env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.bestMove);
  }

  const rateLimitedReq = new Request('https://chess.example/games/neon-chess/api/v1/chess/move', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.10' },
    body: JSON.stringify({ fen: new Chess().fen(), difficulty: 'easy' }),
  });
  const rateLimitedRes = await worker.fetch(rateLimitedReq, env);
  assert.equal(rateLimitedRes.status, 429);
});

test('index.html removes /sw.js registration and points manifest under /games/neon-chess/', async () => {
  const html = await fs.readFile(path.join(ROOT, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /serviceWorker/);
  assert.doesNotMatch(html, /\/sw\.js/);
  assert.match(html, /href="\/games\/neon-chess\/manifest\.json"/);
});
