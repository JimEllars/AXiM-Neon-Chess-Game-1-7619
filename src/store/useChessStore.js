import { create } from 'zustand';
import { Chess } from 'chess.js';
import { playMoveSound, playCaptureSound, playCheckmateSound, playCheckSound, playTickSound } from '../utils/SynthAudioEngine.js';
import { fetchComputerMove, submitMatchTelemetry } from '../services/engineApi.js';

const DEFAULT_TIME = 600; // 10 minutes

export const useChessStore = create((set, get) => ({
  game: new Chess(),
  fen: 'start',
  status: 'SYSTEM ONLINE',
  gameMode: 'ai',
  boardOrientation: 'white',
  isComputerThinking: false,
  moveHistory: [],
  difficulty: 'normal',
  showHints: true,
  soundEnabled: true,
  pieceSet: 'retro',
  boardTheme: 'neon_grid_cyan',
  passportJwt: null,
  capturedPieces: { w: [], b: [] },
  optionSquares: {},
  selectedSquare: null,
  lastMove: null,
  gameOver: null,
  
  // AXiM Integration
  setPassportJwt: (jwt) => set({ passportJwt: jwt }),
  setBoardTheme: (theme) => set({ boardTheme: theme }),
  
  // Timer State
  initialTime: DEFAULT_TIME,
  timers: { w: DEFAULT_TIME, b: DEFAULT_TIME },
  isPaused: true,
  
  // Stats
  stats: { moves: 0, captures: 0, checks: 0 },

  setInitialTime: (seconds) => {
    set({ initialTime: seconds, timers: { w: seconds, b: seconds }, isPaused: true });
    get().resetGame();
  },

  setGameMode: (mode) => {
    get().resetGame();
    set({ gameMode: mode });
  },

  setPieceSet: (pieceSet) => set({ pieceSet }),
  setSelectedSquare: (square) => set({ selectedSquare: square }),
  setOptionSquares: (squares) => set({ optionSquares: squares }),
  setDifficulty: (level) => set({ difficulty: level }),
  setBoardOrientation: (side) => set({ boardOrientation: side }),
  toggleHints: () => set((state) => ({ showHints: !state.showHints, optionSquares: {}, selectedSquare: null })),
  toggleSound: () => set((state) => ({ soundEnabled: !state.soundEnabled })),

  tickTimers: () => {
    const { game, timers, isPaused, gameOver, gameMode } = get();
    if (isPaused || gameOver) return;

    const turn = game.turn();
    const newTimers = { ...timers, [turn]: Math.max(0, timers[turn] - 1) };
    
    if (newTimers[turn] === 0) {
      const result = turn === 'w' ? 'BLACK WINS BY TIME' : 'WHITE WINS BY TIME';
      set({ gameOver: result });
      submitMatchTelemetry(game.pgn(), result, gameMode, get().passportJwt).then((status) => {
        if (status === 202 || status === 200) {
          set({ status: 'MATCH SECURED: REWARDS SYNCED' });
        }
      });
    }
    
    set({ timers: newTimers });
    if (get().soundEnabled && newTimers[turn] < 10) playTickSound();
  },

  makeMove: async (moveObj) => {
    const { game, isComputerThinking, soundEnabled, stats, gameMode, difficulty } = get();
    if (isComputerThinking || get().gameOver) return false;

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
          stats: {
            ...stats,
            moves: stats.moves + 1,
            captures: move.captured ? stats.captures + 1 : stats.captures,
            checks: game.isCheck() ? stats.checks + 1 : stats.checks
          }
        });

        if (game.isGameOver()) {
          let result = 'DRAW';
          if (game.isCheckmate()) result = 'CHECKMATE';
          set({ gameOver: result });
          submitMatchTelemetry(game.pgn(), result, gameMode, get().passportJwt).then((status) => {
            if (status === 202 || status === 200) {
              set({ status: 'MATCH SECURED: REWARDS SYNCED' });
            }
          });
          return true;
        }

        if (gameMode === 'ai' && game.turn() === 'b') {
          set({ isComputerThinking: true, status: 'CALCULATING' });
          (async () => {
            try {
              const computerMove = await fetchComputerMove(game.fen(), difficulty);
              if (computerMove) {
                set({ isComputerThinking: false });
                get().makeMove(computerMove);
              } else {
                set({ isComputerThinking: false, status: 'SYSTEM ERROR: AI OFFLINE' });
              }
            } catch (error) {
              if (error.message === 'RATE_LIMIT_EXCEEDED') {
                set({ isComputerThinking: false, status: 'SYSTEM OVERLOAD: RATE LIMIT EXCEEDED' });
              } else {
                set({ isComputerThinking: false, status: 'SYSTEM ERROR: AI OFFLINE' });
              }
            }
          })();
        }
        return true;
      }
    } catch (e) { return false; }
    return false;
  },

  resignGame: (playerColor) => {
    const { game, gameMode, passportJwt } = get();
    if (get().gameOver) return;
    const resigningSide = playerColor || game.turn();
    const result = resigningSide === 'w' ? 'BLACK WINS (RESIGNATION)' : 'WHITE WINS (RESIGNATION)';
    set({ gameOver: result, isPaused: true, status: 'MATCH CONCLUDED: RESIGNATION' });
    submitMatchTelemetry(game.pgn(), result, gameMode, passportJwt).then((status) => {
      if (status === 202 || status === 200) {
        set({ status: 'MATCH SECURED: REWARDS SYNCED' });
      }
    });
  },

  offerDraw: () => {
    const { game, gameMode, passportJwt } = get();
    if (get().gameOver) return;
    const result = 'AGREED DRAW';
    set({ gameOver: result, isPaused: true, status: 'MATCH CONCLUDED: AGREED DRAW' });
    submitMatchTelemetry(game.pgn(), result, gameMode, passportJwt).then((status) => {
      if (status === 202 || status === 200) {
        set({ status: 'MATCH SECURED: REWARDS SYNCED' });
      }
    });
  },

  resetGame: () => {
    const { initialTime } = get();
    set({ 
      game: new Chess(), 
      fen: 'start', 
      status: 'SYSTEM ONLINE', 
      isComputerThinking: false,
      moveHistory: [],
      capturedPieces: { w: [], b: [] },
      optionSquares: {},
      selectedSquare: null,
      lastMove: null,
      gameOver: null,
      timers: { w: initialTime, b: initialTime },
      isPaused: true,
      stats: { moves: 0, captures: 0, checks: 0 }
    });
  }
}));