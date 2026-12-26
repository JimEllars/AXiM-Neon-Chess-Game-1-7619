const rawPlayerAccountsFlag =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_PLAYER_ACCOUNTS_ENABLED
    : undefined;

/**
 * Player accounts are disabled unless VITE_PLAYER_ACCOUNTS_ENABLED is exactly "true".
 */
export function isPlayerAccountsEnabled(flagValue = rawPlayerAccountsFlag) {
  return flagValue === 'true';
}

export const PLAYER_ACCOUNTS_ENABLED = isPlayerAccountsEnabled();
