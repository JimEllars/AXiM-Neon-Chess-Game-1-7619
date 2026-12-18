import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { getBestMove } from '../src/utils/ChessEngine.js';

for (const difficulty of ['normal', 'hard']) {
  test(`captures free queen as Black (${difficulty})`, () => {
    const game = new Chess('4k3/2n5/8/3Q4/8/8/8/4K3 b - - 0 1');
    assert.equal(getBestMove(game, difficulty), 'Nxd5');
  });

  test(`captures rook with check as Black (${difficulty})`, () => {
    const game = new Chess('4k3/8/8/8/8/8/4r3/4R1K1 b - - 0 1');
    assert.equal(getBestMove(game, difficulty), 'Rxe1+');
  });

  test(`delivers back-rank mate in one as Black (${difficulty})`, () => {
    const game = new Chess('r5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1');
    assert.equal(getBestMove(game, difficulty), 'Ra1#');
  });

  test(`captures free rook as White (${difficulty})`, () => {
    const game = new Chess('4k3/8/8/8/8/8/6r1/4K1Q1 w - - 0 1');
    assert.equal(getBestMove(game, difficulty), 'Qxg2');
  });

  test(`returns null on checkmated position (${difficulty})`, () => {
    const game = new Chess('r5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1');
    game.move('Ra1#');
    assert.equal(game.isCheckmate(), true);
    assert.equal(getBestMove(game, difficulty), null);
  });

  test(`returns null on stalemate position (${difficulty})`, () => {
    const game = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    assert.equal(game.isStalemate(), true);
    assert.equal(getBestMove(game, difficulty), null);
  });
}

test('easy difficulty returns a legal SAN move from game.moves()', () => {
  const game = new Chess('4k3/2n5/8/3Q4/8/8/8/4K3 b - - 0 1');
  const legalMoves = game.moves();
  const move = getBestMove(game, 'easy');
  assert.ok(legalMoves.includes(move), `Expected ${move} to be in legal moves`);
});
