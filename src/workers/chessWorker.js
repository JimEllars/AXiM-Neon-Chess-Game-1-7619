import { Chess } from 'chess.js';
import { getBestMove } from '../utils/ChessEngine.js';

self.onmessage = (event) => {
  const { id, fen, difficulty = 'normal' } = event.data || {};
  try {
    const game = new Chess(fen);
    const bestMove = getBestMove(game, difficulty);
    self.postMessage({ id, bestMove });
  } catch (error) {
    self.postMessage({ id, error: error?.message || 'Engine calculation failed' });
  }
};
