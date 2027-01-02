// Real Multi-Friend Group DM Creator (calls public.create_group_dm RPC directly on Supabase!)
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  BookOpen,
  Check,
  Coffee,
  Gamepad2,
  ImagePlus,
  Music,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { UserStatus } from '../../types/models';
import { useAppStore } from '../../stores/useAppStore';
import { getSupabase } from '../../lib/supabase';
import { updateGroupDmIconRemote, uploadGroupIcon } from '../../lib/supabaseData';
import { Avatar } from '../ui/Avatar';
import { ImageCropModal } from '../ui/ImageCropModal';

export type GroupDmIconKey = 'users' | 'gaming' | 'coffee' | 'music' | 'study' | 'spark';

export interface GroupDmVisualStyle {
  tint: string;
  icon: GroupDmIconKey;
}

export const GROUP_DM_TINTS: readonly { id: string; label: string; hex: string }[] = [
  { id: 'cobalt', label: 'Cobalt', hex: '#4F7DF3' },
  { id: 'amber', label: 'Warm Amber', hex: '#B86538' },
  { id: 'emerald', label: 'Emerald', hex: '#23A559' },
  { id: 'slate', label: 'Slate', hex: '#5D6679' },
  { id: 'crimson', label: 'Crimson', hex: '#C4454D' },
  { id: 'gold', label: 'Ochre', hex: '#B68526' },
];

export const GROUP_DM_ICONS: readonly { id: GroupDmIconKey; label: string }[] = [
  { id: 'users', label: 'Group' },
  { id: 'gaming', label: 'Gaming' },
  { id: 'coffee', label: 'Hangout' },
  { id: 'music', label: 'Music' },
  { id: 'study', label: 'Study' },
  { id: 'spark', label: 'Creative' },
];

export function GroupDmIconGlyph({ icon, size = 18 }: { icon: GroupDmIconKey; size?: number }) {
  if (icon === 'gaming') return <Gamepad2 size={size} strokeWidth={1.75} />;
  if (icon === 'coffee') return <Coffee size={size} strokeWidth={1.75} />;
  if (icon === 'music') return <Music size={size} strokeWidth={1.75} />;
  if (icon === 'study') return <BookOpen size={size} strokeWidth={1.75} />;
  if (icon === 'spark') return <Sparkles size={size} strokeWidth={1.75} />;
  return <Users size={size} strokeWidth={1.75} />;
}

