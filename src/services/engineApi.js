import { Chess } from 'chess.js';
import { getBestMove } from '../utils/ChessEngine.js';

const BASE_URL =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) ||
  '/games/neon-chess/';

const apiUrl = (path) => `${BASE_URL}api/v1/chess/${path}`;

let engineWorker = null;
let workerUnavailable = false;
let nextRequestId = 1;
const pendingRequests = new Map();

const rejectAllPending = (error) => {
  for (const { reject } of pendingRequests.values()) {
    reject(error);
  }
  pendingRequests.clear();
};

const resetWorker = () => {
  if (engineWorker) {
    try {
      engineWorker.terminate();
    } catch {
      // ignore terminate errors
    }
    engineWorker = null;
  }
};

const getOrCreateWorker = () => {
  if (workerUnavailable || typeof Worker === 'undefined') {
    return null;
  }
  if (engineWorker) {
    return engineWorker;
  }

  try {
    const worker = new Worker(new URL('../workers/chessWorker.js', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event) => {
      const { id, bestMove, error } = event.data || {};
      const pending = pendingRequests.get(id);
      if (!pending) return;
      pendingRequests.delete(id);
      if (error) {
        pending.reject(new Error(error));
      } else {
        pending.resolve(bestMove ?? null);
      }
    };

    worker.onerror = (event) => {
      const err = new Error(event?.message || 'Chess worker error');
      workerUnavailable = true;
      resetWorker();
      rejectAllPending(err);
    };

    engineWorker = worker;
    return engineWorker;
  } catch (error) {
    workerUnavailable = true;
    return null;
  }
};

const runOnMainThread = (fen, difficulty = 'normal') => {
  try {
    return getBestMove(new Chess(fen), difficulty);
  } catch (fallbackError) {
    console.error('[LOCAL ENGINE] Error calculating computer move:', fallbackError);
    return null;
  }
};

export const cancelPendingComputerMoves = () => {
  if (pendingRequests.size > 0) {
    for (const { resolve } of pendingRequests.values()) {
      resolve(null);
    }
    pendingRequests.clear();
  }
};

export const fetchComputerMove = async (fen, difficulty = 'normal') => {
  const worker = getOrCreateWorker();
  if (!worker) {
    return runOnMainThread(fen, difficulty);
  }

  try {
    const id = nextRequestId++;
    return await new Promise((resolve, reject) => {
      pendingRequests.set(id, { resolve, reject });
      try {
        worker.postMessage({ id, fen, difficulty });
      } catch (postError) {
        pendingRequests.delete(id);
        reject(postError);
      }
    });
  } catch (error) {
    console.error('[LOCAL WORKER] Falling back to main thread engine:', error);
    return runOnMainThread(fen, difficulty);
  }
};

export const submitMatchTelemetry = async (pgn, result, matchType = 'pve_free', passportJwt = null) => {
  if (!passportJwt) {
    return null;
  }

  console.log(`[EDGE GATEWAY] Submitting Match: ${result}`);

  try {
    const response = await fetch(apiUrl('submit-match'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${passportJwt}`
      },
      body: JSON.stringify({
        pgn_string: pgn,
        result,
        match_type: matchType
      })
    });
    return response.status;
  } catch (error) {
    console.error('[EDGE GATEWAY] Error submitting match telemetry:', error);
    return null;
  }
};
