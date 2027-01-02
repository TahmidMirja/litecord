// Group DM Settings Modal: rename, icon style (local), add/remove members (owner RLS),
// member list with real avatars & live status, local mute toggle, and accessible Leave Group confirmation.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  BellOff,
  Check,
  Crown,
  ImagePlus,
  Loader2,
  LogOut,
  Search,
  Trash2,
  Upload,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import type { AvatarFrame } from '../../config/brand';
import type { DmItem, UserStatus } from '../../types/models';
import { useAppStore } from '../../stores/useAppStore';
import { getSupabase } from '../../lib/supabase';
import { isUuid, updateGroupDmIconRemote, uploadGroupIcon } from '../../lib/supabaseData';
import { Avatar } from '../ui/Avatar';
import { ImageCropModal } from '../ui/ImageCropModal';
import { ConfirmDialog, LcSwitch } from '../ui/primitives';
import {
  GROUP_DM_ICONS,
  GROUP_DM_TINTS,
  GroupDmIconGlyph,
  readGroupDmStyle,
  writeGroupDmStyle,
  type GroupDmIconKey,
} from './GroupDmModal';

export interface GroupDmSettingsModalProps {
  open: boolean;
  dm: DmItem;
  onClose: () => void;
}

interface HydratedMember {
  id: string;
  username: string;
  displayName: string;
  initials: string;
  avatarUrl: string | null;
  avatarFrame: AvatarFrame;
  preferredStatus: UserStatus;
  customStatus?: string;
}

