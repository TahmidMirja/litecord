// Pure LFG (Looking For Group) concurrency & slash-command parser helpers.

export type LfgStatus = 'open' | 'full' | 'closed' | 'expired';

export interface LfgLobbyLike {
  slotsTotal: number;
  memberIds: string[];
  status: LfgStatus;
  expiresAtIso: string;
}

export function computeEffectiveLfgStatus(lobby: LfgLobbyLike, nowMs = Date.now()): LfgStatus {
  if (lobby.status === 'closed') return 'closed';
  const exp = new Date(lobby.expiresAtIso).getTime();
  if (Number.isFinite(exp) && exp <= nowMs) return 'expired';
  if (lobby.memberIds.length >= lobby.slotsTotal) return 'full';
  return 'open';
}

export function canUserJoinLfg(lobby: LfgLobbyLike, userId: string, nowMs = Date.now()): boolean {
  if (!userId) return false;
  if (lobby.memberIds.includes(userId)) return false;
  return computeEffectiveLfgStatus(lobby, nowMs) === 'open';
}

export interface ParsedLfgSlash {
  game: string;
  modeRank: string;
  slotsTotal: number;
  note: string;
}

/** Parses `/lfg Valorant | Ascendant 5-stack | 5 | Need smokes` cleanly. */
export function parseLfgSlashCommand(input: string): ParsedLfgSlash | null {
  const trimmed = input.trim();
  if (!trimmed.toLowerCase().startsWith('/lfg')) return null;
  const rest = trimmed.slice(4).trim();
  if (!rest) return { game: '', modeRank: '', slotsTotal: 5, note: '' };
  const parts = rest.split('|').map((s) => s.trim());
  const slotsParsed = Number.parseInt(parts[2] ?? '5', 10);
  return {
    game: (parts[0] ?? '').slice(0, 80),
    modeRank: (parts[1] ?? '').slice(0, 60),
    slotsTotal: Number.isFinite(slotsParsed) ? Math.max(2, Math.min(32, slotsParsed)) : 5,
    note: (parts[3] ?? '').slice(0, 280),
  };
}
