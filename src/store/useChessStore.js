import { create } from 'zustand';
import { Chess } from 'chess.js';
import { playMoveSound, playCaptureSound, playCheckmateSound, playCheckSound, playTickSound } from '../utils/SynthAudioEngine.js';
import { fetchComputerMove, cancelPendingComputerMoves, submitMatchTelemetry } from '../services/engineApi.js';
import { evaluateBoard } from '../utils/ChessEngine.js';
import {
  DEFAULT_TIME,
  DRAW_OFFER_COOLDOWN_MOVES,
  formatGameOverResult,
  detectGameOverResult,
  saveGameToStorage,
  loadGameFromStorage,
} from '../utils/gameState.js';

const DEFAULT_THINKING_DELAY_MS = 500;
const DRAW_ACCEPT_THRESHOLD = -5; // Computer (Black) accepts when White's eval >= -5 (even or worse for Black)

const createFreshState = (overrides = {}) => {
  const initialTime = overrides.initialTime ?? DEFAULT_TIME;
  return {
    game: new Chess(),
    fen: 'start',
    status: 'SYSTEM ONLINE',
    gameMode: overrides.gameMode ?? 'ai',
    boardOrientation: overrides.boardOrientation ?? 'white',
    isComputerThinking: false,
    moveHistory: [],
    difficulty: overrides.difficulty ?? 'normal',
    showHints: overrides.showHints ?? true,
    soundEnabled: overrides.soundEnabled ?? true,
    pieceSet: overrides.pieceSet ?? 'retro',
    boardTheme: overrides.boardTheme ?? 'neon_grid_cyan',
    passportJwt: overrides.passportJwt ?? null,
    capturedPieces: { w: [], b: [] },
    optionSquares: {},
    selectedSquare: null,
    lastMove: null,
    gameOver: null,
    initialTime,
    timers: { w: initialTime, b: initialTime },
    isPaused: true,
    needsResume: false,
    stats: { moves: 0, captures: 0, checks: 0 },
    lastDrawOfferMove: null,
    pendingDrawOffer: null,
    drawOfferFeedback: null,
  };
};

