import React, { useState } from 'react';
import { useChessStore } from '../store/useChessStore';
import { DRAW_OFFER_COOLDOWN_MOVES } from '../utils/gameState';
import { motion, AnimatePresence } from 'framer-motion';
import NeonTimer from './NeonTimer';
import DifficultySelector from './DifficultySelector';
import PieceSetSelector from './PieceSetSelector';
import GameModeSelector from './GameModeSelector';
import OrientationToggle from './OrientationToggle';
import TimeControlSelector from './TimeControlSelector';
import MoveHistory from './MoveHistory';
import CapturedPieces from './CapturedPieces';
import TacticalDisplay from './TacticalDisplay';
import * as FiIcons from 'react-icons/fi';
import SafeIcon from '../common/SafeIcon';

const { FiZap, FiZapOff, FiRefreshCcw, FiVolume2, FiVolumeX, FiInfo, FiFlag, FiShield, FiPlay } = FiIcons;

const getEngineDescription = (gameMode, difficulty) => {
  if (gameMode !== 'ai') {
    return 'Two-player mode on one screen. White and Black take turns on this device.';
  }
  if (difficulty === 'easy') {
    return 'Browser chess engine on Novice: chooses a legal move at random.';
  }
  if (difficulty === 'hard') {
    return 'Browser chess engine on Overlord: looks 3 half-moves ahead.';
  }
  return 'Browser chess engine on Striker: looks 2 half-moves ahead.';
};