function normalizeVisibleStatus(raw: string | null | undefined): UserStatus {
  if (raw === 'online' || raw === 'idle' || raw === 'dnd') return raw;
  return 'offline';
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function readLocalMuted(dmId: string): boolean {
  try {
    return localStorage.getItem(`lc.groupdm.muted.${dmId}`) === 'true';
  } catch {
    return false;
  }
}

function writeLocalMuted(dmId: string, muted: boolean): void {
  try {
    localStorage.setItem(`lc.groupdm.muted.${dmId}`, String(muted));
  } catch {}
}

export function GroupDmSettingsModal({ open, dm, onClose }: GroupDmSettingsModalProps) {
  const authUserId = useAppStore((s) => s.authUserId);
  const friends = useAppStore((s) => s.friends);
  const usersById = useAppStore((s) => s.usersById);
  const presenceByUserId = useAppStore((s) => s.presenceByUserId);
  const remoteProfile = useAppStore((s) => s.remoteProfile);
  const renameGroupDm = useAppStore((s) => s.renameGroupDm);
  const leaveGroupDm = useAppStore((s) => s.leaveGroupDm);
  const refreshWorkspace = useAppStore((s) => s.refreshWorkspace);
  const selectDm = useAppStore((s) => s.selectDm);
  const setProfilePopoverUserId = useAppStore((s) => s.setProfilePopoverUserId);
  const addToast = useAppStore((s) => s.addToast);

  const [nameInput, setNameInput] = useState(dm.name);
  const [renameBusy, setRenameBusy] = useState(false);
  const [memberIds, setMemberIds] = useState<string[]>(dm.memberIds ?? []);
  const [hydratedMembers, setHydratedMembers] = useState<Record<string, HydratedMember>>({});
  const [friendSearch, setFriendSearch] = useState('');
  const [memberBusyId, setMemberBusyId] = useState<string | null>(null);
  const [muted, setMuted] = useState(() => readLocalMuted(dm.id));
  const [style, setStyle] = useState(() => readGroupDmStyle(dm.id, dm.avatarColor));
  const [iconUrl, setIconUrl] = useState<string | null>(dm.avatarUrl ?? null);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [cropTarget, setCropTarget] = useState<{ file: File; kind: 'group-icon' } | null>(null);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [removeConfirmTarget, setRemoveConfirmTarget] = useState<{ id: string; name: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const renameInFlightRef = useRef(false);
  const memberInFlightRef = useRef(false);
  const iconInputRef = useRef<HTMLInputElement | null>(null);

  const isOwner = Boolean(authUserId && dm.ownerId && authUserId === dm.ownerId);

  // Reset modal transient state only when opening or switching to a different group DM.
  useEffect(() => {
    if (!open) return;
    setNameInput(dm.name);
    setMemberIds(dm.memberIds ?? []);
    setMuted(readLocalMuted(dm.id));
    setStyle(readGroupDmStyle(dm.id, dm.avatarColor));
    setIconUrl(dm.avatarUrl ?? null);
    setFriendSearch('');
    setNotice(null);
    setCropTarget(null);
    setLeaveConfirmOpen(false);
    setRemoveConfirmTarget(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, dm.id]);

  // Keep icon synced if realtime updates dm.avatarUrl while open.
  useEffect(() => {
    if (!open) return;
    setIconUrl(dm.avatarUrl ?? null);
  }, [open, dm.avatarUrl]);

  // Keep member list in sync if realtime updates dm.memberIds while open.
  useEffect(() => {
    if (!open || !dm.memberIds) return;
    setMemberIds(dm.memberIds);
  }, [open, dm.memberIds]);

  // Fetch authoritative member list from public.channel_members when open.
  useEffect(() => {
    if (!open || !authUserId || !isUuid(dm.id)) return;
    const sb = getSupabase();
    if (!sb) return;

    let cancelled = false;
    void sb
      .from('channel_members')
      .select('user_id')
      .eq('channel_id', dm.id)
      .then(({ data, error }) => {
        if (cancelled || error || !data) return;
        setMemberIds((data as Array<{ user_id: string }>).map((r) => r.user_id));
      });

    return () => {
      cancelled = true;
    };
  }, [open, authUserId, dm.id]);

  // Hydrate avatars & profile info for all members AND eligible friends.
  const hydrateIdsKey = useMemo(() => {
    const ids = new Set<string>(memberIds);
    for (const f of friends) {
      if (f.relation === 'online' || f.relation === 'all') ids.add(f.user.id);
    }
    return Array.from(ids).sort().join(',');
  }, [memberIds, friends]);

  useEffect(() => {
    if (!open || !authUserId || !hydrateIdsKey) return;
    const sb = getSupabase();
    if (!sb) return;
    const ids = hydrateIdsKey.split(',').filter(isUuid);
    if (ids.length === 0) return;

    let cancelled = false;
    void sb
      .from('profiles')
      .select('id,username,display_name,avatar_url,avatar_frame,preferred_status,custom_status')
      .in('id', ids)
      .then(({ data, error }) => {
        if (cancelled || error || !data) return;
        const next: Record<string, HydratedMember> = {};
        for (const r of data as Array<{
          id: string;
          username: string;
          display_name: string | null;
          avatar_url: string | null;
          avatar_frame: AvatarFrame | null;
          preferred_status: string | null;
          custom_status: string | null;
        }>) {
          const dn = r.display_name || r.username || 'Member';
          next[r.id] = {
            id: r.id,
            username: r.username || 'member',
            displayName: dn,
            initials: initialsOf(dn),
            avatarUrl: r.avatar_url ?? null,
            avatarFrame: r.avatar_frame ?? 'none',
            preferredStatus: normalizeVisibleStatus(r.preferred_status),
            customStatus: r.custom_status || undefined,
          };
        }
        setHydratedMembers(next);
      });

    return () => {
      cancelled = true;
    };
  }, [open, authUserId, hydrateIdsKey]);

  const resolvedMembers = useMemo(() => {
    const uniqueIds = Array.from(new Set(memberIds));
    return uniqueIds
      .map((id) => {
        const hyd = hydratedMembers[id];
        const cached = usersById[id];
        const isSelf = id === authUserId;
        const pres = presenceByUserId[id];
        const displayName =
          hyd?.displayName ||
          (isSelf ? remoteProfile?.display_name || remoteProfile?.username : undefined) ||
          cached?.displayName ||
          'Member';
        const username =
          hyd?.username ||
          (isSelf ? remoteProfile?.username : undefined) ||
          cached?.username ||
          'member';
        const avatarUrl =
          hyd?.avatarUrl ??
          (isSelf ? remoteProfile?.avatar_url : undefined) ??
          cached?.avatarUrl ??
          null;
        const avatarFrame =
          hyd?.avatarFrame ??
          (isSelf ? remoteProfile?.avatar_frame : undefined) ??
          cached?.avatarFrame ??
          'none';
        // Invisible users always appear offline to others.
        const liveStatus = isSelf
          ? normalizeVisibleStatus(remoteProfile?.preferred_status ?? pres?.status)
          : pres
            ? normalizeVisibleStatus(pres.status)
            : normalizeVisibleStatus(hyd?.preferredStatus ?? cached?.status);

        return {
          id,
          displayName,
          username,
          initials: initialsOf(displayName),
          avatarUrl,
          avatarColor: cached?.avatarColor || '#4F7DF3',
          avatarFrame,
          liveStatus,
          isSelf,
          isMemberOwner: id === dm.ownerId,
        };
      })
      .sort((a, b) => {
        if (a.isMemberOwner !== b.isMemberOwner) return a.isMemberOwner ? -1 : 1;
        if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
        return a.displayName.localeCompare(b.displayName);
      });
  }, [memberIds, hydratedMembers, usersById, authUserId, presenceByUserId, remoteProfile, dm.ownerId]);

  const addableFriends = useMemo(() => {
    const inGroup = new Set(memberIds);
    const q = friendSearch.trim().toLowerCase().replace(/^@/, '');
    return friends.filter((f) => {
      if (f.relation !== 'online' && f.relation !== 'all') return false;
      if (inGroup.has(f.user.id)) return false;
      if (!q) return true;
      return (
        f.user.displayName.toLowerCase().includes(q) || f.user.username.toLowerCase().includes(q)
      );
    });
  }, [friends, memberIds, friendSearch]);

  const trimmedName = nameInput.trim();
  const canSaveRename = trimmedName.length > 0 && trimmedName !== dm.name && !renameBusy;

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSaveRename || renameInFlightRef.current) return;
    renameInFlightRef.current = true;
    setRenameBusy(true);
    setNotice(null);
    try {
      const ok = await renameGroupDm(dm.id, trimmedName.slice(0, 64));
      if (ok) {
        setNotice({ tone: 'success', text: `Renamed group to "${trimmedName.slice(0, 64)}".` });
      } else {
        setNotice({ tone: 'error', text: 'Could not rename group chat. Please try again.' });
      }
    } finally {
      renameInFlightRef.current = false;
      setRenameBusy(false);
    }
  };

  const handleAddMember = async (userId: string, displayName: string) => {
    if (!isOwner || memberInFlightRef.current) return;
    const sb = getSupabase();
    if (!sb || !isUuid(dm.id) || !isUuid(userId)) {
      setNotice({ tone: 'error', text: 'Cannot add member right now. Sign in and try again.' });
      return;
    }

    memberInFlightRef.current = true;
    setMemberBusyId(userId);
    setNotice(null);
    try {
      const { error } = await sb.from('channel_members').insert({
        channel_id: dm.id,
        user_id: userId,
      });
      if (error) {
        setNotice({ tone: 'error', text: `Could not add ${displayName}: ${error.message}` });
        return;
      }
      setMemberIds((prev) => (prev.includes(userId) ? prev : [...prev, userId]));
      setNotice({ tone: 'success', text: `Added ${displayName} to the group.` });
      await refreshWorkspace();
    } finally {
      memberInFlightRef.current = false;
      setMemberBusyId(null);
    }
  };

  const handleRemoveMember = async (userId: string, displayName: string) => {
    if (!isOwner || memberInFlightRef.current) return;
    const sb = getSupabase();
    if (!sb || !isUuid(dm.id) || !isUuid(userId)) {
      setNotice({ tone: 'error', text: 'Cannot remove member right now.' });
      return;
    }

    memberInFlightRef.current = true;
    setMemberBusyId(userId);
    setNotice(null);
    try {
      const { error } = await sb
        .from('channel_members')
        .delete()
        .eq('channel_id', dm.id)
        .eq('user_id', userId);
      if (error) {
        setNotice({ tone: 'error', text: `Could not remove ${displayName}: ${error.message}` });
        return;
      }
      setMemberIds((prev) => prev.filter((id) => id !== userId));
      setNotice({ tone: 'success', text: `Removed ${displayName} from the group.` });
      await refreshWorkspace();
    } finally {
      memberInFlightRef.current = false;
      setMemberBusyId(null);
    }
  };

  const handleToggleMute = (next: boolean) => {
    setMuted(next);
    writeLocalMuted(dm.id, next);
    addToast(next ? `Muted "${dm.name}"` : `Unmuted "${dm.name}"`);
  };

  const handleStyleChange = (patch: Partial<{ tint: string; icon: GroupDmIconKey }>) => {
    const next = { ...style, ...patch };
    setStyle(next);
    writeGroupDmStyle(dm.id, next);
  };

  const handleUploadGroupIcon = async (file: File | undefined) => {
    if (!file || uploadingIcon) return;
    setUploadingIcon(true);
    setNotice(null);
    try {
      const res = await uploadGroupIcon(dm.id, file);
      if (!res.url) {
        setNotice({ tone: 'error', text: res.error || 'Could not upload group icon.' });
        return;
      }
      const ok = await updateGroupDmIconRemote(dm.id, res.url);
      if (!ok) {
        setNotice({ tone: 'error', text: 'Uploaded icon, but updating group failed. Try again.' });
        return;
      }
      setIconUrl(res.url);
      await refreshWorkspace();
      setNotice({ tone: 'success', text: 'Group icon updated!' });
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleRemoveGroupIcon = async () => {
    if (uploadingIcon) return;
    setUploadingIcon(true);
    setNotice(null);
    try {
      const ok = await updateGroupDmIconRemote(dm.id, null);
      if (!ok) {
        setNotice({ tone: 'error', text: 'Could not remove group icon. Please try again.' });
        return;
      }
      setIconUrl(null);
      await refreshWorkspace();
      setNotice({ tone: 'success', text: 'Group icon removed.' });
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleLeaveConfirmed = async () => {
    const ok = await leaveGroupDm(dm.id);
    if (ok) {
      selectDm(null);
      onClose();
    } else {
      setNotice({ tone: 'error', text: 'Could not leave this group chat. Please try again.' });
    }
  };

  const anyBusy = renameBusy || memberBusyId !== null || uploadingIcon;

  return (
    <>
      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          if (!next && !anyBusy && !leaveConfirmOpen && !removeConfirmTarget && !cropTarget) onClose();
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
              if (anyBusy || leaveConfirmOpen || removeConfirmTarget || cropTarget) e.preventDefault();
            }}
            onInteractOutside={(e) => {
              if (anyBusy || leaveConfirmOpen || removeConfirmTarget || cropTarget) e.preventDefault();
            }}
            className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[51] w-[calc(100vw-32px)] max-w-[480px] max-h-[calc(100vh-48px)] flex flex-col rounded-[12px] overflow-hidden focus:outline-none"
            style={{
              backgroundColor: 'var(--surface-3)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-popover)',
              color: 'var(--text-primary)',
            }}
          >
            {/* Header */}
            <div
              className="flex items-center justify-between gap-3 px-5 py-4 shrink-0"
              style={{ borderBottom: '1px solid var(--border-subtle)' }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-9 h-9 rounded-[10px] overflow-hidden flex items-center justify-center shrink-0 text-white"
                  style={{ backgroundColor: style.tint }}
                  aria-hidden="true"
                >
                  {iconUrl ? (
                    <img src={iconUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <GroupDmIconGlyph icon={style.icon} size={18} />
                  )}
                </div>
                <div className="min-w-0">
                  <Dialog.Title className="text-[15.5px] font-semibold tracking-[-0.01em] truncate">
                    Group Settings
                  </Dialog.Title>
                  <Dialog.Description className="text-[12px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {resolvedMembers.length} member{resolvedMembers.length === 1 ? '' : 's'}
                    {isOwner ? ' · You are the owner' : ''}
                  </Dialog.Description>
                </div>
              </div>
              <Dialog.Close asChild disabled={anyBusy}>
                <button
                  type="button"
                  aria-label="Close group settings"
                  className="flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-40 shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X size={16} />
                </button>
              </Dialog.Close>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto lc-scroll p-5 space-y-5">
              {notice && (
                <div
                  role="status"
                  aria-live="polite"
                  className="px-3 py-2 rounded-[8px] flex items-center justify-between gap-2 text-[12.5px]"
                  style={
                    notice.tone === 'success'
                      ? { backgroundColor: 'rgba(35,165,89,0.12)', border: '1px solid rgba(35,165,89,0.32)', color: 'var(--text-primary)' }
                      : { backgroundColor: 'rgba(218,55,60,0.12)', border: '1px solid rgba(218,55,60,0.32)', color: 'var(--text-primary)' }
                  }
                >
                  <span className="min-w-0 break-words">{notice.text}</span>
                  <button
                    type="button"
                    onClick={() => setNotice(null)}
                    aria-label="Dismiss"
                    className="shrink-0 cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              {/* Inline Rename */}
              <form onSubmit={(e) => void handleRenameSubmit(e)} className="space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                  Group Name
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={64}
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    disabled={renameBusy}
                    aria-label="Group name"
                    className="flex-1 min-w-0 h-9 px-3 rounded-[8px] text-[13px] disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="submit"
                    disabled={!canSaveRename}
                    className="lc-press shrink-0 h-9 px-3.5 rounded-[8px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    {renameBusy ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </form>

              {/* Group Icon Upload (group-icons bucket, synced to public.channels.icon_url) */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                  Group Icon
                </div>
                <div
                  className="flex flex-wrap items-center gap-3.5 p-3 rounded-[10px]"
                  style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                >
                  <button
                    type="button"
                    disabled={!isOwner || uploadingIcon || !isUuid(dm.id)}
                    onClick={() => iconInputRef.current?.click()}
                    title={isOwner ? 'Upload group icon' : 'Only the group owner can change the icon'}
                    aria-label="Upload group icon"
                    className="relative w-14 h-14 rounded-[14px] overflow-hidden flex items-center justify-center shrink-0 text-white cursor-pointer group disabled:opacity-60"
                    style={{
                      backgroundColor: style.tint,
                      border: '1px solid rgba(255,255,255,0.16)',
                    }}
                  >
                    {iconUrl ? (
                      <img src={iconUrl} alt={`${dm.name} icon`} className="w-full h-full object-cover" />
                    ) : (
                      <GroupDmIconGlyph icon={style.icon} size={22} />
                    )}
                    <span className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity">
                      {uploadingIcon ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />}
                    </span>
                  </button>
                  <input
                    ref={iconInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f || uploadingIcon) return;
                      const lower = f.name.trim().toLowerCase();
                      const mime = (f.type || '').trim().toLowerCase();
                      if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(mime) && !/\.(png|jpe?g|webp|gif)$/i.test(lower)) {
                        setNotice({ tone: 'error', text: 'Please choose a PNG, JPG, WebP, or GIF image.' });
                        return;
                      }
                      setNotice(null);
                      setCropTarget({ file: f, kind: 'group-icon' });
                    }}
                  />
                  <div className="space-y-1.5 min-w-0 flex-1">
                    {isOwner ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={uploadingIcon || !isUuid(dm.id)}
                          onClick={() => iconInputRef.current?.click()}
                          className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--surface-3)',
                            border: '1px solid var(--border-default)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {uploadingIcon ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                          <span>{uploadingIcon ? 'Uploading…' : iconUrl ? 'Change Icon' : 'Upload Icon'}</span>
                        </button>
                        {iconUrl && (
                          <button
                            type="button"
                            disabled={uploadingIcon}
                            onClick={() => void handleRemoveGroupIcon()}
                            className="lc-press inline-flex items-center gap-1 h-8 px-2.5 rounded-[7px] text-[12px] cursor-pointer disabled:opacity-50"
                            style={{ color: 'var(--status-dnd)' }}
                          >
                            <Trash2 size={12} />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Only the group owner can change or remove the group icon.
                      </div>
                    )}
                    <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      PNG, JPG, WebP, or GIF · max 2 MB · visible to everyone in the group
                    </p>
                  </div>
                </div>
              </div>

              {/* Local Icon Tint & Preset */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                  Icon Style (local)
                </div>
                <div
                  className="flex flex-wrap items-center justify-between gap-2.5 p-2.5 rounded-[9px]"
                  style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Group icon tint">
                    {GROUP_DM_TINTS.map((t) => {
                      const active = style.tint === t.hex;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          aria-label={t.label}
                          onClick={() => handleStyleChange({ tint: t.hex })}
                          className="lc-press w-6 h-6 rounded-full flex items-center justify-center cursor-pointer"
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
                  <div className="flex items-center gap-1" role="radiogroup" aria-label="Group icon preset">
                    {GROUP_DM_ICONS.map((preset) => {
                      const active = style.icon === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          aria-label={preset.label}
                          onClick={() => handleStyleChange({ icon: preset.id })}
                          className="lc-press w-7 h-7 rounded-[7px] flex items-center justify-center cursor-pointer"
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

              {/* Local Notification Mute */}
              <div
                className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-[10px]"
                style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <BellOff size={16} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} className="shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                      Mute Group
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                      Silences notification chimes on this device.
                    </div>
                  </div>
                </div>
                <LcSwitch checked={muted} onCheckedChange={handleToggleMute} ariaLabel="Mute group notifications" />
              </div>

              {/* Member List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                  <span>Members</span>
                  <span className="tabular-nums">{resolvedMembers.length}</span>
                </div>

                <div className="space-y-1 max-h-48 overflow-y-auto lc-scroll pr-0.5">
                  {resolvedMembers.map((mem) => (
                    <div
                      key={mem.id}
                      className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[8px]"
                      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                    >
                      <button
                        type="button"
                        onClick={() => setProfilePopoverUserId(mem.id)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <Avatar
                          initials={mem.initials}
                          imageUrl={mem.avatarUrl}
                          alt={mem.displayName}
                          color={mem.avatarColor}
                          size={30}
                          status={mem.liveStatus}
                          frame={mem.avatarFrame}
                          ringBg="var(--surface-2)"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                              {mem.displayName}
                            </span>
                            {mem.isSelf && (
                              <span
                                className="px-1.5 py-[1px] rounded text-[10px] font-medium"
                                style={{ backgroundColor: 'var(--surface-4)', color: 'var(--text-secondary)' }}
                              >
                                You
                              </span>
                            )}
                            {mem.isMemberOwner && (
                              <span
                                className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded text-[10px] font-semibold"
                                style={{ backgroundColor: 'var(--accent-warm-soft)', color: 'var(--status-idle)' }}
                              >
                                <Crown size={10} strokeWidth={2} />
                                Owner
                              </span>
                            )}
                          </div>
                          <div className="mono-font text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                            @{mem.username}
                          </div>
                        </div>
                      </button>

                      {isOwner && !mem.isSelf && (
                        <button
                          type="button"
                          disabled={memberBusyId === mem.id}
                          onClick={() => setRemoveConfirmTarget({ id: mem.id, name: mem.displayName })}
                          aria-label={`Remove ${mem.displayName}`}
                          className="lc-press shrink-0 inline-flex items-center gap-1 h-7 px-2 rounded-[6px] text-[11.5px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-45"
                          style={{ color: 'var(--status-dnd)' }}
                        >
                          <UserMinus size={13} strokeWidth={1.75} />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Add Eligible Friends (Owner RLS-enforced) */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                  Add Friends
                </div>

                {!isOwner ? (
                  <p
                    className="text-[12px] px-3 py-2.5 rounded-[8px]"
                    style={{
                      backgroundColor: 'var(--surface-2)',
                      color: 'var(--text-muted)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    Only the group owner can add or remove other members.
                  </p>
                ) : (
                  <div className="space-y-2">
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
                        value={friendSearch}
                        onChange={(e) => setFriendSearch(e.target.value)}
                        placeholder="Search friends to add…"
                        aria-label="Search friends to add"
                        className="flex-1 min-w-0 bg-transparent text-[12.5px] focus:outline-none"
                        style={{ color: 'var(--text-primary)' }}
                      />
                    </div>

                    {addableFriends.length === 0 ? (
                      <div
                        className="text-[12px] px-3 py-3 text-center rounded-[8px]"
                        style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-muted)' }}
                      >
                        {friendSearch.trim()
                          ? `No eligible friends matched "${friendSearch.trim()}".`
                          : 'All of your accepted friends are already in this group.'}
                      </div>
                    ) : (
                      <div className="space-y-1 max-h-40 overflow-y-auto lc-scroll pr-0.5">
                        {addableFriends.map(({ user }) => {
                          const hyd = hydratedMembers[user.id];
                          const pres = presenceByUserId[user.id];
                          const status = pres
                            ? normalizeVisibleStatus(pres.status)
                            : normalizeVisibleStatus(hyd?.preferredStatus ?? user.status);
                          const avatarUrl = hyd?.avatarUrl ?? usersById[user.id]?.avatarUrl ?? user.avatarUrl ?? null;
                          const busy = memberBusyId === user.id;
                          return (
                            <div
                              key={user.id}
                              className="flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-[8px]"
                              style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar
                                  initials={user.initials}
                                  imageUrl={avatarUrl}
                                  alt={user.displayName}
                                  color={user.avatarColor}
                                  size={28}
                                  status={status}
                                  ringBg="var(--surface-2)"
                                />
                                <div className="min-w-0">
                                  <div className="text-[12.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                    {user.displayName}
                                  </div>
                                  <div className="mono-font text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                                    @{user.username}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleAddMember(user.id, user.displayName)}
                                className="lc-press shrink-0 inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                              >
                                <UserPlus size={12} strokeWidth={2} />
                                <span>{busy ? 'Adding…' : 'Add'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Footer with Leave Group */}
            <div
              className="flex items-center justify-between gap-3 px-5 py-3.5 shrink-0"
              style={{
                backgroundColor: 'var(--surface-2)',
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              <button
                type="button"
                disabled={anyBusy}
                onClick={() => setLeaveConfirmOpen(true)}
                className="lc-press inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[8px] text-[13px] font-semibold hover:bg-[rgba(218,55,60,0.16)] cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'rgba(218,55,60,0.10)',
                  color: 'var(--status-dnd)',
                  border: '1px solid rgba(218,55,60,0.28)',
                }}
              >
                <LogOut size={14} strokeWidth={1.75} />
                <span>Leave Group</span>
              </button>

              <Dialog.Close asChild disabled={anyBusy}>
                <button
                  type="button"
                  className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--surface-3)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  Done
                </button>
              </Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Accessible Radix Confirmation Dialog: Leave Group */}
      <ConfirmDialog
        open={leaveConfirmOpen}
        onOpenChange={setLeaveConfirmOpen}
        title={`Leave "${dm.name}"?`}
        description={
          isOwner
            ? 'You are the owner of this group chat. Ownership will transfer to the longest-standing member, or the group will be closed if you are the last member.'
            : 'You will stop receiving messages from this group until the owner adds you back.'
        }
        confirmLabel="Leave Group"
        destructive
        onConfirm={handleLeaveConfirmed}
      />

      {/* Accessible Radix Confirmation Dialog: Remove Member */}
      <ConfirmDialog
        open={removeConfirmTarget !== null}
        onOpenChange={(next) => {
          if (!next) setRemoveConfirmTarget(null);
        }}
        title={`Remove ${removeConfirmTarget?.name ?? 'member'}?`}
        description={`Are you sure you want to remove ${removeConfirmTarget?.name ?? 'this member'} from "${dm.name}"? You can add them back later if they are on your friends list.`}
        confirmLabel="Remove Member"
        destructive
        onConfirm={async () => {
          if (!removeConfirmTarget) return;
          await handleRemoveMember(removeConfirmTarget.id, removeConfirmTarget.name);
        }}
      />

      <ImageCropModal
        file={cropTarget?.file ?? null}
        shape="circle"
        title="Crop Group Icon"
        onCancel={() => setCropTarget(null)}
        onConfirm={async (croppedFile) => {
          const target = cropTarget;
          if (!target) return;
          setCropTarget(null);
          await handleUploadGroupIcon(croppedFile);
        }}
      />
    </>
  );
}

export default GroupDmSettingsModal;
