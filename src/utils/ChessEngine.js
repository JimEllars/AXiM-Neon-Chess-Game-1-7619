/**
 * A lightweight Minimax-based chess engine for client-side play.
 * This simulates the 'Edge' engine until a real Stockfish WASM worker is connected.
 */
const pieceValues = { p: 10, n: 30, b: 30, r: 50, q: 90, k: 900 };

export const evaluateBoard = (game) => {
  let totalEvaluation = 0;
  const board = game.board();
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const piece = board[i][j];
      if (piece) {
        const value = pieceValues[piece.type] || 0;
        totalEvaluation += piece.color === 'w' ? value : -value;
      }
    }
  }
  return totalEvaluation;
};

const MATE_SCORE = 100000;

const evaluateForSideToMove = (game) => {
  const perspective = game.turn() === 'w' ? 1 : -1;
  return evaluateBoard(game) * perspective;
};

const negamax = (game, depth, alpha, beta) => {
  if (game.isCheckmate()) {
    return -(MATE_SCORE + depth);
  }
  if (game.isDraw()) {
    return 0;
  }
  if (depth === 0) {
    return evaluateForSideToMove(game);
  }

  const moves = game.moves();
  if (moves.length === 0) {
    return game.inCheck() ? -(MATE_SCORE + depth) : 0;
  }

  let bestEval = -Infinity;
  for (const move of moves) {
    game.move(move);
    const evaluation = -negamax(game, depth - 1, -beta, -alpha);
    game.undo();
    if (evaluation > bestEval) {
      bestEval = evaluation;
    }
    if (evaluation > alpha) {
      alpha = evaluation;
    }
    if (alpha >= beta) {
      break;
    }
  }
  return bestEval;
};

export const getBestMove = (game, difficulty = 'normal') => {
  const moves = game.moves();
  if (moves.length === 0) return null;

  // Easy: Random move
  if (difficulty === 'easy') {
    return moves[Math.floor(Math.random() * moves.length)];
  }

  // Normal/Hard: Negamax with alpha-beta pruning
  const depth = difficulty === 'hard' ? 3 : 2;
  let bestMove = moves[0];
  let bestValue = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  for (const move of moves) {
    game.move(move);
    const boardValue = -negamax(game, depth - 1, -beta, -alpha);
    game.undo();
    if (boardValue > bestValue) {
      bestValue = boardValue;
      bestMove = move;
    }
    if (boardValue > alpha) {
      alpha = boardValue;
    }
  }

  return bestMove;
};