export default function ChessHUD() {
  const { 
    status, resetGame, game, difficulty, moveHistory,
    showHints, toggleHints, soundEnabled, toggleSound,
    capturedPieces, gameMode, resignGame, offerDraw, respondToDrawOffer,
    gameOver, lastDrawOfferMove, pendingDrawOffer, drawOfferFeedback,
    needsResume, resumeGame
  } = useChessStore();

  const [confirmAction, setConfirmAction] = useState(null); // 'forfeit' | 'reset' | null

  const currentFullMove = Math.floor(moveHistory.length / 2);
  const drawCooldownRemaining =
    lastDrawOfferMove !== null
      ? Math.max(0, DRAW_OFFER_COOLDOWN_MOVES - (currentFullMove - lastDrawOfferMove))
      : 0;
  const isDrawOfferDisabled = Boolean(gameOver) || Boolean(pendingDrawOffer) || drawCooldownRemaining > 0;

  const handleForfeitClick = () => {
    if (gameOver) return;
    setConfirmAction('forfeit');
  };

  const handleResetClick = () => {
    if (moveHistory.length > 0 && !gameOver) {
      setConfirmAction('reset');
      return;
    }
    resetGame();
  };

  const handleConfirmAction = () => {
    if (confirmAction === 'forfeit') {
      resignGame();
    } else if (confirmAction === 'reset') {
      resetGame();
    }
    setConfirmAction(null);
  };

  const whiteCapturedLabel = gameMode === 'ai' ? 'Captured by You' : 'Captured by White';
  const blackCapturedLabel = gameMode === 'ai' ? 'Captured by Computer' : 'Captured by Black';
  const respondingPlayer = pendingDrawOffer?.from === 'w' ? 'Black' : 'White';
  const offeringPlayer = pendingDrawOffer?.from === 'w' ? 'White' : 'Black';

  return (
    <div className="w-full max-w-[950px] mx-auto mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 pb-12 px-4">
      
      {/* Left Panel: Primary Controls & Timers */}
      <div className="lg:col-span-8 flex flex-col gap-6">
        
        {/* Timers Row */}
        <div className="grid grid-cols-2 gap-4">
          <NeonTimer color="w" />
          <NeonTimer color="b" />
        </div>

        {/* Status Hub */}
        <div className="relative p-5 sm:p-6 bg-[#0a0a0f] border border-cyan-500/20 rounded-xl overflow-hidden group">
          <div className="absolute top-0 right-0 p-2 opacity-20">
             <SafeIcon icon={FiInfo} className="text-cyan-500" />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[10px] text-cyan-500/60 font-mono uppercase tracking-widest">Match Status</span>
            <motion.h2 
              key={status}
              initial={{ x: -10, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              className={`text-xl sm:text-3xl font-black font-mono italic tracking-tighter uppercase break-words ${
                status.includes('CHECK')
                  ? 'text-rose-500 neon-text-magenta'
                  : status.includes('DECLINED')
                    ? 'text-amber-400'
                    : 'text-cyan-400 neon-text-cyan'
              }`}
            >
              {status}
            </motion.h2>
          </div>

          {drawOfferFeedback && !gameOver && (
            <p className="mt-2 text-xs font-mono text-amber-300" role="status">
              {drawOfferFeedback}. You can offer again in {drawCooldownRemaining} {drawCooldownRemaining === 1 ? 'move' : 'moves'}.
            </p>
          )}

          {needsResume && !gameOver && (
            <div className="mt-3 flex items-center justify-between gap-3 p-3 rounded-lg border border-cyan-500/40 bg-cyan-950/30">
              <span className="text-xs font-mono text-cyan-200">
                Game paused after reload.
              </span>
              <button
                onClick={resumeGame}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500 text-black font-mono text-xs font-bold uppercase tracking-wider hover:bg-cyan-400 transition-colors"
              >
                <SafeIcon icon={FiPlay} className="text-xs" />
                <span>Resume</span>
              </button>
            </div>
          )}

          {pendingDrawOffer && !gameOver && (
            <div className="mt-3 p-3 rounded-lg border border-amber-500/50 bg-amber-950/30 flex flex-wrap items-center justify-between gap-3" role="alert">
              <span className="text-xs font-mono text-amber-200">
                {offeringPlayer} offered a draw. {respondingPlayer}, do you accept?
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => respondToDrawOffer(true)}
                  className="px-3 py-1.5 rounded bg-emerald-500/20 border border-emerald-400 text-emerald-300 font-mono text-[11px] font-bold uppercase hover:bg-emerald-500/30 transition-colors"
                >
                  Accept Draw
                </button>
                <button
                  onClick={() => respondToDrawOffer(false)}
                  className="px-3 py-1.5 rounded bg-rose-500/20 border border-rose-400 text-rose-300 font-mono text-[11px] font-bold uppercase hover:bg-rose-500/30 transition-colors"
                >
                  Decline
                </button>
              </div>
            </div>
          )}

          <div className="mt-4 flex items-center gap-4">
             <div className="flex-1 h-[2px] bg-gradient-to-r from-cyan-500/50 to-transparent" />
             <span className="text-[9px] font-mono text-white/40 uppercase tracking-widest">
               {game.turn() === 'w' ? 'Turn: White' : 'Turn: Black'}
             </span>
          </div>
        </div>

        <TacticalDisplay />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="flex flex-col gap-4">
            <GameModeSelector />
            <TimeControlSelector />
          </div>
          <div className="flex flex-col gap-4">
            {gameMode === 'ai' ? <DifficultySelector /> : <OrientationToggle />}
            <PieceSetSelector />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-2">
            <span className="text-[10px] text-cyan-500/50 uppercase tracking-[0.2em] font-mono">Sensory Interface</span>
            <div className="flex gap-2">
              <button 
                onClick={toggleHints}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 border font-mono text-[10px] transition-all rounded-lg ${
                  showHints ? 'bg-cyan-500/10 border-cyan-500 text-cyan-400' : 'border-white/10 text-white/40'
                }`}
              >
                <SafeIcon icon={showHints ? FiZap : FiZapOff} />
                AUGMENTED HINTS
              </button>
              <button 
                onClick={toggleSound}
                aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
                className={`w-14 flex items-center justify-center border font-mono transition-all rounded-lg ${
                  soundEnabled ? 'bg-cyan-500/10 border-cyan-500 text-cyan-400' : 'border-white/10 text-white/40'
                }`}
              >
                <SafeIcon icon={soundEnabled ? FiVolume2 : FiVolumeX} />
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-[10px] text-cyan-500/50 uppercase tracking-[0.2em] font-mono">Match Actions</span>
            <div className="flex gap-2">
              <button 
                onClick={handleForfeitClick}
                disabled={Boolean(gameOver)}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-rose-950/20 border border-rose-500/40 text-rose-400 font-mono text-[10px] font-bold uppercase tracking-wider hover:bg-rose-900/40 hover:text-rose-200 transition-all rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                title="Forfeit the current match"
              >
                <SafeIcon icon={FiFlag} className="text-xs" />
                <span>FORFEIT</span>
              </button>
              <button 
                onClick={() => offerDraw()}
                disabled={isDrawOfferDisabled}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-amber-950/20 border border-amber-500/40 text-amber-400 font-mono text-[10px] font-bold uppercase tracking-wider hover:bg-amber-900/40 hover:text-amber-200 transition-all rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                title={
                  drawCooldownRemaining > 0
                    ? `Wait ${drawCooldownRemaining} more ${drawCooldownRemaining === 1 ? 'move' : 'moves'} before offering another draw`
                    : 'Offer a draw'
                }
              >
                <SafeIcon icon={FiShield} className="text-xs" />
                <span>DRAW OFFER</span>
              </button>
              <button 
                onClick={handleResetClick}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 bg-cyan-950/30 border border-cyan-500/40 text-cyan-300 font-mono text-[10px] font-bold uppercase tracking-wider hover:bg-cyan-500/20 hover:text-cyan-100 transition-all rounded-lg group"
                title="Restart fresh game"
              >
                <SafeIcon icon={FiRefreshCcw} className="group-hover:rotate-180 transition-transform duration-700 text-xs" />
                <span>RESET</span>
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="bg-black/40 border border-cyan-500/10 p-4 rounded-xl">
            <span className="text-[9px] text-cyan-400/70 font-mono uppercase mb-3 block">{whiteCapturedLabel}</span>
            <CapturedPieces pieces={capturedPieces.b} color="b" />
          </div>
          <div className="bg-black/40 border border-magenta-500/10 p-4 rounded-xl text-right">
            <span className="text-[9px] text-magenta-400/70 font-mono uppercase mb-3 block">{blackCapturedLabel}</span>
            <CapturedPieces pieces={capturedPieces.w} color="w" />
          </div>
        </div>
      </div>

      {/* Right Panel: Move History & Engine Info */}
      <div className="lg:col-span-4 flex flex-col gap-4">
        <div className="flex-1 min-h-[500px]">
          <MoveHistory />
        </div>
        <div className="p-4 bg-[#0a0a0f] border border-white/5 rounded-xl">
          <div className="flex items-center gap-2 mb-3">
             <div className="w-2 h-2 rounded-full bg-cyan-500 animate-pulse shadow-[0_0_10px_rgba(0,240,255,0.8)]" />
             <span className="text-[10px] text-cyan-400 font-mono uppercase tracking-[0.2em]">
               {gameMode === 'ai' ? 'Local Engine' : 'Pass & Play'}
             </span>
          </div>
          <p className="text-[10px] text-white/50 font-mono leading-relaxed">
            {getEngineDescription(gameMode, difficulty)}
          </p>
        </div>
      </div>

      {/* Confirmation Modal for Forfeit / Mid-Game Reset */}
      <AnimatePresence>
        {confirmAction && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
          >
            <motion.div
              initial={{ scale: 0.92, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.92, y: 12 }}
              className="bg-[#0a0a0f] border-2 border-cyan-500/70 p-6 rounded-xl shadow-[0_0_40px_rgba(0,240,255,0.25)] max-w-sm w-full text-center"
            >
              <h3 className="text-lg font-black font-mono text-white uppercase tracking-wider mb-2">
                Are you sure?
              </h3>
              <p className="text-xs font-mono text-white/70 mb-6">
                {confirmAction === 'forfeit'
                  ? gameMode === 'ai'
                    ? 'Forfeiting will end the game as a loss for you.'
                    : 'Forfeiting will end the game and award the win to the other player.'
                  : 'Resetting will clear the current game and start over.'}
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setConfirmAction(null)}
                  className="flex-1 py-2.5 border border-white/20 text-white/80 font-mono text-xs uppercase tracking-wider rounded-lg hover:bg-white/10 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleConfirmAction}
                  className={`flex-1 py-2.5 font-mono text-xs font-bold uppercase tracking-wider rounded-lg transition-colors ${
                    confirmAction === 'forfeit'
                      ? 'bg-rose-600 text-white hover:bg-rose-500'
                      : 'bg-cyan-500 text-black hover:bg-cyan-400'
                  }`}
                >
                  {confirmAction === 'forfeit' ? 'Forfeit' : 'Reset'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}