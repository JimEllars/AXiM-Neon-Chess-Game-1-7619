export function canControlPiece({ piece, game, gameMode }) {
  if (!piece || !game) return false;
  if (gameMode === 'ai') {
    return piece.color === 'w' && game.turn() === 'w';
  }
  return piece.color === game.turn();
}

export function computeOptionSquares(game, square) {
  const moves = game.moves({ square, verbose: true });
  const newSquares = {};
  const originPiece = game.get(square);
  moves.forEach((move) => {
    const targetPiece = game.get(move.to);
    newSquares[move.to] = {
      background:
        targetPiece && originPiece && targetPiece.color !== originPiece.color
          ? 'radial-gradient(circle, rgba(255, 0, 127, 0.6) 25%, transparent 25%)'
          : 'radial-gradient(circle, rgba(0, 240, 255, 0.4) 25%, transparent 25%)',
      borderRadius: '50%',
    };
  });
  return newSquares;
}

export function isPromotionMove(game, from, to) {
  const piece = game.get(from);
  if (!piece || piece.type !== 'p') return false;
  const isWhitePromotion = piece.color === 'w' && from[1] === '7' && to[1] === '8';
  const isBlackPromotion = piece.color === 'b' && from[1] === '2' && to[1] === '1';
  return isWhitePromotion || isBlackPromotion;
}

/**
 * Pure tap-to-move state transition.
 * Note: `showHints` intentionally does NOT gate tap-to-move — hints only control dot rendering.
 */
export function resolveSquareTap({
  square,
  selectedSquare,
  game,
  gameMode,
  isBoardLocked,
  pendingPromotion,
}) {
  if (isBoardLocked || pendingPromotion) {
    return { action: 'ignore' };
  }

  const piece = game.get(square);
  const isPlayersTurn = canControlPiece({ piece, game, gameMode });

  if (selectedSquare === square) {
    return { action: 'clear' };
  }

  if (selectedSquare) {
    const moves = game.moves({ square: selectedSquare, verbose: true });
    const isValidMove = moves.some((m) => m.to === square);

    if (isValidMove) {
      if (isPromotionMove(game, selectedSquare, square)) {
        return { action: 'promote', from: selectedSquare, to: square };
      }
      return { action: 'move', from: selectedSquare, to: square };
    }

    if (isPlayersTurn) {
      return {
        action: 'select',
        square,
        optionSquares: computeOptionSquares(game, square),
      };
    }
  }

  if (isPlayersTurn) {
    return {
      action: 'select',
      square,
      optionSquares: computeOptionSquares(game, square),
    };
  }

  return { action: 'clear' };
}
