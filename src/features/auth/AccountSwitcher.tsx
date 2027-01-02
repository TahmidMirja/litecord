// Multi-account switcher storing ONLY non-sensitive display metadata (NEVER passwords or tokens!)
import { useEffect, useState } from 'react';
import { ArrowLeftRight, Loader2, Trash2, UserPlus } from 'lucide-react';
import { signOutUser } from '../../lib/supabase';
import { clearLocalCaches } from '../../lib/tauri';

const STORAGE_KEY = 'litecord:saved_accounts:v1';

export interface SavedAccountMeta {
  userId: string;
  email: string;
  displayName: string;
  username: string;
  avatarUrl?: string | null;
  lastUsedAt?: number;
}

export interface AccountSwitcherProps {
  currentAccount?: SavedAccountMeta | null;
  onSwitchAccount?: (account: SavedAccountMeta) => void | Promise<void>;
  onAddAccount?: () => void | Promise<void>;
  onSignedOut?: (prefillEmail?: string) => void;
}

function sanitizeAvatarUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed) || /^data:image\/(png|jpe?g|webp|gif);/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function sanitizeMeta(raw: unknown): SavedAccountMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const userId = typeof r.userId === 'string' ? r.userId.trim() : '';
  const email = typeof r.email === 'string' ? r.email.trim() : '';
  const displayName = typeof r.displayName === 'string' ? r.displayName.trim() : '';
  const username = typeof r.username === 'string' ? r.username.trim().replace(/^@/, '') : '';
  if (!userId || !email) return null;
  return {
    userId,
    email,
    displayName: displayName || username || email,
    username,
    avatarUrl: sanitizeAvatarUrl(typeof r.avatarUrl === 'string' ? r.avatarUrl : null),
    lastUsedAt: typeof r.lastUsedAt === 'number' && Number.isFinite(r.lastUsedAt) ? r.lastUsedAt : 0,
  };
}

export function loadSavedAccounts(): SavedAccountMeta[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeMeta)
      .filter((x): x is SavedAccountMeta => x !== null)
      .sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0));
  } catch {
    return [];
  }
}

function persistAccounts(list: SavedAccountMeta[]) {
  try {
    const clean = list.map((a) => ({
      userId: a.userId,
      email: a.email,
      displayName: a.displayName,
      username: a.username,
      avatarUrl: sanitizeAvatarUrl(a.avatarUrl),
      lastUsedAt: a.lastUsedAt ?? Date.now(),
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean.slice(0, 8)));
  } catch {
    // Ignore storage quota errors
  }
}

export function upsertSavedAccount(account: SavedAccountMeta): SavedAccountMeta[] {
  const clean = sanitizeMeta({ ...account, lastUsedAt: account.lastUsedAt ?? Date.now() });
  if (!clean) return loadSavedAccounts();
  const next = [clean, ...loadSavedAccounts().filter((a) => a.userId !== clean.userId)];
  persistAccounts(next);
  return next;
}

export function removeSavedAccount(userId: string): SavedAccountMeta[] {
  const next = loadSavedAccounts().filter((a) => a.userId !== userId);
  persistAccounts(next);
  return next;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function AccountSwitcher({
  currentAccount = null,
  onSwitchAccount,
  onAddAccount,
  onSignedOut,
}: AccountSwitcherProps) {
  const [accounts, setAccounts] = useState<SavedAccountMeta[]>(() => loadSavedAccounts());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (currentAccount?.userId && currentAccount?.email) {
      setAccounts(upsertSavedAccount(currentAccount));
    } else {
      setAccounts(loadSavedAccounts());
    }
  }, [currentAccount?.userId, currentAccount?.email, currentAccount?.displayName, currentAccount?.username, currentAccount?.avatarUrl]);

  const handleSwitch = async (account: SavedAccountMeta) => {
    if (busyId) return;
    setBusyId(account.userId);
    setError(null);
    try {
      if (onSwitchAccount) {
        await onSwitchAccount(account);
      } else {
        await clearLocalCaches().catch(() => {});
        await signOutUser();
        onSignedOut?.(account.email);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not switch accounts.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddAccount = async () => {
    if (busyId) return;
    setBusyId('__add__');
    setError(null);
    try {
      if (onAddAccount) {
        await onAddAccount();
      } else {
        await clearLocalCaches().catch(() => {});
        await signOutUser();
        onSignedOut?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign out to add another account.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = (userId: string) => {
    setAccounts(removeSavedAccount(userId));
  };

  return (
    <section
      className="rounded-[12px] p-4 space-y-3"
      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Accounts on This PC
          </h3>
          <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            Only profile metadata is remembered locally — passwords are never stored. Your current session stays safe until you finish signing into another account.
          </p>
        </div>
        <button
          type="button"
          disabled={busyId !== null}
          onClick={() => void handleAddAccount()}
          className="lc-press h-8 px-3 rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          style={{
            backgroundColor: 'var(--surface-3)',
            color: 'var(--text-primary)',
            border: '1px solid var(--border-default)',
          }}
        >
          {busyId === '__add__' ? <Loader2 size={13} className="animate-spin" /> : <UserPlus size={13} />}
          <span>Use another account</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="px-3 py-2 rounded-[8px] text-[12px]"
          style={{
            backgroundColor: 'rgba(217,79,79,0.12)',
            border: '1px solid rgba(217,79,79,0.32)',
            color: '#F28B8B',
          }}
        >
          {error}
        </div>
      )}

      {accounts.length === 0 ? (
        <div
          className="px-3 py-3 rounded-[8px] text-[12px]"
          style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}
        >
          No saved accounts on this device yet.
        </div>
      ) : (
        <ul className="space-y-2">
          {accounts.map((acc) => {
            const isCurrent = currentAccount?.userId === acc.userId;
            return (
              <li
                key={acc.userId}
                className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-[8px]"
                style={{
                  backgroundColor: 'var(--surface-1)',
                  border: `1px solid ${isCurrent ? 'rgba(79,125,243,0.4)' : 'var(--border-subtle)'}`,
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {acc.avatarUrl ? (
                    <img
                      src={acc.avatarUrl}
                      alt={acc.displayName}
                      className="w-8 h-8 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      {getInitials(acc.displayName)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                        {acc.displayName}
                      </span>
                      {isCurrent && (
                        <span
                          className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold shrink-0"
                          style={{ backgroundColor: 'rgba(59,165,93,0.16)', color: '#7AD498' }}
                        >
                          Active
                        </span>
                      )}
                    </div>
                    <div className="text-[11.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {acc.username ? `@${acc.username} · ` : ''}
                      {acc.email}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!isCurrent && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleSwitch(acc)}
                      className="lc-press h-8 px-2.5 rounded-[6px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent)',
                        border: '1px solid rgba(79,125,243,0.3)',
                      }}
                    >
                      {busyId === acc.userId ? <Loader2 size={12} className="animate-spin" /> : <ArrowLeftRight size={12} />}
                      <span>Switch</span>
                    </button>
                  )}
                  {!isCurrent && (
                    <button
                      type="button"
                      onClick={() => handleRemove(acc.userId)}
                      aria-label={`Remove ${acc.displayName} from saved accounts`}
                      className="w-8 h-8 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-3)] cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default AccountSwitcher;