const getInitialState = () => {
  const fresh = createFreshState();
  const saved = loadGameFromStorage();
  if (!saved) {
    return fresh;
  }
  return {
    ...fresh,
    ...saved,
  };
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const useChessStore = create((set, get) => ({
  ...getInitialState(),
  moveRequestId: 0,
  thinkingDelayMs: DEFAULT_THINKING_DELAY_MS,

  // AXiM Integration
  setPassportJwt: (jwt) => set({ passportJwt: jwt }),
  setBoardTheme: (theme) => set({ boardTheme: theme }),

  hydrateSavedGame: (storage) => {
    const nextRequestId = get().moveRequestId + 1;
    cancelPendingComputerMoves();
    const saved = loadGameFromStorage(storage);
    const fresh = createFreshState({
      passportJwt: get().passportJwt,
      boardTheme: get().boardTheme,
      soundEnabled: get().soundEnabled,
      showHints: get().showHints,
    });
    set({
      ...(saved ? { ...fresh, ...saved } : fresh),
      moveRequestId: nextRequestId,
    });
    return Boolean(saved);
  },

  resumeGame: () => {
    const state = get();
    if (state.gameOver || !state.needsResume) return;
    const isCheck = state.game.isCheck();
    set({
      isPaused: false,
      needsResume: false,
      status: isCheck ? 'CHECK DETECTED' : 'ACTIVE',
    });
    saveGameToStorage(get());

    if (state.gameMode === 'ai' && state.game.turn() === 'b' && !state.isComputerThinking) {
      get()._requestComputerMove();
    }
  },

  setInitialTime: (seconds) => {
    set({ initialTime: seconds, timers: { w: seconds, b: seconds }, isPaused: true });
    get().resetGame();
  },

  setGameMode: (mode) => {
    const nextRequestId = get().moveRequestId + 1;
    cancelPendingComputerMoves();
    const { initialTime, difficulty, pieceSet, boardTheme, passportJwt, showHints, soundEnabled } = get();
    const fresh = createFreshState({
      gameMode: mode,
      initialTime,
      difficulty,
      pieceSet,
      boardTheme,
      passportJwt,
      showHints,
      soundEnabled,
      boardOrientation: 'white',
    });
    set({ ...fresh, moveRequestId: nextRequestId });
    saveGameToStorage(get());
  },

  setPieceSet: (pieceSet) => {
    set({ pieceSet });
    saveGameToStorage(get());
  },
  setSelectedSquare: (square) => set({ selectedSquare: square }),
  setOptionSquares: (squares) => set({ optionSquares: squares }),
  setDifficulty: (level) => {
    set({ difficulty: level });
    saveGameToStorage(get());
  },
  setBoardOrientation: (side) => {
    set({ boardOrientation: side });
    saveGameToStorage(get());
  },
  toggleHints: () => set((state) => ({ showHints: !state.showHints })),
  toggleSound: () => set((state) => ({ soundEnabled: !state.soundEnabled })),

  tickTimers: () => {
    const { game, timers, isPaused, gameOver, gameMode, needsResume } = get();
    if (isPaused || needsResume || gameOver) return;

    const turn = game.turn();
    const newTimers = { ...timers, [turn]: Math.max(0, timers[turn] - 1) };

    if (newTimers[turn] === 0) {
      const winner = turn === 'w' ? 'b' : 'w';
      const result = formatGameOverResult({ reason: 'time', winner, gameMode });
      const nextRequestId = get().moveRequestId + 1;
      cancelPendingComputerMoves();
      set({
        timers: newTimers,
        gameOver: result,
        isPaused: true,
        isComputerThinking: false,
        pendingDrawOffer: null,
        moveRequestId: nextRequestId,
        status: result.toUpperCase(),
      });
      saveGameToStorage(get());
      submitMatchTelemetry(game.pgn(), result, gameMode, get().passportJwt).then((status) => {
        if (status === 202 || status === 200) {
          set({ status: 'MATCH SECURED: REWARDS SYNCED' });
        }
      });
      return;
    }

    set({ timers: newTimers });
    saveGameToStorage(get());
    if (get().soundEnabled && newTimers[turn] < 10) playTickSound();
  },

  _requestComputerMove: () => {
    const state = get();
    if (state.gameOver || state.gameMode !== 'ai' || state.game.turn() !== 'b') return;

    const requestId = state.moveRequestId + 1;
    const fenSnapshot = state.game.fen();
    const difficultySnapshot = state.difficulty;

    set({
      isComputerThinking: true,
      status: 'COMPUTER THINKING...',
      moveRequestId: requestId,
    });

    (async () => {
      const startTime = Date.now();
      try {
        const computerMove = await fetchComputerMove(fenSnapshot, difficultySnapshot);
        const delayMs = get().thinkingDelayMs;
        const remaining = Math.max(0, delayMs - (Date.now() - startTime));
        if (remaining > 0) {
          await wait(remaining);
        }

        const current = get();
        if (
          current.moveRequestId !== requestId ||
          current.gameOver ||
          current.gameMode !== 'ai' ||
          current.game.turn() !== 'b'
        ) {
          return;
        }

        if (computerMove) {
          set({ isComputerThinking: false });
          await get().makeMove(computerMove, { isComputerMove: true });
        } else {
          set({ isComputerThinking: false, status: 'ENGINE ERROR' });
        }
      } catch {
        const current = get();
        if (current.moveRequestId !== requestId) return;
        set({ isComputerThinking: false, status: 'ENGINE ERROR' });
      }
    })();
  },

  makeMove: async (moveObj, { isComputerMove = false } = {}) => {
    const { game, isComputerThinking, soundEnabled, stats, gameMode, gameOver, needsResume, pendingDrawOffer } = get();
    if (gameOver || needsResume || pendingDrawOffer) return false;
    if (isComputerThinking && !isComputerMove) return false;
    if (!isComputerMove && gameMode === 'ai' && game.turn() !== 'w') return false;

    try {
      const move = game.move(moveObj);
      if (move) {
        if (soundEnabled) {
          if (game.isCheckmate()) playCheckmateSound();
          else if (game.isCheck()) playCheckSound();
          else if (move.captured) playCaptureSound();
          else playMoveSound();
        }

        set({
          fen: game.fen(),
          status: game.isCheck() ? 'CHECK DETECTED' : 'ACTIVE',
          moveHistory: game.history({ verbose: true }),
          capturedPieces: {
            w: move.color === 'b' && move.captured ? [...get().capturedPieces.w, move.captured] : get().capturedPieces.w,
            b: move.color === 'w' && move.captured ? [...get().capturedPieces.b, move.captured] : get().capturedPieces.b
          },
          optionSquares: {},
          selectedSquare: null,
          lastMove: { from: move.from, to: move.to },
          isPaused: false,
          needsResume: false,
          drawOfferFeedback: null,
          stats: {
            ...stats,
            moves: stats.moves + 1,
            captures: move.captured ? stats.captures + 1 : stats.captures,
            checks: game.isCheck() ? stats.checks + 1 : stats.checks
          }
        });

        if (game.isGameOver()) {
          const result = detectGameOverResult(game, gameMode);
          const nextRequestId = get().moveRequestId + 1;
          cancelPendingComputerMoves();
          set({
            gameOver: result,
            isPaused: true,
            isComputerThinking: false,
            moveRequestId: nextRequestId,
            status: result.toUpperCase(),
          });
          saveGameToStorage(get());
          submitMatchTelemetry(game.pgn(), result, gameMode, get().passportJwt).then((status) => {
            if (status === 202 || status === 200) {
              set({ status: 'MATCH SECURED: REWARDS SYNCED' });
            }
          });
          return true;
        }

        saveGameToStorage(get());

        if (gameMode === 'ai' && game.turn() === 'b') {
          get()._requestComputerMove();
        }
        return true;
      }
    } catch {
      return false;
    }
    return false;
  },

  resignGame: (playerColor) => {
    const { game, gameMode, passportJwt, gameOver } = get();
    if (gameOver) return;

    const nextRequestId = get().moveRequestId + 1;
    cancelPendingComputerMoves();

    // Against the computer, a forfeit is always the player's (White's) loss,
    // even if the computer is currently thinking.
    const resigningSide = gameMode === 'ai' ? 'w' : (playerColor || game.turn());
    const winner = resigningSide === 'w' ? 'b' : 'w';
    const result = formatGameOverResult({ reason: 'forfeit', winner, gameMode });

    set({
      gameOver: result,
      isPaused: true,
      needsResume: false,
      isComputerThinking: false,
      pendingDrawOffer: null,
      moveRequestId: nextRequestId,
      status: result.toUpperCase(),
    });
    saveGameToStorage(get());

    submitMatchTelemetry(game.pgn(), result, gameMode, passportJwt).then((status) => {
      if (status === 202 || status === 200) {
        set({ status: 'MATCH SECURED: REWARDS SYNCED' });
      }
    });
  },

  offerDraw: () => {
    const { game, gameMode, passportJwt, gameOver, moveHistory, lastDrawOfferMove, pendingDrawOffer } = get();
    if (gameOver || pendingDrawOffer) return { status: 'ignored' };

    const currentFullMove = Math.floor(moveHistory.length / 2);
    if (lastDrawOfferMove !== null && currentFullMove - lastDrawOfferMove < DRAW_OFFER_COOLDOWN_MOVES) {
      return {
        status: 'cooldown',
        movesRemaining: DRAW_OFFER_COOLDOWN_MOVES - (currentFullMove - lastDrawOfferMove),
      };
    }

    if (gameMode === 'ai') {
      // evaluateBoard returns positive when White is ahead, negative when Black (computer) is ahead.
      // Computer accepts only when its own evaluation is about even or worse for it.
      const boardEval = evaluateBoard(game);
      if (boardEval >= DRAW_ACCEPT_THRESHOLD) {
        const nextRequestId = get().moveRequestId + 1;
        cancelPendingComputerMoves();
        const result = formatGameOverResult({ reason: 'agreement', gameMode });
        set({
          gameOver: result,
          isPaused: true,
          needsResume: false,
          isComputerThinking: false,
          moveRequestId: nextRequestId,
          status: result.toUpperCase(),
          drawOfferFeedback: null,
        });
        saveGameToStorage(get());
        submitMatchTelemetry(game.pgn(), result, gameMode, passportJwt).then((status) => {
          if (status === 202 || status === 200) {
            set({ status: 'MATCH SECURED: REWARDS SYNCED' });
          }
        });
        return { status: 'accepted' };
      }

      set({
        lastDrawOfferMove: currentFullMove,
        status: 'DRAW DECLINED',
        drawOfferFeedback: 'Draw declined',
      });
      saveGameToStorage(get());
      return { status: 'declined' };
    }

    // Two-player mode: ask the other player to accept or decline
    const offeringSide = game.turn();
    set({
      pendingDrawOffer: { from: offeringSide, moveNumber: currentFullMove },
      status: 'DRAW OFFERED',
      drawOfferFeedback: null,
    });
    return { status: 'pending', from: offeringSide };
  },

  respondToDrawOffer: (accept) => {
    const { game, gameMode, passportJwt, pendingDrawOffer, gameOver } = get();
    if (!pendingDrawOffer || gameOver) return;

    if (accept) {
      const result = formatGameOverResult({ reason: 'agreement', gameMode });
      set({
        gameOver: result,
        isPaused: true,
        needsResume: false,
        pendingDrawOffer: null,
        status: result.toUpperCase(),
        drawOfferFeedback: null,
      });
      saveGameToStorage(get());
      submitMatchTelemetry(game.pgn(), result, gameMode, passportJwt).then((status) => {
        if (status === 202 || status === 200) {
          set({ status: 'MATCH SECURED: REWARDS SYNCED' });
        }
      });
      return;
    }

    set({
      pendingDrawOffer: null,
      lastDrawOfferMove: pendingDrawOffer.moveNumber,
      status: 'DRAW DECLINED',
      drawOfferFeedback: 'Draw declined',
    });
    saveGameToStorage(get());
  },

  resetGame: () => {
    const nextRequestId = get().moveRequestId + 1;
    cancelPendingComputerMoves();
    const { initialTime, gameMode, difficulty, pieceSet, boardTheme, passportJwt, showHints, soundEnabled, boardOrientation } = get();
    const fresh = createFreshState({
      initialTime,
      gameMode,
      difficulty,
      pieceSet,
      boardTheme,
      passportJwt,
      showHints,
      soundEnabled,
      boardOrientation,
    });
    set({ ...fresh, moveRequestId: nextRequestId });
    saveGameToStorage(get());
  }
}));