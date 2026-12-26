import { Chess } from 'chess.js';

export const SAVED_GAME_STORAGE_KEY = 'axim_neon_chess_saved_game_v1';
export const DEFAULT_TIME = 600;
export const DRAW_OFFER_COOLDOWN_MOVES = 5;

const VALID_MODES = new Set(['ai', 'local']);
const VALID_DIFFICULTIES = new Set(['easy', 'normal', 'hard']);
const VALID_PIECE_SETS = new Set(['retro', 'neon', 'digital', 'classic']);
const VALID_ORIENTATIONS = new Set(['white', 'black']);
const VALID_INITIAL_TIMES = new Set([60, 180, 300, 600, 1800]);

export function formatGameOverResult({ reason, winner = null, gameMode = 'ai' }) {
  const isAi = gameMode === 'ai';

  switch (reason) {
    case 'checkmate':
      if (isAi) {
        return winner === 'w' ? 'You won by checkmate' : 'Computer wins by checkmate';
      }
      return winner === 'w' ? 'White wins by checkmate' : 'Black wins by checkmate';

    case 'time':
      if (isAi) {
        return winner === 'w' ? 'You won on time' : 'Computer wins on time';
      }
      return winner === 'w' ? 'White wins on time' : 'Black wins on time';

    case 'forfeit':
      if (isAi) {
        return 'You lost by forfeit';
      }
      return winner === 'w' ? 'White wins by forfeit' : 'Black wins by forfeit';

    case 'stalemate':
      return 'Draw by stalemate';

    case 'repetition':
      return 'Draw by repetition';

    case 'insufficient_material':
      return 'Draw by insufficient material';

    case 'fifty_move':
      return 'Draw by 50-move rule';

    case 'agreement':
      return 'Draw by agreement';

    default:
      return 'Draw';
  }
}

export function detectGameOverResult(game, gameMode = 'ai') {
  if (!game || !game.isGameOver()) return null;

  if (game.isCheckmate()) {
    const winner = game.turn() === 'w' ? 'b' : 'w';
    return formatGameOverResult({ reason: 'checkmate', winner, gameMode });
  }
  if (game.isStalemate()) {
    return formatGameOverResult({ reason: 'stalemate', gameMode });
  }
  if (game.isThreefoldRepetition()) {
    return formatGameOverResult({ reason: 'repetition', gameMode });
  }
  if (game.isInsufficientMaterial()) {
    return formatGameOverResult({ reason: 'insufficient_material', gameMode });
  }
  if (game.isDraw()) {
    return formatGameOverResult({ reason: 'fifty_move', gameMode });
  }
  return formatGameOverResult({ reason: 'draw', gameMode });
}

export function deriveStateFromMoves(moves) {
  const game = new Chess();
  const capturedPieces = { w: [], b: [] };
  const stats = { moves: 0, captures: 0, checks: 0 };
  let lastMove = null;

  for (const san of moves) {
    if (typeof san !== 'string' || !san) {
      throw new Error('Invalid move entry');
    }
    const move = game.move(san);
    if (!move) {
      throw new Error(`Illegal move in saved history: ${san}`);
    }
    if (move.captured) {
      if (move.color === 'b') {
        capturedPieces.w.push(move.captured);
      } else {
        capturedPieces.b.push(move.captured);
      }
      stats.captures += 1;
    }
    stats.moves += 1;
    if (game.isCheck()) {
      stats.checks += 1;
    }
    lastMove = { from: move.from, to: move.to };
  }

  return {
    game,
    fen: moves.length > 0 ? game.fen() : 'start',
    moveHistory: game.history({ verbose: true }),
    capturedPieces,
    lastMove,
    stats,
  };
}

export function serializeGameState(state) {
  const moves = state.game && typeof state.game.history === 'function' ? state.game.history() : [];
  return JSON.stringify({
    version: 1,
    moves,
    timers: {
      w: Math.max(0, Number(state.timers?.w ?? DEFAULT_TIME)),
      b: Math.max(0, Number(state.timers?.b ?? DEFAULT_TIME)),
    },
    initialTime: Number(state.initialTime ?? DEFAULT_TIME),
    gameMode: state.gameMode,
    difficulty: state.difficulty,
    pieceSet: state.pieceSet,
    boardOrientation: state.boardOrientation,
    gameOver: state.gameOver ?? null,
    lastDrawOfferMove: state.lastDrawOfferMove ?? null,
  });
}

export function deserializeGameState(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.moves)) {
      return null;
    }

    const gameMode = VALID_MODES.has(parsed.gameMode) ? parsed.gameMode : 'ai';
    const difficulty = VALID_DIFFICULTIES.has(parsed.difficulty) ? parsed.difficulty : 'normal';
    const pieceSet = VALID_PIECE_SETS.has(parsed.pieceSet) ? parsed.pieceSet : 'retro';
    const boardOrientation = VALID_ORIENTATIONS.has(parsed.boardOrientation) ? parsed.boardOrientation : 'white';
    const initialTime = VALID_INITIAL_TIMES.has(parsed.initialTime) ? parsed.initialTime : DEFAULT_TIME;

    const timerW = Number(parsed.timers?.w);
    const timerB = Number(parsed.timers?.b);
    if (!Number.isFinite(timerW) || !Number.isFinite(timerB) || timerW < 0 || timerB < 0) {
      return null;
    }

    const derived = deriveStateFromMoves(parsed.moves);
    const gameOver = typeof parsed.gameOver === 'string' && parsed.gameOver.trim()
      ? parsed.gameOver
      : detectGameOverResult(derived.game, gameMode);

    const lastDrawOfferMove =
      typeof parsed.lastDrawOfferMove === 'number' && Number.isFinite(parsed.lastDrawOfferMove)
        ? parsed.lastDrawOfferMove
        : null;

    const hasProgress = parsed.moves.length > 0 && !gameOver;

    return {
      ...derived,
      gameMode,
      difficulty,
      pieceSet,
      boardOrientation,
      initialTime,
      timers: { w: Math.floor(timerW), b: Math.floor(timerB) },
      gameOver,
      lastDrawOfferMove,
      isPaused: true,
      needsResume: hasProgress,
      status: gameOver ? gameOver.toUpperCase() : hasProgress ? 'GAME PAUSED' : 'SYSTEM ONLINE',
    };
  } catch {
    return null;
  }
}

export function saveGameToStorage(state, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  try {
    storage.setItem(SAVED_GAME_STORAGE_KEY, serializeGameState(state));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function loadGameFromStorage(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SAVED_GAME_STORAGE_KEY);
    return deserializeGameState(raw);
  } catch {
    return null;
  }
}

export function clearSavedGame(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  try {
    storage.removeItem(SAVED_GAME_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