export function readGroupDmStyle(dmId: string, fallbackTint = '#4F7DF3'): GroupDmVisualStyle {
  try {
    const raw = localStorage.getItem(`lc.groupdm.style.${dmId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GroupDmVisualStyle>;
      const validTint = typeof parsed.tint === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.tint)
        ? parsed.tint
        : fallbackTint;
      const validIcon = GROUP_DM_ICONS.some((i) => i.id === parsed.icon)
        ? (parsed.icon as GroupDmIconKey)
        : 'users';
      return { tint: validTint, icon: validIcon };
    }
  } catch {}
  return { tint: fallbackTint, icon: 'users' };
}

export function writeGroupDmStyle(dmId: string, style: GroupDmVisualStyle): void {
  try {
    localStorage.setItem(`lc.groupdm.style.${dmId}`, JSON.stringify(style));
  } catch {}
}

function normalizeVisibleStatus(raw: string | null | undefined): UserStatus {
  if (raw === 'online' || raw === 'idle' || raw === 'dnd') return raw;
  return 'offline';
}

function deriveGroupName(selectedNames: string[]): string {
  const clean = selectedNames.map((n) => n.trim().split(/\s+/)[0]).filter(Boolean);
  if (clean.length === 0) return 'Group Chat';
  if (clean.length === 1) return `${clean[0]} & Friends`.slice(0, 64);
  if (clean.length === 2) return `${clean[0]}, ${clean[1]}`.slice(0, 64);
  return `${clean[0]}, ${clean[1]} +${clean.length - 2}`.slice(0, 64);
}

export default function GroupDmModal({ onClose }: { onClose: () => void }) {
  const allFriends = useAppStore((s) => s.friends);
  const authUserId = useAppStore((s) => s.authUserId);
  const usersById = useAppStore((s) => s.usersById);
  const presenceByUserId = useAppStore((s) => s.presenceByUserId);
  const createLiveDmOrGroup = useAppStore((s) => s.createLiveDmOrGroup);
  const refreshWorkspace = useAppStore((s) => s.refreshWorkspace);
  const addToast = useAppStore((s) => s.addToast);

  const eligibleFriends = useMemo(
    () => allFriends.filter((f) => f.relation === 'online' || f.relation === 'all'),
    [allFriends],
  );

  const [name, setName] = useState('');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tint, setTint] = useState(GROUP_DM_TINTS[0].hex);
  const [icon, setIcon] = useState<GroupDmIconKey>('users');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewUrl, setLogoPreviewUrl] = useState<string | null>(null);
  const [cropSourceFile, setCropSourceFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [avatarsById, setAvatarsById] = useState<Record<string, string | null>>({});
  const inFlightRef = useRef(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (logoPreviewUrl) URL.revokeObjectURL(logoPreviewUrl);
    };
  }, [logoPreviewUrl]);

  const friendIdsKey = useMemo(
    () => eligibleFriends.map((f) => f.user.id).sort().join(','),
    [eligibleFriends],
  );

  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !authUserId || !friendIdsKey) return;
    const ids = friendIdsKey.split(',').filter(Boolean);
    let cancelled = false;
    void sb
      .from('profiles')
      .select('id,avatar_url')
      .in('id', ids)
      .then(({ data, error }) => {
        if (cancelled || error || !data) return;
        const map: Record<string, string | null> = {};
        for (const r of data as Array<{ id: string; avatar_url: string | null }>) {
          map[r.id] = r.avatar_url ?? null;
        }
        setAvatarsById(map);
      });
    return () => {
      cancelled = true;
    };
  }, [authUserId, friendIdsKey]);

  const filteredFriends = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^@/, '');
    if (!q) return eligibleFriends;
    return eligibleFriends.filter(
      ({ user }) =>
        user.displayName.toLowerCase().includes(q) || user.username.toLowerCase().includes(q),
    );
  }, [eligibleFriends, search]);

  const selectedFriends = useMemo(
    () => eligibleFriends.filter((f) => selectedIds.includes(f.user.id)),
    [eligibleFriends, selectedIds],
  );

  const autoDerivedName = useMemo(
    () => deriveGroupName(selectedFriends.map((f) => f.user.displayName)),
    [selectedFriends],
  );

  const toggle = (id: string) => {
    setErrorText(null);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || busy) return;
    if (selectedIds.length === 0) {
      setErrorText('Select at least 1 friend to create a group DM.');
      return;
    }

    inFlightRef.current = true;
    setBusy(true);
    setErrorText(null);
    const finalName = name.trim().slice(0, 64) || autoDerivedName;
    try {
      const id = await createLiveDmOrGroup(finalName, selectedIds, true);
      if (id) {
        writeGroupDmStyle(id, { tint, icon });
        if (logoFile) {
          const uploaded = await uploadGroupIcon(id, logoFile);
          if (uploaded.url) {
            await updateGroupDmIconRemote(id, uploaded.url);
            await refreshWorkspace();
          } else if (uploaded.error) {
            addToast(`Group created, but logo upload failed: ${uploaded.error}`);
          }
        }
        addToast(`Created "${finalName}"`);
        onClose();
      } else {
        setErrorText('Could not create group DM. Check friend privacy settings and try again.');
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Failed to create group DM.');
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  return (
    <>
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-50"
          style={{ backgroundColor: 'rgba(10, 12, 16, 0.62)' }}
        />
        <Dialog.Content
          aria-modal="true"
          onEscapeKeyDown={(e) => {
            if (busy) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (busy) e.preventDefault();
          }}
          className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[51] w-[calc(100vw-32px)] max-w-[460px] max-h-[calc(100vh-48px)] flex flex-col rounded-[12px] p-5 focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-3)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-popover)',
            color: 'var(--text-primary)',
          }}
        >
          <div className="flex items-start justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => logoInputRef.current?.click()}
                  title="Upload group logo"
                  aria-label="Upload group logo"
                  className="lc-press w-12 h-12 rounded-full flex items-center justify-center overflow-hidden text-white cursor-pointer disabled:opacity-50 relative group/logo"
                  style={{
                    backgroundColor: tint,
                    border: '2px solid var(--border-strong)',
                  }}
                >
                  {logoPreviewUrl ? (
                    <img src={logoPreviewUrl} alt="Group logo preview" className="w-full h-full object-cover" />
                  ) : (
                    <GroupDmIconGlyph icon={icon} size={20} />
                  )}
                  <span
                    className="absolute inset-0 flex items-center justify-center opacity-0 group-hover/logo:opacity-100 transition-opacity duration-150"
                    style={{ backgroundColor: 'rgba(0,0,0,0.52)' }}
                  >
                    <ImagePlus size={16} strokeWidth={1.75} className="text-white" />
                  </span>
                </button>
                {logoPreviewUrl && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (logoPreviewUrl) URL.revokeObjectURL(logoPreviewUrl);
                      setLogoPreviewUrl(null);
                      setLogoFile(null);
                    }}
                    aria-label="Remove group logo"
                    className="absolute -top-1 -right-1 w-4.5 h-4.5 rounded-full flex items-center justify-center bg-[#da373c] text-white cursor-pointer"
                    style={{ width: 18, height: 18, border: '1.5px solid var(--surface-3)' }}
                  >
                    <X size={10} strokeWidth={2.5} />
                  </button>
                )}
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) setCropSourceFile(f);
                  }}
                />
              </div>
              <div className="min-w-0">
                <Dialog.Title className="text-[15.5px] font-semibold tracking-[-0.01em] truncate">
                  Create Group DM
                </Dialog.Title>
                <Dialog.Description className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                  Click the circle to upload a logo or invite friends below.
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild disabled={busy}>
              <button
                type="button"
                aria-label="Close"
                className="flex items-center justify-center w-7 h-7 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-40 shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>

          <form onSubmit={(e) => void handleCreate(e)} className="mt-4 flex flex-col gap-3.5 min-h-0 overflow-y-auto lc-scroll pr-0.5">
            {/* Group Name */}
            <label className="block space-y-1.5 text-[12px]">
              <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                Group Name <span style={{ color: 'var(--text-muted)' }}>(optional — auto-derived if blank)</span>
              </span>
              <input
                type="text"
                maxLength={64}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={selectedIds.length > 0 ? autoDerivedName : 'e.g. Friday Squad'}
                disabled={busy}
                className="w-full h-9 px-3 rounded-[8px] text-[13px] disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--surface-1)',
                  border: '1px solid var(--border-default)',
                  color: 'var(--text-primary)',
                }}
              />
            </label>

            {/* Optional Group Icon Tint & Preset Picker */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                Group Icon Style (local)
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2.5 p-2.5 rounded-[9px]" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
                <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Icon tint">
                  {GROUP_DM_TINTS.map((t) => {
                    const active = tint === t.hex;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        aria-label={t.label}
                        disabled={busy}
                        onClick={() => setTint(t.hex)}
                        className="lc-press w-6 h-6 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-50"
                        style={{
                          backgroundColor: t.hex,
                          boxShadow: active ? '0 0 0 2px var(--surface-2), 0 0 0 3.5px var(--text-primary)' : 'none',
                        }}
                      >
                        {active && <Check size={12} strokeWidth={2.5} className="text-white" />}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1" role="radiogroup" aria-label="Icon preset">
                  {GROUP_DM_ICONS.map((preset) => {
                    const active = icon === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        aria-label={preset.label}
                        disabled={busy}
                        onClick={() => setIcon(preset.id)}
                        className="lc-press w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer disabled:opacity-50"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                          color: active ? 'var(--accent)' : 'var(--text-secondary)',
                          border: active ? '1px solid var(--accent)' : '1px solid transparent',
                        }}
                      >
                        <GroupDmIconGlyph icon={preset.id} size={14} />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Selected Friend Chips */}
            {selectedFriends.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedFriends.map(({ user }) => (
                  <button
                    key={user.id}
                    type="button"
                    disabled={busy}
                    onClick={() => toggle(user.id)}
                    className="inline-flex items-center gap-1 pl-2 pr-1.5 h-6 rounded-full text-[11.5px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--accent)',
                    }}
                  >
                    <span className="truncate max-w-[120px]">{user.displayName}</span>
                    <X size={11} strokeWidth={2} />
                  </button>
                ))}
              </div>
            )}

            {/* Eligible Friends Picker */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                <span>Select Friends</span>
                <span className="tabular-nums">{selectedIds.length} selected</span>
              </div>

              {eligibleFriends.length > 0 && (
                <div
                  className="flex items-center gap-2 h-8 px-2.5 rounded-[8px]"
                  style={{
                    backgroundColor: 'var(--surface-1)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  <Search size={13} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} className="shrink-0" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter friends…"
                    aria-label="Filter friends"
                    disabled={busy}
                    className="flex-1 min-w-0 bg-transparent text-[12.5px] focus:outline-none"
                    style={{ color: 'var(--text-primary)' }}
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      aria-label="Clear filter"
                      className="cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              )}

              <div className="max-h-52 overflow-y-auto lc-scroll space-y-1 pr-0.5">
                {eligibleFriends.length === 0 ? (
                  <div
                    className="py-6 px-3 text-center text-[12.5px] rounded-[8px]"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
                  >
                    Add accepted friends first under the Friends tab.
                  </div>
                ) : filteredFriends.length === 0 ? (
                  <div
                    className="py-5 px-3 text-center text-[12.5px] rounded-[8px]"
                    style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
                  >
                    No friends matched &ldquo;{search.trim()}&rdquo;.
                  </div>
                ) : (
                  filteredFriends.map(({ user }) => {
                    const picked = selectedIds.includes(user.id);
                    const pres = presenceByUserId[user.id];
                    const liveStatus = pres ? normalizeVisibleStatus(pres.status) : normalizeVisibleStatus(user.status);
                    const avatarUrl = avatarsById[user.id] ?? usersById[user.id]?.avatarUrl ?? user.avatarUrl ?? null;
                    return (
                      <button
                        key={user.id}
                        type="button"
                        disabled={busy}
                        onClick={() => toggle(user.id)}
                        className="w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[8px] cursor-pointer hover:bg-[var(--surface-4)] disabled:opacity-50"
                        style={{
                          backgroundColor: picked ? 'var(--accent-soft)' : 'var(--surface-2)',
                          border: `1px solid ${picked ? 'var(--accent)' : 'transparent'}`,
                        }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            initials={user.initials}
                            imageUrl={avatarUrl}
                            alt={user.displayName}
                            color={user.avatarColor}
                            size={30}
                            status={liveStatus}
                            ringBg={picked ? 'var(--surface-3)' : 'var(--surface-2)'}
                          />
                          <div className="min-w-0 text-left">
                            <div className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                              {user.displayName}
                            </div>
                            <div className="text-[11px] mono-font truncate" style={{ color: 'var(--text-muted)' }}>
                              @{user.username}
                            </div>
                          </div>
                        </div>
                        <span
                          className="w-5 h-5 rounded-[6px] flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: picked ? 'var(--accent)' : 'transparent',
                            border: `1.5px solid ${picked ? 'var(--accent)' : 'var(--border-strong)'}`,
                            color: 'var(--accent-ink)',
                          }}
                        >
                          {picked && <Check size={12} strokeWidth={2.5} />}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {errorText && (
              <div
                role="alert"
                className="px-3 py-2 rounded-[8px] text-[12px]"
                style={{
                  backgroundColor: 'rgba(218,55,60,0.12)',
                  border: '1px solid rgba(218,55,60,0.32)',
                  color: 'var(--text-primary)',
                }}
              >
                {errorText}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1 shrink-0">
              <Dialog.Close asChild disabled={busy}>
                <button
                  type="button"
                  className="lc-press h-9 px-3.5 rounded-[8px] text-[13px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="submit"
                disabled={busy || selectedIds.length === 0}
                className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {busy ? 'Creating…' : 'Create Group'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
    {cropSourceFile && (
      <ImageCropModal
        file={cropSourceFile}
        shape="circle"
        title="Adjust Group Logo"
        onCancel={() => setCropSourceFile(null)}
        onConfirm={(croppedFile) => {
          setCropSourceFile(null);
          if (logoPreviewUrl) URL.revokeObjectURL(logoPreviewUrl);
          setLogoFile(croppedFile);
          setLogoPreviewUrl(URL.createObjectURL(croppedFile));
        }}
      />
    )}
    </>
  );
}
