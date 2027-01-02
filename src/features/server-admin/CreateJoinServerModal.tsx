// Separate frosted-glass Create / Join Server modal (triggered by the rail `+` button).
// Enforces Global Button Order: Cancel / Back on LEFT, Create / Join Server on RIGHT.
// Zero window.confirm, zero page reloads (explicit type="button" and e.preventDefault()).

import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Compass,
  ImagePlus,
  LayoutTemplate,
  Link2,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { SmoothInput } from '../../components/ui/SmoothCaret';
import { ImageCropModal } from '../../components/ui/ImageCropModal';
import {
  fetchServerTemplatesRemote,
  redeemInviteRemote,
  updateServerRemote,
  uploadServerMedia,
  type RemoteTemplateRow,
} from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import {
  applyTemplateToNewServer,
  DEFAULT_GAMING_COMMUNITY_TEMPLATE,
} from './ChannelManagerPanel';

export interface CreateJoinServerModalProps {
  open: boolean;
  onClose: () => void;
  initialView?: 'create' | 'join';
}

const ACCENT_SWATCHES = [
  '#4F7DF3',
  '#134E4A',
  '#1E3A5F',
  '#3B2F4A',
  '#4A2C2A',
  '#2D3A2E',
  '#B86538',
];

const INVITE_CODE_RE = /^[A-Za-z0-9]{6,12}$/;
const BLOCKED_ICON_RE = /\.(svg|svgz|html|htm|xhtml|xml|js|mjs|cjs)$/i;

function parseInviteCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const queryMatch = trimmed.match(/[?&]invite=([A-Za-z0-9]{4,24})/i);
  if (queryMatch) return queryMatch[1].toUpperCase();
  const pathMatch = trimmed.match(/(?:litecord:\/\/invite\/|\/invite\/|\/i\/)([A-Za-z0-9]{4,24})/i);
  if (pathMatch) return pathMatch[1].toUpperCase();
  return trimmed.replace(/^#/, '').toUpperCase();
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function CreateJoinServerModal({
  open,
  onClose,
  initialView = 'create',
}: CreateJoinServerModalProps) {
  const authUserId = useAppStore((s) => s.authUserId);
  const createLiveServer = useAppStore((s) => s.createLiveServer);
  const refreshWorkspace = useAppStore((s) => s.refreshWorkspace);
  const selectServer = useAppStore((s) => s.selectServer);
  const setViewMode = useAppStore((s) => s.setViewMode);
  const addToast = useAppStore((s) => s.addToast);

  const [view, setView] = useState<'create' | 'join'>(initialView);
  const [serverName, setServerName] = useState('');
  const [serverDesc, setServerDesc] = useState('');
  const [accentColor, setAccentColor] = useState(ACCENT_SWATCHES[0]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('blank');
  const [dbTemplates, setDbTemplates] = useState<RemoteTemplateRow[]>([]);
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconPreviewUrl, setIconPreviewUrl] = useState<string | null>(null);
  const [cropTarget, setCropTarget] = useState<{ file: File; kind: 'icon' } | null>(null);
  const [creating, setCreating] = useState(false);

  const [inviteInput, setInviteInput] = useState('');
  const [joining, setJoining] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const iconInputRef = useRef<HTMLInputElement | null>(null);
  const prevPreviewRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setView(initialView);
    setServerName('');
    setServerDesc('');
    setAccentColor(ACCENT_SWATCHES[0]);
    setSelectedTemplateId('blank');
    setInviteInput('');
    setErrorText(null);
    setCropTarget(null);
    setIconFile(null);
    if (prevPreviewRef.current) {
      URL.revokeObjectURL(prevPreviewRef.current);
      prevPreviewRef.current = null;
    }
    setIconPreviewUrl(null);

    if (!authUserId) {
      setDbTemplates([]);
      return;
    }
    let cancelled = false;
    void fetchServerTemplatesRemote()
      .then((rows) => {
        if (!cancelled) setDbTemplates(rows);
      })
      .catch(() => {
        if (!cancelled) setDbTemplates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, initialView, authUserId]);

  useEffect(() => {
    return () => {
      if (prevPreviewRef.current) {
        URL.revokeObjectURL(prevPreviewRef.current);
        prevPreviewRef.current = null;
      }
    };
  }, []);

  const clearIcon = () => {
    setIconFile(null);
    if (prevPreviewRef.current) {
      URL.revokeObjectURL(prevPreviewRef.current);
      prevPreviewRef.current = null;
    }
    setIconPreviewUrl(null);
  };

  const handleIconPicked = (file: File | undefined) => {
    if (!file) return;
    const lower = file.name.trim().toLowerCase();
    const mime = (file.type || '').trim().toLowerCase();
    if (BLOCKED_ICON_RE.test(lower) || mime.includes('svg') || mime.includes('html') || mime.includes('xml')) {
      setErrorText('SVG, HTML, and script files are blocked. Please choose PNG, JPG, WebP, or GIF.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorText('Icon image must be smaller than 10 MB.');
      return;
    }
    setErrorText(null);
    setCropTarget({ file, kind: 'icon' });
  };

  const applyCroppedIcon = (croppedFile: File) => {
    setCropTarget(null);
    if (prevPreviewRef.current) URL.revokeObjectURL(prevPreviewRef.current);
    const objectUrl = URL.createObjectURL(croppedFile);
    prevPreviewRef.current = objectUrl;
    setIconFile(croppedFile);
    setIconPreviewUrl(objectUrl);
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (creating) return;
    if (!authUserId) {
      setErrorText('Please sign in first to create a server.');
      return;
    }
    const cleanName = serverName.trim();
    if (!cleanName) {
      setErrorText('Enter a server name to continue.');
      return;
    }
    setCreating(true);
    setErrorText(null);
    try {
      let newServerId: string | null = null;
      if (selectedTemplateId === 'blank') {
        newServerId = await createLiveServer(cleanName, serverDesc.trim());
      } else {
        newServerId = await applyTemplateToNewServer(cleanName, selectedTemplateId);
      }

      if (!newServerId) {
        setErrorText('Could not create server. Please check your connection and try again.');
        return;
      }

      const patch: { description?: string; banner_color?: string; icon_url?: string | null } = {
        banner_color: accentColor,
      };
      if (selectedTemplateId !== 'blank' && serverDesc.trim()) {
        patch.description = serverDesc.trim();
      }
      let iconUploadError: string | undefined;
      if (iconFile) {
        const uploaded = await uploadServerMedia(newServerId, 'icon', iconFile);
        if (uploaded.url) {
          patch.icon_url = uploaded.url;
        } else {
          iconUploadError = uploaded.error || 'Icon upload failed';
        }
      }
      await updateServerRemote(newServerId, patch);
      await refreshWorkspace();
      selectServer(newServerId);
      if (iconUploadError) {
        addToast(`Server created, but icon failed: ${iconUploadError}`);
      } else {
        addToast(`Created "${cleanName}"!`);
      }
      onClose();
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Could not create server.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (joining) return;
    if (!authUserId) {
      setErrorText('Please sign in first to join a server.');
      return;
    }
    const code = parseInviteCode(inviteInput);
    if (!code || !INVITE_CODE_RE.test(code)) {
      setErrorText('Enter a valid invite code (6–12 letters/numbers) or litecord://invite/ link.');
      return;
    }
    setJoining(true);
    setErrorText(null);
    try {
      const joinedServerId = await redeemInviteRemote(code);
      await refreshWorkspace();
      selectServer(joinedServerId);
      addToast('Joined server!');
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid invite code.';
      const lower = msg.toLowerCase();
      if (lower.includes('not found')) setErrorText(`Invite "${code}" was not found. Double-check for typos.`);
      else if (lower.includes('revoked')) setErrorText(`Invite "${code}" has been revoked.`);
      else if (lower.includes('expired')) setErrorText(`Invite "${code}" has expired.`);
      else if (lower.includes('maxed')) setErrorText(`Invite "${code}" has reached its maximum uses.`);
      else if (lower.includes('banned')) setErrorText('You are banned from this server.');
      else setErrorText(msg);
    } finally {
      setJoining(false);
    }
  };

  const busy = creating || joining;

  return (
    <>
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy && !cropTarget) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-[70]"
          style={{ backgroundColor: 'rgba(8, 10, 14, 0.66)', backdropFilter: 'blur(4px)' }}
        />
        <Dialog.Content
          aria-modal="true"
          onEscapeKeyDown={(e) => {
            if (busy || cropTarget) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (busy || cropTarget) e.preventDefault();
          }}
          className="lc-glass-float lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[71] w-[calc(100vw-32px)] max-w-[468px] max-h-[calc(100vh-48px)] flex flex-col rounded-[16px] overflow-hidden focus:outline-none"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--surface-3) 88%, transparent)',
            backdropFilter: 'blur(20px)',
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--shadow-popover)',
            color: 'var(--text-primary)',
          }}
        >
          {/* Header */}
          <div
            className="flex items-start justify-between gap-3 px-6 pt-5 pb-4 shrink-0"
            style={{ borderBottom: '1px solid var(--border-subtle)' }}
          >
            <div>
              <Dialog.Title className="text-[18px] font-semibold tracking-[-0.015em]">
                {view === 'create' ? 'Create Your Server' : 'Join a Server'}
              </Dialog.Title>
              <Dialog.Description className="text-[12.5px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {view === 'create'
                  ? 'Start blank or launch from a blueprint. Customize everything anytime.'
                  : 'Enter an invite code or litecord://invite/ link to hop in.'}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild disabled={busy}>
              <button
                type="button"
                aria-label="Close dialog"
                className="w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-40 shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={16} />
              </button>
            </Dialog.Close>
          </div>

          {/* Two-view tab switcher */}
          <div className="px-6 pt-4 shrink-0">
            <div
              role="tablist"
              aria-label="Create or join server"
              className="grid grid-cols-2 gap-1 p-1 rounded-[10px]"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={view === 'create'}
                disabled={busy}
                onClick={() => {
                  setView('create');
                  setErrorText(null);
                }}
                className="lc-press h-8 rounded-[7px] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: view === 'create' ? 'var(--surface-3)' : 'transparent',
                  color: view === 'create' ? 'var(--text-primary)' : 'var(--text-secondary)',
                  boxShadow: view === 'create' ? '0 1px 2px rgba(0,0,0,0.22)' : 'none',
                }}
              >
                <Plus size={14} strokeWidth={2} />
                Create My Own
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'join'}
                disabled={busy}
                onClick={() => {
                  setView('join');
                  setErrorText(null);
                }}
                className="lc-press h-8 rounded-[7px] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: view === 'join' ? 'var(--surface-3)' : 'transparent',
                  color: view === 'join' ? 'var(--text-primary)' : 'var(--text-secondary)',
                  boxShadow: view === 'join' ? '0 1px 2px rgba(0,0,0,0.22)' : 'none',
                }}
              >
                <Link2 size={14} strokeWidth={2} />
                Join a Server
              </button>
            </div>
          </div>

          {view === 'create' ? (
            <form onSubmit={(e) => void handleCreateSubmit(e)} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto lc-scroll px-6 py-4 space-y-4">
                {errorText && (
                  <div
                    role="alert"
                    className="px-3 py-2 rounded-[8px] text-[12.5px]"
                    style={{
                      backgroundColor: 'rgba(218,55,60,0.12)',
                      border: '1px solid rgba(218,55,60,0.34)',
                      color: '#F6A5A5',
                    }}
                  >
                    {errorText}
                  </div>
                )}

                {/* Icon Preview & Picker */}
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    disabled={creating}
                    onClick={() => iconInputRef.current?.click()}
                    aria-label="Choose server icon"
                    className="relative w-16 h-16 rounded-[20px] overflow-hidden flex items-center justify-center shrink-0 cursor-pointer group disabled:opacity-60"
                    style={{
                      backgroundColor: accentColor,
                      border: '2px dashed rgba(255,255,255,0.26)',
                      color: '#FFFFFF',
                    }}
                  >
                    {iconPreviewUrl ? (
                      <img src={iconPreviewUrl} alt="Server icon preview" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[20px] font-bold tracking-[-0.02em]">
                        {initialsOf(serverName || 'LC')}
                      </span>
                    )}
                    <span className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity">
                      <ImagePlus size={18} />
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
                      handleIconPicked(f);
                    }}
                  />
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={creating}
                        onClick={() => iconInputRef.current?.click()}
                        className="lc-press h-8 px-3 rounded-[8px] text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        style={{
                          backgroundColor: 'var(--surface-2)',
                          border: '1px solid var(--border-default)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        <ImagePlus size={13} />
                        {iconPreviewUrl ? 'Change Icon' : 'Upload Icon'}
                      </button>
                      {iconPreviewUrl && (
                        <button
                          type="button"
                          disabled={creating}
                          onClick={clearIcon}
                          className="lc-press h-8 px-2.5 rounded-[8px] text-[12px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          style={{ color: 'var(--status-dnd)' }}
                        >
                          <Trash2 size={12} />
                          Remove
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {ACCENT_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`Choose accent ${hex}`}
                          onClick={() => setAccentColor(hex)}
                          className="w-5 h-5 rounded-full cursor-pointer"
                          style={{
                            backgroundColor: hex,
                            boxShadow:
                              accentColor === hex
                                ? '0 0 0 2px var(--surface-3), 0 0 0 3.5px var(--text-primary)'
                                : 'none',
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Server Name */}
                <label className="block space-y-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    Server Name
                  </span>
                  <SmoothInput
                    type="text"
                    wrapperClassName="w-full"
                    maxLength={64}
                    required
                    value={serverName}
                    onChange={(e) => setServerName(e.target.value)}
                    disabled={creating}
                    placeholder="My Squad Server"
                    autoFocus
                    className="w-full h-10 px-3 rounded-[9px] text-[13.5px] disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>

                {/* Short Description */}
                <label className="block space-y-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    Description (optional)
                  </span>
                  <SmoothInput
                    type="text"
                    wrapperClassName="w-full"
                    maxLength={300}
                    value={serverDesc}
                    onChange={(e) => setServerDesc(e.target.value)}
                    disabled={creating}
                    placeholder="A cozy corner for late-night games and chat"
                    className="w-full h-9 px-3 rounded-[9px] text-[13px] disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>

                {/* Optional Template Picker */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    Starting Template
                  </span>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto lc-scroll pr-0.5">
                    <button
                      type="button"
                      onClick={() => setSelectedTemplateId('blank')}
                      className="w-full flex items-center gap-3 p-2.5 rounded-[10px] text-left cursor-pointer"
                      style={{
                        backgroundColor: selectedTemplateId === 'blank' ? 'var(--accent-soft)' : 'var(--surface-2)',
                        border: `1px solid ${selectedTemplateId === 'blank' ? 'var(--accent)' : 'var(--border-subtle)'}`,
                      }}
                    >
                      <div
                        className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
                        style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)' }}
                      >
                        <Plus size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold">Blank Server</div>
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          Minimal channels &amp; roles to build from scratch
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedTemplateId('gaming-community')}
                      className="w-full flex items-center gap-3 p-2.5 rounded-[10px] text-left cursor-pointer"
                      style={{
                        backgroundColor:
                          selectedTemplateId === 'gaming-community' ? 'var(--accent-soft)' : 'var(--surface-2)',
                        border: `1px solid ${selectedTemplateId === 'gaming-community' ? 'var(--accent)' : 'var(--border-subtle)'}`,
                      }}
                    >
                      <div
                        className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
                        style={{ backgroundColor: 'var(--surface-3)', color: 'var(--accent)' }}
                      >
                        <Sparkles size={15} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold">
                          {DEFAULT_GAMING_COMMUNITY_TEMPLATE.name}
                        </div>
                        <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          7 categories, forum, stage, creator rooms &amp; private staff area
                        </div>
                      </div>
                    </button>

                    {dbTemplates.map((tpl) => {
                      const active = selectedTemplateId === tpl.id;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => setSelectedTemplateId(tpl.id)}
                          className="w-full flex items-center gap-3 p-2.5 rounded-[10px] text-left cursor-pointer"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-2)',
                            border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                          }}
                        >
                          <div
                            className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
                            style={{ backgroundColor: 'var(--surface-3)', color: 'var(--accent)' }}
                          >
                            <LayoutTemplate size={15} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold truncate">{tpl.name}</div>
                            <div className="text-[11.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                              {tpl.serialized_state?.channels?.length ?? 0} channels · {tpl.serialized_state?.roles?.length ?? 0} roles
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Footer — Global Button Order: Cancel LEFT, Create RIGHT */}
              <div
                className="flex items-center justify-between gap-3 px-6 py-4 shrink-0"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--surface-2) 86%, transparent)',
                  borderTop: '1px solid var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  disabled={creating}
                  onClick={onClose}
                  className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-45"
                  style={{
                    backgroundColor: 'var(--surface-3)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !serverName.trim()}
                  className="lc-press h-9 px-5 rounded-[8px] text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {creating && <Loader2 size={14} className="animate-spin" />}
                  <span>{creating ? 'Creating…' : 'Create'}</span>
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleJoinSubmit(e)} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto lc-scroll px-6 py-5 space-y-4">
                {errorText && (
                  <div
                    role="alert"
                    className="px-3 py-2 rounded-[8px] text-[12.5px]"
                    style={{
                      backgroundColor: 'rgba(218,55,60,0.12)',
                      border: '1px solid rgba(218,55,60,0.34)',
                      color: '#F6A5A5',
                    }}
                  >
                    {errorText}
                  </div>
                )}

                <label className="block space-y-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
                    Invite Link or Code
                  </span>
                  <input
                    type="text"
                    value={inviteInput}
                    onChange={(e) => {
                      setInviteInput(e.target.value);
                      if (errorText) setErrorText(null);
                    }}
                    disabled={joining}
                    placeholder="litecord://invite/AB12CD34 or AB12CD34"
                    autoFocus
                    className="mono-font w-full h-10 px-3 rounded-[9px] text-[13.5px] disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>

                <div
                  className="p-3 rounded-[10px] space-y-1 text-[12px]"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Invites look like:
                  </div>
                  <div className="mono-font text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    AB12CD34
                  </div>
                  <div className="mono-font text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    litecord://invite/AB12CD34
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setViewMode('discover');
                    onClose();
                  }}
                  className="lc-press w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[10px] text-left cursor-pointer hover:bg-[var(--surface-4)]"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Compass size={16} style={{ color: 'var(--accent)' }} className="shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold">Don&apos;t have an invite?</div>
                      <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        Browse public communities in Discover
                      </div>
                    </div>
                  </div>
                </button>
              </div>

              {/* Footer — Global Button Order: Back LEFT, Join Server RIGHT */}
              <div
                className="flex items-center justify-between gap-3 px-6 py-4 shrink-0"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--surface-2) 86%, transparent)',
                  borderTop: '1px solid var(--border-subtle)',
                }}
              >
                <button
                  type="button"
                  disabled={joining}
                  onClick={() => {
                    setView('create');
                    setErrorText(null);
                  }}
                  className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-45"
                  style={{
                    backgroundColor: 'var(--surface-3)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={joining || !inviteInput.trim()}
                  className="lc-press h-9 px-5 rounded-[8px] text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {joining && <Loader2 size={14} className="animate-spin" />}
                  <span>{joining ? 'Joining…' : 'Join Server'}</span>
                </button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>

    <ImageCropModal
      file={cropTarget?.file ?? null}
      shape="squircle"
      title="Crop Server Icon"
      onCancel={() => setCropTarget(null)}
      onConfirm={(croppedFile) => applyCroppedIcon(croppedFile)}
    />
    </>
  );
}

export default CreateJoinServerModal;
