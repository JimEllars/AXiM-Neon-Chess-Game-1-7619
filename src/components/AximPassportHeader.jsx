import React, { useEffect, useState } from 'react';
import { passportClient } from '../services/passportClient';
import { coreGamingClient } from '../services/coreGamingClient';
import { useChessStore } from '../store/useChessStore';
import { PLAYER_ACCOUNTS_ENABLED } from '../config/featureFlags';
import * as FiIcons from 'react-icons/fi';
import SafeIcon from '../common/SafeIcon';

const { FiUser, FiLogIn, FiLogOut, FiAward, FiDollarSign, FiInfo, FiAlertTriangle, FiExternalLink } = FiIcons;

export default function AximPassportHeader({ accountsEnabled = PLAYER_ACCOUNTS_ENABLED }) {
  const [authState, setAuthState] = useState(() =>
    accountsEnabled
      ? passportClient.getState()
      : { isAuthenticated: false, isGuest: true, token: null, user: null }
  );
  const [profile, setProfile] = useState(null);
  const [showClosedLoopTooltip, setShowClosedLoopTooltip] = useState(false);
  const { setPassportJwt, setPieceSet, setBoardTheme } = useChessStore();

  useEffect(() => {
    const unsubProfile = coreGamingClient.subscribe((prof) => {
      setProfile(prof);
      const currentState = useChessStore.getState();
      if (prof?.equipped?.piece_set && !currentState.needsResume) {
        setPieceSet(prof.equipped.piece_set);
      }
      if (prof?.equipped?.board_theme) {
        setBoardTheme(prof.equipped.board_theme);
      }
    });

    if (!accountsEnabled) {
      setPassportJwt(null);
      coreGamingClient.fetchProfile();
      return () => {
        unsubProfile();
      };
    }

    const unsubAuth = passportClient.subscribe((state) => {
      setAuthState(state);
      setPassportJwt(state.token);
      coreGamingClient.fetchProfile();
    });

    coreGamingClient.fetchProfile();

    return () => {
      unsubAuth();
      unsubProfile();
    };
  }, [accountsEnabled, setPassportJwt, setPieceSet, setBoardTheme]);

  const handleLogin = () => {
    passportClient.login();
  };

  const handleLogout = () => {
    passportClient.logout();
    coreGamingClient.fetchProfile();
  };

  if (!accountsEnabled) {
    return (
      <div className="w-full max-w-[950px] mx-auto px-4 mb-6 z-20">
        <div className="bg-[#0b0e17]/80 backdrop-blur-md border border-cyan-500/30 rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-4 shadow-[0_0_25px_rgba(0,240,255,0.15)]">
          {/* Left: Guest Badge */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-950/60 border border-cyan-500/40 flex items-center justify-center text-cyan-400 shadow-[0_0_10px_rgba(0,240,255,0.3)]">
              <SafeIcon icon={FiUser} className="text-lg" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-xs sm:text-sm text-cyan-200 uppercase tracking-wider">
                  Casual Guest
                </span>
                <span className="text-[9px] font-mono px-2 py-0.5 rounded uppercase font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  Guest Mode
                </span>
              </div>
              <p className="text-[10px] font-mono text-cyan-500/60">
                Playing locally — styles saved on this device
              </p>
            </div>
          </div>

          {/* Right: Link back to AXiM Games Hub */}
          <div className="flex items-center gap-2">
            <a
              href="https://axim.us.com/games"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 font-mono text-[11px] font-semibold uppercase tracking-wider transition-all"
            >
              <span>AXiM Games</span>
              <SafeIcon icon={FiExternalLink} className="text-xs" />
            </a>
          </div>
        </div>
      </div>
    );
  }

  const hasBalances = authState.isAuthenticated && !profile?.error && profile?.credits != null;
  const paidCredits = hasBalances ? profile.credits.paid_credits : null;
  const earnedPoints = hasBalances ? profile.credits.earned_points : null;

  return (
    <div className="w-full max-w-[950px] mx-auto px-4 mb-6 z-20">
      <div className="bg-[#0b0e17]/80 backdrop-blur-md border border-cyan-500/30 rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-4 shadow-[0_0_25px_rgba(0,240,255,0.15)]">
        
        {/* Left: Player Identity / Guest Badge */}
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-950/60 border border-cyan-500/40 flex items-center justify-center text-cyan-400 shadow-[0_0_10px_rgba(0,240,255,0.3)]">
            <SafeIcon icon={FiUser} className="text-lg" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-xs sm:text-sm text-cyan-200 uppercase tracking-wider">
                {authState.isAuthenticated ? authState.user?.username || 'Verified Player' : 'Casual Guest'}
              </span>
              <span className={`text-[9px] font-mono px-2 py-0.5 rounded uppercase font-semibold ${
                authState.isAuthenticated 
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' 
                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
              }`}>
                {authState.isAuthenticated ? 'Passport Verified' : 'Guest Mode'}
              </span>
            </div>
            <p className="text-[10px] font-mono text-cyan-500/60">
              {authState.isAuthenticated 
                ? (authState.user?.wallet ? `ID: ${authState.user.wallet.slice(0, 6)}...${authState.user.wallet.slice(-4)}` : 'AXiM Core Linked')
                : 'Sign in to earn AXiM Credits & equip loadout'}
            </p>
          </div>
        </div>

        {/* Center: Unified Balance Header (only shown when authenticated & loaded) */}
        {authState.isAuthenticated && (
          profile?.error ? (
            <div
              role="alert"
              className="flex items-center gap-2 bg-rose-950/40 px-3 py-2 rounded-xl border border-rose-500/40 text-rose-300 font-mono text-[11px]"
            >
              <SafeIcon icon={FiAlertTriangle} className="text-xs shrink-0" />
              <span>{profile.error}</span>
              <button
                onClick={() => coreGamingClient.fetchProfile()}
                className="ml-2 px-2 py-0.5 rounded border border-rose-400/40 hover:bg-rose-500/20 text-[10px] uppercase"
              >
                Retry
              </button>
            </div>
          ) : hasBalances ? (
            <div className="flex items-center gap-3 sm:gap-6 bg-black/40 px-3 py-2 rounded-xl border border-white/5">
              {/* Earned Points */}
              <div className="flex items-center gap-2 relative">
                <div className="w-7 h-7 rounded-lg bg-magenta-950/50 border border-magenta-500/40 flex items-center justify-center text-magenta-400">
                  <SafeIcon icon={FiAward} className="text-xs" />
                </div>
                <div>
                  <div className="flex items-center gap-1">
                    <span className="text-[9px] font-mono uppercase text-magenta-400/80 tracking-wider">Earned Points</span>
                    <button 
                      onClick={() => setShowClosedLoopTooltip(!showClosedLoopTooltip)}
                      onMouseEnter={() => setShowClosedLoopTooltip(true)}
                      onMouseLeave={() => setShowClosedLoopTooltip(false)}
                      className="text-white/40 hover:text-white"
                      title="Policy Details"
                    >
                      <SafeIcon icon={FiInfo} className="text-[10px]" />
                    </button>
                  </div>
                  <span className="text-xs sm:text-sm font-mono font-bold text-magenta-300">
                    {earnedPoints.toLocaleString()} <span className="text-[9px] text-magenta-500/70">PTS</span>
                  </span>
                </div>

                {/* Closed Loop Notice Popup */}
                {showClosedLoopTooltip && (
                  <div className="absolute top-12 left-0 w-64 p-2.5 bg-[#0e121d] border border-magenta-500/40 rounded-lg shadow-2xl z-50 text-[10px] font-mono text-gray-300 leading-snug">
                    <span className="text-magenta-400 font-bold block mb-1">Closed-Loop Policy:</span>
                    Earned Points are non-transferable and redeemable only for in-game & cosmetic shop unlocks. No cash-out.
                  </div>
                )}
              </div>

              <div className="h-6 w-[1px] bg-white/10" />

              {/* Paid Credits */}
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-cyan-950/50 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
                  <SafeIcon icon={FiDollarSign} className="text-xs" />
                </div>
                <div>
                  <span className="text-[9px] font-mono uppercase text-cyan-400/80 tracking-wider block">Paid Credits</span>
                  <span className="text-xs sm:text-sm font-mono font-bold text-cyan-300">
                    {paidCredits.toLocaleString()} <span className="text-[9px] text-cyan-500/70">CR</span>
                  </span>
                </div>
              </div>
            </div>
          ) : null
        )}

        {/* Right: Auth CTA Buttons */}
        <div className="flex items-center gap-2">
          <a
            href="https://axim.us.com/games"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-200 font-mono text-[11px] font-medium transition-all"
          >
            <span>AXiM Games</span>
            <SafeIcon icon={FiExternalLink} className="text-xs" />
          </a>
          {authState.isAuthenticated ? (
            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 font-mono text-[11px] font-medium transition-all"
            >
              <SafeIcon icon={FiLogOut} className="text-xs" />
              <span>Sign Out</span>
            </button>
          ) : (
            <button
              onClick={handleLogin}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl border border-cyan-400 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 font-mono text-xs font-bold tracking-wider uppercase transition-all shadow-[0_0_15px_rgba(0,240,255,0.3)] animate-pulse"
            >
              <SafeIcon icon={FiLogIn} className="text-xs" />
              <span>Connect Passport</span>
            </button>
          )}
        </div>

      </div>
    </div>
  );
}
