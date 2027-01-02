// Calm Virtualized Message Stream:
// Zero debug counters, single elevated hover pill (React, Reply, Thread, More ...),
// full right-click Radix ContextMenu, rounded 12px composer with spaced icons.
// Zero dangerouslySetInnerHTML, zero backdrop-filter blur.
import {
  memo,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import * as ContextMenu from '@radix-ui/react-context-menu';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import {
  ArrowDown,
  BarChart3,
  Bookmark,
  Check,
  Clock,
  CloudOff,
  Copy,
  CornerUpLeft,
  ExternalLink,
  FileText,
  Forward,
  HardDriveDownload,
  Link2,
  Loader2,
  Lock,
  MailOpen,
  Megaphone,
  MessageSquarePlus,
  Mic,
  MoreHorizontal,
  Pencil,
  PhoneCall,
  PhoneOff,
  Pin,
  Plus,
  Send,
  Smile,
  SmilePlus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { BRAND } from '../../config/brand';
import { formatBytes, prepareFileForUpload } from '../../lib/compressImage';
import { clearDraft, getDraft, setDraft as saveDraft } from '../../lib/drafts';
import { sanitizeUrl } from '../../lib/markdown';
import { copyImageUrlToClipboard } from '../../lib/clipboardImage';
import { isEncryptedDmContent } from '../../lib/e2ee';
import { decryptDmCipherForView, getCachedDecryptedDm } from '../../lib/dmE2eeState';
import {
  getOfflineMediaBlobUrl,
  isMediaPinnedOffline,
  listOfflineVoiceDrafts,
  pinMediaOffline,
  removeOfflineVoiceDraft,
  saveOfflineVoiceDraft,
  subscribeOfflineMedia,
  unpinMediaOffline,
  type OfflineVoiceDraft,
} from '../../lib/offlineMedia';
import { listOfflineOutbox } from '../../lib/offlineOutbox';
import { openSafeUrl, saveDownloadFile } from '../../lib/tauri';
import { useOfflineStore } from '../../stores/useOfflineStore';
import { computeBasePermissions, hasPerm, PERM } from '../../lib/permissions';
import { realtimeManager } from '../../lib/realtime';
import { playSfx } from '../../lib/sfx';
import { getSupabase, uploadAttachment } from '../../lib/supabase';
import {
  fetchServerMembersRemote,
  fetchServerRolesRemote,
  insertRemoteMessage,
  isUuid,
} from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import type { ChatMessage, MessageReaction, UserProfile } from '../../types/models';
import { Avatar } from '../ui/Avatar';
import { DecoratedAvatar } from '../cosmetics/ZeroDriftWrappers';
import { useCosmeticsStore } from '../../stores/useCosmeticsStore';
import { PollCard } from '../ui/PollCard';
import { LcTooltip } from '../ui/primitives';
import { RichText } from '../ui/RichText';
import { RollingNumber } from '../ui/RollingNumber';
import { SmoothTextarea } from '../ui/SmoothCaret';
import { ForwardMessageModal } from './ForwardMessageModal';
import { CreatePollModal } from './CreatePollModal';
import { ScheduledMessagesModal } from './ScheduledMessagesModal';
import { addMessageReminder } from '../../lib/reminders';
import { translateMessageText } from '../../lib/translate';
import { parseLfgSlashCommand } from '../../lib/lfgLogic';
import { saveMessageToVault } from '../../features/vault/SavedVaultModal';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';
import { VoiceMessageRecorder, type RecordedVoiceMessage } from './VoiceMessageRecorder';

import EmojiPicker from '../../features/emoji/EmojiPicker';

export interface MessageAttachment {
  path?: string;
  bucket?: 'attachments' | 'voice-messages';
  kind?: 'voice' | 'image' | 'file';
  name?: string;
  mime?: string;
  sizeBytes?: number;
  durationSec?: number;
  url?: string;
}

type MessageWithExtras = ChatMessage & {
  threadParentId?: string | null;
  thread_parent_id?: string | null;
  attachments?: MessageAttachment[];
  attachmentsJson?: MessageAttachment[];
};

export interface MessagePaneProps {
  channelId: string;
  compact?: boolean;
  onLoadOlder?: () => Promise<boolean | void> | void;
  hasMoreHistory?: boolean;
  slowmodeSeconds?: number;
  lastReadMessageId?: string | null;
}

const EMPTY_MESSAGES: ChatMessage[] = [];
const EMPTY_ATTACHMENTS: MessageAttachment[] = [];
const SIGNED_URL_TTL_SEC = 300;
const SIGNED_URL_BUFFER_MS = 45_000;
const OLDER_PAGE_SIZE = 50;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|avif|bmp|ico)$/i;
const AUDIO_EXT_RE = /\.(webm|ogg|mp3|wav|m4a)$/i;

const REACTION_CHOICES: ReadonlyArray<{ ch: string; k: string }> = [
  { ch: '👍', k: 'thumbs up like ok yes' }, { ch: '👎', k: 'thumbs down dislike no' },
  { ch: '❤️', k: 'heart love red' }, { ch: '😂', k: 'laugh joy lol' },
  { ch: '🤣', k: 'rofl laugh' }, { ch: '😭', k: 'cry sad sob' },
  { ch: '💀', k: 'skull dead' }, { ch: '🔥', k: 'fire lit hot' },
  { ch: '🎉', k: 'party tada' }, { ch: '😎', k: 'cool sunglasses' },
  { ch: '🙏', k: 'pray thanks please' }, { ch: '💯', k: '100 perfect' },
  { ch: '✅', k: 'check done yes' }, { ch: '❌', k: 'cross x no' },
  { ch: '👀', k: 'eyes look' }, { ch: '😡', k: 'angry mad' },
  { ch: '😢', k: 'sad tear' }, { ch: '🤝', k: 'handshake gg' },
  { ch: '🫡', k: 'salute respect' }, { ch: '🥳', k: 'party celebrate' },
  { ch: '✨', k: 'sparkle star' }, { ch: '⚡', k: 'zap bolt' },
  { ch: '🎯', k: 'target aim' }, { ch: '🥰', k: 'love hearts' },
  { ch: '🤯', k: 'mind blown shock' }, { ch: '🤔', k: 'think hmm' },
  { ch: '😅', k: 'sweat awkward' }, { ch: '😊', k: 'smile happy' },
  { ch: '😴', k: 'sleep tired' }, { ch: '😬', k: 'grimace yikes' },
  { ch: '👏', k: 'clap gg' }, { ch: '🙌', k: 'hands celebrate' },
  { ch: '✌️', k: 'peace victory' }, { ch: '🚀', k: 'rocket launch' },
  { ch: '🎮', k: 'game play' }, { ch: '🏆', k: 'trophy win' },
  { ch: '⚔️', k: 'sword battle' }, { ch: '🛡️', k: 'shield guard' },
  { ch: '💻', k: 'code pc' }, { ch: '🎧', k: 'headphone voice' },
  { ch: '☕', k: 'coffee break' }, { ch: '🌙', k: 'moon night' },
  { ch: '⭐', k: 'star' }, { ch: '💎', k: 'gem diamond' },
  { ch: '📌', k: 'pin' }, { ch: '🔔', k: 'bell' },
  { ch: '💬', k: 'chat' }, { ch: '👑', k: 'crown king' },
];

function ReactionQuickPicker({ onSelect }: { onSelect: (emoji: string) => void }) {
  const [q, setQ] = useState('');
  const clean = q.trim().toLowerCase();
  const filtered = clean
    ? REACTION_CHOICES.filter((e) => e.ch.includes(clean) || e.k.includes(clean))
    : REACTION_CHOICES;
  return (
    <div
      className="w-[276px] p-2 rounded-[12px] space-y-2"
      style={{
        backgroundColor: 'var(--surface-3)',
        border: '1px solid var(--border-default)',
        boxShadow: 'var(--shadow-popover)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <input
        type="text"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search emoji…"
        aria-label="Search reaction emoji"
        autoFocus
        className="w-full h-8 px-2.5 rounded-[7px] text-[12.5px] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
        style={{
          backgroundColor: 'var(--surface-1)',
          border: '1px solid var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      />
      <div className="grid grid-cols-6 gap-1 max-h-[210px] overflow-y-auto lc-scroll">
        {filtered.map((item) => (
          <Popover.Close asChild key={item.ch}>
            <button
              type="button"
              onClick={() => onSelect(item.ch)}
              title={item.k}
              className="flex items-center justify-center w-10 h-9 rounded-[7px] text-[19px] hover:bg-[var(--surface-4)] cursor-pointer"
            >
              {item.ch}
            </button>
          </Popover.Close>
        ))}
        {filtered.length === 0 && (
          <div className="col-span-6 py-4 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
            No emoji found
          </div>
        )}
      </div>
    </div>
  );
}

const SLASH_COMMANDS = [
  { cmd: '/poll', hint: 'Question | Option A | Option B' },
  { cmd: '/ping', hint: `Show RTT ping (${BRAND.regionLabel})` },
  { cmd: '/status', hint: 'Update your custom status' },
  { cmd: '/shrug', hint: 'Append ¯\\_(ツ)_/¯' },
];

const QUICK_EMOJIS = [
  { code: ':fire:', emoji: '🔥' },
  { code: ':thumbsup:', emoji: '👍' },
  { code: ':zap:', emoji: '⚡' },
  { code: ':rocket:', emoji: '🚀' },
  { code: ':eyes:', emoji: '👀' },
  { code: ':check:', emoji: '✅' },
];

function isImeComposing(e: ReactKeyboardEvent): boolean {
  const native = e.nativeEvent as KeyboardEvent;
  return Boolean(native.isComposing || native.keyCode === 229);
}

function isVoiceAttachment(att: MessageAttachment): boolean {
  if (att.kind === 'voice' || att.bucket === 'voice-messages') return true;
  if (att.mime && att.mime.toLowerCase().startsWith('audio/')) return true;
  const label = att.name || att.path || '';
  return AUDIO_EXT_RE.test(label);
}

function isImageAttachment(att: MessageAttachment): boolean {
  if (isVoiceAttachment(att)) return false;
  if (att.kind === 'image') return true;
  if (att.mime && att.mime.toLowerCase().startsWith('image/')) return true;
  const label = att.name || att.path || '';
  return IMAGE_EXT_RE.test(label);
}

function resolveAttachmentBucket(att: MessageAttachment): 'attachments' | 'voice-messages' {
  if (att.bucket === 'voice-messages' || att.bucket === 'attachments') return att.bucket;
  if (att.kind === 'voice') return 'voice-messages';
  const segs = (att.path || '').split('/').filter(Boolean);
  if (isVoiceAttachment(att) && segs.length >= 3) return 'voice-messages';
  return 'attachments';
}

function formatMsgTimeLabels(iso: string): { timestamp: number; timeLabel: string; dateLabel: string } {
  const d = new Date(iso);
  const hh = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, '0');
  return {
    timestamp: d.getTime(),
    timeLabel: `${hh % 12 || 12}:${mm} ${hh >= 12 ? 'PM' : 'AM'}`,
    dateLabel: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
  };
}

function formatHumanDateLabel(raw: string): string {
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return raw;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const target = new Date(year, month - 1, day);
  if (
    Number.isNaN(target.getTime()) ||
    target.getFullYear() !== year ||
    target.getMonth() !== month - 1 ||
    target.getDate() !== day
  ) {
    return raw;
  }
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (target.getTime() === today.getTime()) return 'Today';
  if (target.getTime() === yesterday.getTime()) return 'Yesterday';
  return target.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

function formatReactionTooltip(r: MessageReaction): string {
  const countLabel = r.count === 1 ? '1 reaction' : `${r.count} reactions`;
  return `${r.emoji} · ${countLabel} · ${r.reacted ? 'Click to remove' : 'Click to react'}`;
}

interface AttachmentThumbnailProps {
  attachment: MessageAttachment;
  getSignedUrl: (bucket: 'attachments' | 'voice-messages', path: string) => Promise<string | null>;
  onOpenLightbox: (url: string, att: MessageAttachment) => void;
}

function AttachmentItemView({ attachment, getSignedUrl, onOpenLightbox }: AttachmentThumbnailProps) {
  const [signedUrl, setSignedUrl] = useState<string | null>(() => {
    if (!attachment.url) return null;
    const safe = sanitizeUrl(attachment.url);
    if (safe) return safe;
    return attachment.url.startsWith('blob:') && isImageAttachment(attachment) ? attachment.url : null;
  });
  const [failed, setFailed] = useState(false);
  const offlineKey = attachment.path || attachment.url || '';
  const [pinnedOffline, setPinnedOffline] = useState(() => isMediaPinnedOffline(offlineKey));
  const [pinBusy, setPinBusy] = useState(false);

  const bucket = resolveAttachmentBucket(attachment);
  const isImage = isImageAttachment(attachment);
  const isVoice = isVoiceAttachment(attachment);
  const filename = attachment.name || attachment.path?.split('/').pop() || 'Attachment';
  const isVideo =
    (attachment.mime?.toLowerCase().startsWith('video/') ?? false) ||
    /\.(mp4|webm|mov|mkv|m4v)$/i.test(filename);

  useEffect(() => {
    return subscribeOfflineMedia(() => setPinnedOffline(isMediaPinnedOffline(offlineKey)));
  }, [offlineKey]);

  useEffect(() => {
    if (signedUrl || isVoice) return;
    let cancelled = false;
    const loadUrl = async () => {
      // Check offline cache first when offline or pinned
      if (offlineKey && (isMediaPinnedOffline(offlineKey) || (typeof navigator !== 'undefined' && !navigator.onLine))) {
        const localUrl = await getOfflineMediaBlobUrl(offlineKey, attachment.mime);
        if (!cancelled && localUrl) {
          setSignedUrl(localUrl);
          return;
        }
      }
      if (!attachment.path) return;
      const url = await getSignedUrl(bucket, attachment.path);
      if (cancelled) return;
      if (url) {
        setSignedUrl(url);
      } else {
        setFailed(true);
      }
    };
    void loadUrl();
    return () => {
      cancelled = true;
    };
  }, [attachment.mime, attachment.path, bucket, getSignedUrl, isVoice, offlineKey, signedUrl]);

  const handleToggleOfflinePin = async () => {
    if (pinBusy || !offlineKey) return;
    setPinBusy(true);
    try {
      if (pinnedOffline) {
        await unpinMediaOffline(offlineKey);
        setPinnedOffline(false);
        useAppStore.getState().addToast('Removed offline copy');
      } else {
        if (!signedUrl) {
          useAppStore.getState().addToast('Open media online first to save offline');
          return;
        }
        const res = await pinMediaOffline(offlineKey, signedUrl, { name: filename, mime: attachment.mime });
        if (res.ok) {
          setPinnedOffline(true);
          useAppStore.getState().addToast(`Saved offline (${formatBytes(res.sizeBytes || 0)})`);
        } else {
          useAppStore.getState().addToast(res.error || 'Could not save offline');
        }
      }
    } finally {
      setPinBusy(false);
    }
  };

  if (isVoice) {
    return (
      <VoiceMessagePlayer
        storagePath={attachment.path}
        bucket={bucket}
        directUrl={attachment.url}
        filename={filename}
        durationSec={attachment.durationSec}
      />
    );
  }

  if (isVideo && signedUrl) {
    return (
      <div
        className="mt-2 rounded-[10px] overflow-hidden max-w-[420px]"
        style={{ backgroundColor: '#000', border: '1px solid var(--border-subtle)' }}
      >
        <video
          src={signedUrl}
          controls
          playsInline
          preload="metadata"
          className="block max-h-[300px] w-full"
        />
      </div>
    );
  }

  if (isImage) {
    if (failed) {
      return (
        <div
          className="mt-2 inline-flex items-center gap-2 px-3 py-2 rounded-[8px] text-[12px]"
          style={{
            backgroundColor: 'var(--surface-1)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          <FileText size={14} strokeWidth={1.75} />
          <span className="truncate max-w-[200px]">{filename}</span>
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setSignedUrl(null);
            }}
            className="text-[11.5px] font-medium hover:underline cursor-pointer shrink-0"
            style={{ color: 'var(--accent)' }}
          >
            Retry
          </button>
        </div>
      );
    }
    if (!signedUrl) {
      return (
        <div
          className="mt-2 w-[220px] h-[140px] rounded-[10px] flex items-center justify-center"
          style={{
            backgroundColor: 'var(--surface-1)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          <Loader2 size={16} strokeWidth={1.75} className="animate-spin" />
        </div>
      );
    }
    const handleCopyImg = async () => {
      try {
        const mode = await copyImageUrlToClipboard(signedUrl);
        useAppStore.getState().addToast(mode === 'image' ? 'Image copied!' : 'Image link copied');
      } catch {
        void navigator.clipboard?.writeText(signedUrl);
        useAppStore.getState().addToast('Image link copied');
      }
    };

    const handleSaveImg = async () => {
      try {
        const res = await fetch(signedUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const savedPath = await saveDownloadFile(filename, blob);
        useAppStore.getState().addToast(`Saved to Downloads: ${savedPath.split(/[\\/]/).pop() || filename}`);
      } catch {
        void openSafeUrl(signedUrl);
      }
    };

    return (
      <ContextMenu.Root>
        <ContextMenu.Trigger asChild>
          <button
            type="button"
            onClick={() => onOpenLightbox(signedUrl, attachment)}
            aria-label={`Open ${filename}`}
            className="mt-2 block rounded-[10px] overflow-hidden cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
            style={{
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--surface-0)',
            }}
          >
            <img
              src={signedUrl}
              alt={filename}
              loading="lazy"
              decoding="async"
              onError={() => setFailed(true)}
              className="block max-h-[280px] max-w-[min(360px,100%)] w-auto h-auto object-contain"
            />
            {pinnedOffline && (
              <span
                title="Available offline"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium"
                style={{ color: '#4ADE80', backgroundColor: 'rgba(15,20,28,0.82)' }}
              >
                <Check size={10} /> Offline
              </span>
            )}
          </button>
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content
            className="lc-pop-in z-[95] w-52 p-1.5 rounded-[10px] focus:outline-none"
            style={{
              backgroundColor: 'var(--surface-3)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-popover)',
            }}
          >
            <ContextMenu.Item
              onSelect={() => void handleCopyImg()}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <Copy size={14} /> Copy Image
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() => void handleSaveImg()}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <ArrowDown size={14} /> Save Image
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() => void handleToggleOfflinePin()}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: pinnedOffline ? '#4ADE80' : 'var(--text-primary)' }}
            >
              <HardDriveDownload size={14} /> {pinnedOffline ? 'Remove Offline Copy' : 'Keep Available Offline'}
            </ContextMenu.Item>
            <ContextMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
            <ContextMenu.Item
              onSelect={() => {
                void navigator.clipboard?.writeText(signedUrl);
                useAppStore.getState().addToast('Media link copied');
              }}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <Link2 size={14} /> Copy Media Link
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() => void openSafeUrl(signedUrl)}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <ExternalLink size={14} /> Open Media Link
            </ContextMenu.Item>
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
    );
  }

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <button
          type="button"
          disabled={!signedUrl}
          onClick={() => {
            if (signedUrl) onOpenLightbox(signedUrl, attachment);
          }}
          className="mt-2 inline-flex items-center gap-2.5 px-3 py-2 rounded-[10px] max-w-[320px] text-left cursor-pointer hover:bg-[var(--surface-3)] disabled:opacity-65 disabled:cursor-default"
          style={{
            backgroundColor: 'var(--surface-1)',
            border: '1px solid var(--border-default)',
          }}
        >
          <div
            className="w-8 h-8 rounded-[7px] flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <FileText size={16} strokeWidth={1.75} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
              {filename}
            </div>
            <div className="text-[11px] tabular-nums flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
              <span>{attachment.sizeBytes ? formatBytes(attachment.sizeBytes) : (attachment.mime || 'File')}</span>
              {pinnedOffline && <span style={{ color: '#4ADE80' }}>• Saved offline</span>}
            </div>
          </div>
        </button>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          className="lc-pop-in z-[95] w-52 p-1.5 rounded-[10px] focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-3)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          <ContextMenu.Item
            onSelect={() => void handleToggleOfflinePin()}
            className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
            style={{ color: pinnedOffline ? '#4ADE80' : 'var(--text-primary)' }}
          >
            <HardDriveDownload size={14} /> {pinnedOffline ? 'Remove Offline Copy' : 'Keep Available Offline'}
          </ContextMenu.Item>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

interface InlineEditBoxProps {
  initialValue: string;
  onSave: (value: string) => void;
  onCancel: () => void;
}

function InlineEditBox({ initialValue, onSave, onCancel }: InlineEditBoxProps) {
  const [value, setValue] = useState(initialValue);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [value]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
  }, []);

  return (
    <div className="mt-1 space-y-1.5">
      <textarea
        ref={textareaRef}
        rows={1}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            e.nativeEvent.stopPropagation();
            onCancel();
            return;
          }
          if (e.key === 'Enter' && !e.shiftKey && !isImeComposing(e)) {
            e.preventDefault();
            const trimmed = value.trim();
            if (!trimmed) return;
            onSave(value);
          }
        }}
        aria-label="Edit message"
        className="w-full px-3 py-2 rounded-[8px] text-[13.5px] leading-snug resize-none focus:outline-none"
        style={{
          backgroundColor: 'var(--surface-0)',
          border: '1px solid var(--accent)',
          color: 'var(--text-primary)',
          maxHeight: '240px',
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        <span>Enter to save · Shift+Enter newline · Esc to cancel</span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="lc-press h-6 px-2.5 rounded-[6px] text-[11.5px] font-medium hover:bg-[var(--surface-4)] cursor-pointer"
            style={{
              backgroundColor: 'var(--surface-3)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!value.trim()}
            onClick={() => {
              if (value.trim()) onSave(value);
            }}
            className="lc-press h-6 px-2.5 rounded-[6px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-ink)',
            }}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

interface MessageRowAuthor {
  id: string;
  displayName: string;
  initials: string;
  avatarColor: string;
  roleColor?: string;
  avatarUrl?: string | null;
}

interface MessageRowProps {
  msg: ChatMessage;
  index: number;
  startOffset: number;
  showDate: boolean;
  showUnreadDivider: boolean;
  grouped: boolean;
  isHighlighted: boolean;
  isHovered: boolean;
  isEditing: boolean;
  isOwn: boolean;
  isOfflineQueued?: boolean;
  authUserId?: string | null;
  dmPeerUserId?: string;
  copied: boolean;
  author: MessageRowAuthor;
  avatarSize: number;
  attachments: MessageAttachment[];
  channelId: string;
  linkServerId: string;
  measureRef: (node: Element | null) => void;
  onHoverChange: (messageId: string | null) => void;
  getSignedUrl: (bucket: 'attachments' | 'voice-messages', path: string) => Promise<string | null>;
  onOpenLightbox: (url: string, att: MessageAttachment) => void;
  onOpenProfile: (userId: string) => void;
  onJump: (messageId: string) => void;
  onMissingReplyTarget: () => void;
  onStartEdit: (messageId: string) => void;
  onSaveEdit: (messageId: string, value: string) => void;
  onCancelEdit: () => void;
  onReply: (msg: ChatMessage) => void;
  onForward: (msg: ChatMessage) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onTogglePin: (messageId: string) => void;
  onOpenThread: (msg: ChatMessage) => void;
  onBookmark: (msg: ChatMessage) => void;
  onCopyLink: (url: string) => void;
  onCopyText: (text: string) => void;
  onCopyCode: (msgId: string, code: string) => void;
  onMarkUnread: (index: number) => void;
  onDelete: (messageId: string) => void;
  onVotePoll: (messageId: string, optionId: string) => void;
}

const MessageRow = memo(function MessageRow({
  msg,
  index,
  startOffset,
  showDate,
  showUnreadDivider,
  grouped,
  isHighlighted,
  isHovered,
  isEditing,
  isOwn,
  isOfflineQueued = false,
  authUserId,
  dmPeerUserId,
  copied,
  author,
  avatarSize,
  attachments,
  channelId,
  linkServerId,
  measureRef,
  onHoverChange,
  getSignedUrl,
  onOpenLightbox,
  onOpenProfile,
  onJump,
  onMissingReplyTarget,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
  onReply,
  onForward,
  onToggleReaction,
  onTogglePin,
  onOpenThread,
  onBookmark,
  onCopyLink,
  onCopyText,
  onCopyCode,
  onMarkUnread,
  onDelete,
  onVotePoll,
}: MessageRowProps) {
  const [reactOpen, setReactOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const isCipher = isEncryptedDmContent(msg.content);
  const [decryptedState, setDecryptedState] = useState<{ ok: boolean; text: string } | null>(() => {
    if (!isCipher) return null;
    const cached = getCachedDecryptedDm(msg.content);
    return cached !== undefined ? { ok: true, text: cached } : null;
  });

  useEffect(() => {
    if (!isCipher || !authUserId) {
      setDecryptedState(null);
      return;
    }
    let cancelled = false;
    void decryptDmCipherForView(authUserId, dmPeerUserId, msg.content).then((res) => {
      if (!cancelled) setDecryptedState(res);
    });
    return () => {
      cancelled = true;
    };
  }, [authUserId, dmPeerUserId, isCipher, msg.content]);

  const renderedText = isCipher
    ? decryptedState?.text ?? 'Decrypting…'
    : msg.content;
  const showActionPill = isHovered || reactOpen || moreOpen;
  const messageLink = `litecord://channels/${linkServerId}/${channelId}/${msg.id}`;
  const canEdit = isOwn && Boolean(msg.content) && !isCipher;

  return (
    <div
      data-index={index}
      data-message-row="true"
      ref={measureRef}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        transform: `translateY(${startOffset}px)`,
      }}
    >
      <div className="lc-msg-in">
      {showDate && (
        <div className="flex items-center gap-3 px-4 py-3 select-none">
          <div className="flex-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
          <span className="tabular-nums text-[11.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
            {formatHumanDateLabel(msg.dateLabel)}
          </span>
          <div className="flex-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
        </div>
      )}

      {showUnreadDivider && (
        <div className="flex items-center gap-2 px-4 py-1.5 select-none" role="separator" aria-label="New messages">
          <div className="flex-1 h-px" style={{ backgroundColor: 'var(--status-dnd)' }} />
          <span
            className="text-[11px] font-semibold uppercase tracking-[0.04em] px-1.5"
            style={{ color: 'var(--status-dnd)' }}
          >
            New messages
          </span>
          <div className="flex-1 h-px" style={{ backgroundColor: 'var(--status-dnd)' }} />
        </div>
      )}

      <ContextMenu.Root>
        <ContextMenu.Trigger asChild>
          <div
            onMouseEnter={() => onHoverChange(msg.id)}
            onMouseLeave={() => onHoverChange(null)}
            className={`group relative flex items-start gap-3.5 px-4 hover:bg-[var(--surface-3)]/55 ${isHovered ? 'z-20' : 'z-0'} ${isHighlighted ? 'bg-[var(--accent-soft)]' : ''}`}
            style={{
              contain: 'layout style',
              paddingTop: grouped ? 'var(--msg-tight-gap)' : 'var(--msg-group-gap)',
              paddingBottom: 'var(--msg-tight-gap)',
              backgroundColor: isHighlighted || msg.hasMention ? 'var(--accent-soft)' : undefined,
              borderLeft: isHighlighted || msg.hasMention ? '2px solid var(--accent)' : '2px solid transparent',
            }}
          >
            {/* Avatar / Hover Timestamp Gutter */}
            <div className="shrink-0 flex justify-center" style={{ width: 'var(--avatar-msg)' }}>
              {grouped ? (
                <span
                  className="opacity-0 group-hover:opacity-100 tabular-nums text-[11px] pt-1 select-none"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {msg.timeLabel.split(' ')[0]}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenProfile(msg.authorId)}
                  className="pt-0.5 cursor-pointer rounded-full"
                  aria-label={`Open ${author.displayName}'s profile`}
                >
                  <DecoratedAvatar
                    initials={author.initials}
                    imageUrl={author.avatarUrl}
                    color={author.avatarColor}
                    size={avatarSize}
                    ringBg="var(--surface-2)"
                    decorationId={useCosmeticsStore.getState().byUserId[msg.authorId]?.avatarDecorationId}
                  />
                </button>
              )}
            </div>

            {/* Body */}
            <div className="min-w-0 flex-1">
              {msg.replyTo && (
                <button
                  type="button"
                  onClick={() => {
                    if (msg.replyTo?.messageId) onJump(msg.replyTo.messageId);
                    else onMissingReplyTarget();
                  }}
                  className="flex items-center gap-1.5 text-[12px] mb-1 truncate hover:underline cursor-pointer text-left"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <CornerUpLeft size={12} strokeWidth={1.75} className="shrink-0" />
                  <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {msg.replyTo.authorName}
                  </span>
                  <span className="truncate">{msg.replyTo.snippet}</span>
                </button>
              )}

              {!grouped && (
                <div className="flex items-baseline gap-2 mb-0.5">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(msg.authorId)}
                    className="lc-role-name font-semibold hover:underline cursor-pointer"
                    style={{
                      fontSize: 'var(--font-author)',
                      color: author.roleColor || 'var(--text-primary)',
                    }}
                  >
                    {author.displayName}
                  </button>
                  <span className="tabular-nums text-[11.5px] font-medium" style={{ color: 'var(--text-muted)' }}>
                    {msg.timeLabel}
                  </span>
                  {msg.isPinned && (
                    <span
                      className="inline-flex items-center gap-1 text-[11px] font-medium"
                      style={{ color: 'var(--accent-warm)' }}
                    >
                      <Pin size={10} strokeWidth={1.75} /> Pinned
                    </span>
                  )}
                </div>
              )}

              {msg.content && !isEditing && !(
                attachments.length > 0 &&
                msg.content.trim().startsWith('📎 ') &&
                attachments.some((a) => {
                  const n = (a.name || '').trim();
                  return n.length > 0 && msg.content.trim() === `📎 ${n}`;
                })
              ) && (
                <div
                  className="selectable min-w-0 break-words whitespace-pre-wrap"
                  style={{
                    fontSize: 'calc(var(--font-msg) * var(--font-scale, 1))',
                    lineHeight: 'var(--font-msg-lh)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <RichText text={renderedText} />
                  {isCipher && (
                    <span
                      title={decryptedState?.ok ? 'End-to-end encrypted (AES-GCM-256)' : 'Encrypted payload — key unavailable'}
                      className="ml-1.5 inline-flex items-center gap-0.5 text-[10.5px] font-medium align-middle"
                      style={{ color: decryptedState?.ok ? '#4ADE80' : '#FBBF24' }}
                    >
                      <Lock size={10} /> E2EE
                    </span>
                  )}
                  {msg.isEdited && (
                    <span className="ml-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      (edited)
                    </span>
                  )}
                  {isOfflineQueued && (
                    <span className="ml-2 inline-flex items-center gap-1.5 align-middle">
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[10px] font-medium"
                        style={{ backgroundColor: 'rgba(229,160,48,0.14)', color: '#FBBF24', border: '1px solid rgba(229,160,48,0.32)' }}
                      >
                        <CloudOff size={10} /> Queued (Offline)
                      </span>
                      <button
                        type="button"
                        onClick={() => onStartEdit(msg.id)}
                        className="text-[10.5px] font-medium hover:underline cursor-pointer"
                        style={{ color: 'var(--accent)' }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(msg.id)}
                        className="text-[10.5px] font-medium hover:underline cursor-pointer"
                        style={{ color: 'var(--status-dnd)' }}
                      >
                        Cancel
                      </button>
                    </span>
                  )}
                </div>
              )}

              {isEditing && (
                <InlineEditBox
                  initialValue={msg.content}
                  onSave={(val) => onSaveEdit(msg.id, val)}
                  onCancel={onCancelEdit}
                />
              )}

              {attachments.length > 0 && (() => {
                const imgAtts = attachments.filter((a) => isImageAttachment(a) && !isVoiceAttachment(a));
                const otherAtts = attachments.filter((a) => !(isImageAttachment(a) && !isVoiceAttachment(a)));
                return (
                  <>
                    {imgAtts.length > 1 ? (
                      <div className="grid grid-cols-2 gap-1.5 max-w-[440px] mt-1">
                        {imgAtts.map((att, idx) => (
                          <AttachmentItemView
                            key={`${msg.id}-img-${idx}-${att.path || att.name || 'item'}`}
                            attachment={att}
                            getSignedUrl={getSignedUrl}
                            onOpenLightbox={onOpenLightbox}
                          />
                        ))}
                      </div>
                    ) : (
                      imgAtts.map((att, idx) => (
                        <AttachmentItemView
                          key={`${msg.id}-img-${idx}-${att.path || att.name || 'item'}`}
                          attachment={att}
                          getSignedUrl={getSignedUrl}
                          onOpenLightbox={onOpenLightbox}
                        />
                      ))
                    )}
                    {otherAtts.length > 0 && (
                      <div className="flex flex-col items-start gap-1">
                        {otherAtts.map((att, idx) => (
                          <AttachmentItemView
                            key={`${msg.id}-att-${idx}-${att.path || att.name || 'item'}`}
                            attachment={att}
                            getSignedUrl={getSignedUrl}
                            onOpenLightbox={onOpenLightbox}
                          />
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}

              {msg.codeBlock && (
                <div
                  className="mt-2 rounded-[10px] overflow-hidden max-w-2xl"
                  style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-subtle)' }}
                >
                  <div
                    className="flex items-center justify-between px-3 py-1.5 text-[11.5px] mono-font"
                    style={{ backgroundColor: 'var(--surface-1)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
                  >
                    <span>{msg.codeBlock.lang}</span>
                    <button
                      type="button"
                      onClick={() => onCopyCode(msg.id, msg.codeBlock!.code)}
                      className="inline-flex items-center gap-1.5 hover:text-[var(--text-primary)] cursor-pointer"
                      style={{ color: copied ? 'var(--status-online)' : undefined }}
                    >
                      {copied ? <Check size={12} strokeWidth={1.75} /> : <Copy size={12} strokeWidth={1.75} />}
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <pre className="selectable mono-font p-3 text-[12.5px] overflow-x-auto" style={{ color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    <code>{msg.codeBlock.code}</code>
                  </pre>
                </div>
              )}

              {msg.poll && (
                <PollCard poll={msg.poll} onVote={(optId) => onVotePoll(msg.id, optId)} />
              )}

              {msg.reactions && msg.reactions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {msg.reactions.map((r) => {
                    const tooltip = formatReactionTooltip(r);
                    return (
                      <LcTooltip key={r.emoji} label={tooltip}>
                        <button
                          type="button"
                          title={tooltip}
                          onClick={() => onToggleReaction(msg.id, r.emoji)}
                          className="lc-press inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[8px] text-[12.5px] tabular-nums cursor-pointer"
                          style={{
                            backgroundColor: r.reacted ? 'var(--accent-soft)' : 'var(--surface-3)',
                            border: `1px solid ${r.reacted ? 'var(--accent)' : 'var(--border-subtle)'}`,
                            color: r.reacted ? 'var(--accent)' : 'var(--text-secondary)',
                          }}
                        >
                          <span>{r.emoji}</span>
                          <span className="font-medium text-[12px]">{r.count}</span>
                        </button>
                      </LcTooltip>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Single Clean Elevated Floating Hover Pill — anchored ABOVE row so it never covers text or flickers! */}
            {showActionPill && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="lc-glass-float flex items-center gap-0.5 absolute right-2 -top-4 p-0.5 rounded-[9px] z-30 pointer-events-auto"
              style={{
                backgroundColor: 'var(--surface-3)',
                border: '1px solid var(--border-default)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              {(['😂', '💀', '❤️', '✅'] as const).map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => onToggleReaction(msg.id, em)}
                  aria-label={`React with ${em}`}
                  title={`React ${em}`}
                  className="flex items-center justify-center w-7 h-7 rounded-[6px] text-[14px] hover:bg-[var(--surface-4)] cursor-pointer"
                >
                  {em}
                </button>
              ))}
              <span className="w-px h-4 mx-0.5" style={{ backgroundColor: 'var(--border-subtle)' }} />
              <Popover.Root open={reactOpen} onOpenChange={setReactOpen}>
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    aria-label="Add reaction"
                    title="Add reaction"
                    className="flex items-center justify-center w-7 h-7 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <SmilePlus size={14} strokeWidth={1.75} />
                  </button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    side="top"
                    align="end"
                    sideOffset={6}
                    className="lc-pop-in z-[96] rounded-[12px] focus:outline-none"
                  >
                    <ReactionQuickPicker onSelect={(emoji) => { onToggleReaction(msg.id, emoji); setReactOpen(false); }} />
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
              <LcTooltip label="Reply">
                <button
                  type="button"
                  onClick={() => onReply(msg)}
                  aria-label="Reply"
                  className="flex items-center justify-center w-8 h-8 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <CornerUpLeft size={15} strokeWidth={1.75} />
                </button>
              </LcTooltip>
              <LcTooltip label="Open thread">
                <button
                  type="button"
                  onClick={() => onOpenThread(msg)}
                  aria-label="Start or view thread"
                  className="flex items-center justify-center w-8 h-8 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <MessageSquarePlus size={15} strokeWidth={1.75} />
                </button>
              </LcTooltip>
              {canEdit && (
                <LcTooltip label="Edit message">
                  <button
                    type="button"
                    onClick={() => onStartEdit(msg.id)}
                    aria-label="Edit message"
                    className="flex items-center justify-center w-8 h-8 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <Pencil size={15} strokeWidth={1.75} />
                  </button>
                </LcTooltip>
              )}
              <DropdownMenu.Root open={moreOpen} onOpenChange={setMoreOpen}>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    aria-label="More message actions"
                    className="flex items-center justify-center w-8 h-8 rounded-[6px] hover:bg-[var(--surface-4)] cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <MoreHorizontal size={15} strokeWidth={1.75} />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={6}
                    className="lc-pop-in lc-glass-float w-48 p-1.5 rounded-[10px] z-50"
                  >
                    <DropdownMenu.Item
                      onSelect={() => onForward(msg)}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Forward size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                      Forward
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => onTogglePin(msg.id)}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Pin size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                      {msg.isPinned ? 'Unpin' : 'Pin message'}
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => onBookmark(msg)}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Bookmark size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                      Save to Notes
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => onMarkUnread(index)}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <MailOpen size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                      Mark Unread
                    </DropdownMenu.Item>
                    {canEdit && (
                      <DropdownMenu.Item
                        onSelect={() => onStartEdit(msg.id)}
                        className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <Pencil size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                        Edit message
                      </DropdownMenu.Item>
                    )}
                    <DropdownMenu.Item
                      onSelect={() => onCopyLink(messageLink)}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Link2 size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                      Copy Message Link
                    </DropdownMenu.Item>
                    {msg.content && (
                      <DropdownMenu.Item
                        onSelect={() => onCopyText(msg.content)}
                        className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        <Copy size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                        Copy text
                      </DropdownMenu.Item>
                    )}
                    {isOwn && (
                      <>
                        <DropdownMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                        <DropdownMenu.Item
                          onSelect={() => onDelete(msg.id)}
                          className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                          style={{ color: 'var(--status-dnd)' }}
                        >
                          <Trash2 size={14} strokeWidth={1.75} />
                          Delete
                        </DropdownMenu.Item>
                      </>
                    )}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            </div>
            )}
          </div>
        </ContextMenu.Trigger>

        {/* Right-Click Context Menu */}
        <ContextMenu.Portal>
          <ContextMenu.Content
            className="lc-pop-in lc-glass-float w-52 p-1.5 rounded-[10px] z-50"
          >
            <ContextMenu.Item
              onSelect={() => onReply(msg)}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <CornerUpLeft size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              Reply
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() => onForward(msg)}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <Forward size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              Forward
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() => onToggleReaction(msg.id, '👍')}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <SmilePlus size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              Add reaction
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() => onTogglePin(msg.id)}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <Pin size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              {msg.isPinned ? 'Unpin' : 'Pin message'}
            </ContextMenu.Item>
            <ContextMenu.Item
              onSelect={() => {
                void saveMessageToVault({
                  channelId,
                  messageId: msg.id,
                  authorName: author?.displayName || 'Member',
                  content: msg.content || '',
                }).then((ok) => useAppStore.getState().addToast(ok ? 'Saved to Vault!' : 'Could not save to Vault.'));
              }}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--accent)' }}
            >
              <Bookmark size={14} strokeWidth={1.75} />
              Save to Vault
            </ContextMenu.Item>
            {msg.content?.trim() && (
              <ContextMenu.Item
                onSelect={() => {
                  void translateMessageText(msg.content)
                    .then((res) => useAppStore.getState().addToast(`[${res.targetLang.toUpperCase()}] ${res.translated}`))
                    .catch((err) => useAppStore.getState().addToast(err instanceof Error ? err.message : 'Translation failed.'));
                }}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <Sparkles size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Translate (BN ↔ EN)
              </ContextMenu.Item>
            )}
            <ContextMenu.Item
              onSelect={() => onBookmark(msg)}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <Bookmark size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              Save to Notes
            </ContextMenu.Item>
            <ContextMenu.Sub>
              <ContextMenu.SubTrigger
                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <Clock size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Remind Me
              </ContextMenu.SubTrigger>
              <ContextMenu.Portal>
                <ContextMenu.SubContent
                  sideOffset={6}
                  className="lc-pop-in lc-glass-float w-40 p-1.5 rounded-[10px] z-[96]"
                >
                  {[
                    { label: 'In 15 min', ms: 15 * 60_000 },
                    { label: 'In 1 hour', ms: 60 * 60_000 },
                    { label: 'In 3 hours', ms: 3 * 60 * 60_000 },
                    { label: 'Tomorrow', ms: 24 * 60 * 60_000 },
                  ].map((opt) => (
                    <ContextMenu.Item
                      key={opt.label}
                      onSelect={() => {
                        addMessageReminder(channelId, msg.id, msg.content || 'Attachment', opt.ms);
                        useAppStore.getState().addToast(`Reminder set: ${opt.label}`);
                      }}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {opt.label}
                    </ContextMenu.Item>
                  ))}
                </ContextMenu.SubContent>
              </ContextMenu.Portal>
            </ContextMenu.Sub>
            <ContextMenu.Item
              onSelect={() => onMarkUnread(index)}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <MailOpen size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              Mark Unread
            </ContextMenu.Item>
            {canEdit && (
              <ContextMenu.Item
                onSelect={() => onStartEdit(msg.id)}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <Pencil size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Edit message
              </ContextMenu.Item>
            )}
            <ContextMenu.Item
              onSelect={() => onCopyLink(messageLink)}
              className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <Link2 size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
              Copy Message Link
            </ContextMenu.Item>
            {msg.content && (
              <ContextMenu.Item
                onSelect={() => onCopyText(msg.content)}
                className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <Copy size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                Copy text
              </ContextMenu.Item>
            )}
            {isOwn && (
              <>
                <ContextMenu.Separator className="my-1 h-px" style={{ backgroundColor: 'var(--border-subtle)' }} />
                <ContextMenu.Item
                  onSelect={() => onDelete(msg.id)}
                  className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                  style={{ color: 'var(--status-dnd)' }}
                >
                  <Trash2 size={14} strokeWidth={1.75} />
                  Delete
                </ContextMenu.Item>
              </>
            )}
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      </div>
    </div>
  );
});

export function MessagePane({
  channelId,
  compact = false,
  onLoadOlder,
  hasMoreHistory,
  slowmodeSeconds: slowmodeProp,
  lastReadMessageId: lastReadProp,
}: MessagePaneProps) {
  const storeMessages = useAppStore((s) => s.messagesByChannel[channelId]) ?? EMPTY_MESSAGES;
  const channels = useAppStore((s) => s.channels);
  const dms = useAppStore((s) => s.dms);
  const usersById = useAppStore((s) => s.usersById);
  const serverMembersById = useAppStore((s) => s.serverMembersById);
  const serverOwners = useAppStore((s) => s.serverOwners);
  const authUserId = useAppStore((s) => s.authUserId);
  const ongoingCallsByChannel = useAppStore((s) => s.ongoingCallsByChannel);
  const presenceByUserId = useAppStore((s) => s.presenceByUserId);
  const activeCall = useAppStore((s) => s.activeCall);
  const incomingCall = useAppStore((s) => s.incomingCall);
  const replyTarget = useAppStore((s) => s.replyTarget);
  const jumpMessageId = useAppStore((s) => s.jumpMessageId);
  const typingUsers = useAppStore((s) => s.typingUsers);
  const pingMs = useAppStore((s) => s.pingMs);
  const density = useAppStore((s) => s.density);

  const sendMessage = useAppStore((s) => s.sendMessage);
  const editMessage = useAppStore((s) => s.editMessage);
  const deleteMessage = useAppStore((s) => s.deleteMessage);
  const setReplyTarget = useAppStore((s) => s.setReplyTarget);
  const setJumpMessageId = useAppStore((s) => s.setJumpMessageId);
  const toggleReaction = useAppStore((s) => s.toggleReaction);
  const togglePin = useAppStore((s) => s.togglePin);
  const votePoll = useAppStore((s) => s.votePoll);
  const addBookmark = useAppStore((s) => s.addBookmark);
  const markChannelUnread = useAppStore((s) => s.markChannelUnread);
  const setActiveThreadMessage = useAppStore((s) => s.setActiveThreadMessage);
  const setLightboxAttachment = useAppStore((s) => s.setLightboxAttachment);
  const setCustomStatusText = useAppStore((s) => s.setCustomStatusText);
  const setProfilePopoverUserId = useAppStore((s) => s.setProfilePopoverUserId);
  const joinVoiceChannel = useAppStore((s) => s.joinVoiceChannel);
  const setIncomingCall = useAppStore((s) => s.setIncomingCall);
  const addToast = useAppStore((s) => s.addToast);

  const [draft, setDraft] = useState(() => getDraft(channelId));
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [activePopupIndex, setActivePopupIndex] = useState(0);
  const [popupDismissedForDraft, setPopupDismissedForDraft] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [pollModalOpen, setPollModalOpen] = useState(false);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [voiceRecorderOpen, setVoiceRecorderOpen] = useState(false);
  const [uploadHint, setUploadHint] = useState<string | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<Array<{
    id: string;
    blob: Blob;
    fileName: string;
    mimeType: string;
    originalBytes: number;
    finalBytes: number;
    wasCompressed: boolean;
    previewUrl: string | null;
  }>>([]);
  const [sendingAttachments, setSendingAttachments] = useState(false);
  const pendingAttRef = useRef(pendingAttachments);
  pendingAttRef.current = pendingAttachments;
  useEffect(() => {
    return () => {
      pendingAttRef.current.forEach((p) => {
        if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
      });
    };
  }, []);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [hoveredMsgId, setHoveredMsgId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);

  // Older history state (prepended cleanly with scroll-anchor preservation)
  const [olderMessages, setOlderMessages] = useState<ChatMessage[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [localHasMoreOlder, setLocalHasMoreOlder] = useState(true);

  // Unread divider + new-while-scrolled-up counter
  const [unreadDividerAfterId, setUnreadDividerAfterId] = useState<string | null>(null);
  const [newWhileScrolledUp, setNewWhileScrolledUp] = useState(0);

  // Slowmode state
  const [remoteSlowmodeSec, setRemoteSlowmodeSec] = useState(0);
  const [slowmodeRemaining, setSlowmodeRemaining] = useState(0);

  // Attachment metadata map (for inline signed-URL previews & voice players)
  const [attachmentsByMsgId, setAttachmentsByMsgId] = useState<Record<string, MessageAttachment[]>>({});
  const attachmentsByMsgIdRef = useRef<Record<string, MessageAttachment[]>>({});
  attachmentsByMsgIdRef.current = attachmentsByMsgId;

  // Announcement channel RBAC (fail-closed for non-owners/non-mods!)
  const [announcementCanPost, setAnnouncementCanPost] = useState(false);

  const fileRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const didInitScroll = useRef<string | null>(null);
  const atBottomRef = useRef(true);
  const prevMsgCountRef = useRef(0);
  const prevFirstMsgIdRef = useRef<string | null>(null);
  const scrollAnchorRef = useRef<{ scrollHeight: number; scrollTop: number; firstMsgId: string | null } | null>(null);
  const loadingOlderRef = useRef(false);
  const signedUrlCacheRef = useRef<Map<string, { url: string; expiresAt: number }>>(new Map());
  const signedUrlInflightRef = useRef<Map<string, Promise<string | null>>>(new Map());
  const fetchedAttIdsRef = useRef<Set<string>>(new Set());
  const activeChannelIdRef = useRef(channelId);
  activeChannelIdRef.current = channelId;
  const lastMarkedReadRef = useRef<string | null>(null);
  const slowmodeTimerRef = useRef<number | null>(null);

  const currentServerChannel = useMemo(
    () => channels.find((c) => c.id === channelId) ?? null,
    [channels, channelId],
  );
  const isServerChannel = Boolean(currentServerChannel);
  const isAnnouncementChannel = currentServerChannel?.kind === 'announcement';
  const activeChannelServerId = currentServerChannel?.serverId ?? '';
  const isChannelOwner = Boolean(
    authUserId && activeChannelServerId && serverOwners[activeChannelServerId] === authUserId,
  );
  const effectiveSlowmodeSec = slowmodeProp ?? remoteSlowmodeSec;

  const activeDm = useMemo(
    () => (isServerChannel ? null : dms.find((d) => d.id === channelId) ?? null),
    [isServerChannel, dms, channelId],
  );
  const dmPeerUserId = activeDm && !activeDm.isGroup ? activeDm.otherUserId : undefined;
  const isOffline = useOfflineStore((s) => s.isOffline);
  const [offlineOutboxKeys, setOfflineOutboxKeys] = useState<Set<string>>(() => new Set());
  const [voiceDrafts, setVoiceDrafts] = useState<OfflineVoiceDraft[]>(() =>
    listOfflineVoiceDrafts(channelId, authUserId ?? undefined),
  );

  useEffect(() => {
    setVoiceDrafts(listOfflineVoiceDrafts(channelId, authUserId ?? undefined));
    const unsub = subscribeOfflineMedia(() => {
      setVoiceDrafts(listOfflineVoiceDrafts(channelId, authUserId ?? undefined));
    });
    return unsub;
  }, [channelId, authUserId]);

  useEffect(() => {
    if (!authUserId) {
      setOfflineOutboxKeys(new Set());
      return;
    }
    let cancelled = false;
    void listOfflineOutbox(authUserId).then((items) => {
      if (cancelled) return;
      setOfflineOutboxKeys(new Set(items.filter((x) => x.channel_id === channelId).map((x) => x.idempotency_key)));
    });
    return () => {
      cancelled = true;
    };
  }, [authUserId, channelId, isOffline, storeMessages.length]);

  // Persistent DM "Ongoing Call" detection (via ongoingCallsByChannel OR live presence)
  const ongoingCallInfo = ongoingCallsByChannel[channelId];
  const ongoingParticipantIds = useMemo(() => {
    if (!activeDm) return [];
    const seen = new Set<string>();
    const ids: string[] = [];
    if (ongoingCallInfo?.participants) {
      for (const uid of ongoingCallInfo.participants) {
        if (uid && !seen.has(uid)) {
          seen.add(uid);
          ids.push(uid);
        }
      }
    }
    for (const [uid, entry] of Object.entries(presenceByUserId)) {
      if (uid !== authUserId && entry?.voiceChannelId === channelId && !seen.has(uid)) {
        seen.add(uid);
        ids.push(uid);
      }
    }
    return ids;
  }, [activeDm, ongoingCallInfo, presenceByUserId, authUserId, channelId]);

  const showOngoingDmCallBar = Boolean(
    activeDm &&
      (ongoingCallInfo || ongoingParticipantIds.length > 0) &&
      (!activeCall || activeCall.channelId !== channelId),
  );
  const isIncomingRingingHere = Boolean(incomingCall && incomingCall.channelId === channelId);

  // Enforce Announcement channel read-only permissions (matches Postgres RLS 0015; fail-closed)
  useEffect(() => {
    if (!isAnnouncementChannel) {
      setAnnouncementCanPost(true);
      return;
    }
    if (isChannelOwner) {
      setAnnouncementCanPost(true);
      return;
    }
    setAnnouncementCanPost(false);
    if (!authUserId || !isUuid(activeChannelServerId)) return;

    let cancelled = false;
    void Promise.all([
      fetchServerRolesRemote(activeChannelServerId),
      fetchServerMembersRemote(activeChannelServerId),
    ])
      .then(([roles, members]) => {
        if (cancelled) return;
        const self = members.find((m) => m.user_id === authUserId);
        if (!self) {
          setAnnouncementCanPost(false);
          return;
        }
        const assignedIds = new Set(self.role_ids);
        const roleLikes = roles
          .filter((r) => r.is_default || assignedIds.has(r.id))
          .map((r) => {
            let bits = 0n;
            try {
              bits = BigInt(r.permissions || '0');
            } catch {
              bits = 0n;
            }
            return { id: r.id, position: r.position, permissions: bits };
          });
        const base = computeBasePermissions(false, roleLikes);
        const allowed =
          hasPerm(base, PERM.ADMINISTRATOR) ||
          hasPerm(base, PERM.MANAGE_MESSAGES) ||
          hasPerm(base, PERM.MANAGE_CHANNELS);
        setAnnouncementCanPost(allowed);
      })
      .catch(() => {
        if (!cancelled) setAnnouncementCanPost(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isAnnouncementChannel, isChannelOwner, authUserId, activeChannelServerId]);

  const canPostInChannel = !isAnnouncementChannel || announcementCanPost;

  const meta = useMemo(() => {
    if (currentServerChannel) {
      return { name: `#${currentServerChannel.name}`, placeholder: `Message #${currentServerChannel.name}` };
    }
    const dm = dms.find((d) => d.id === channelId);
    if (dm) return { name: dm.name, placeholder: `Message ${dm.name}` };
    return { name: channelId, placeholder: 'Message' };
  }, [channelId, currentServerChannel, dms]);

  // Unified draft persistence helper (used for typing, slash commands, emoji, mentions, clear)
  const setDraftAndPersist = useCallback(
    (next: string | ((prev: string) => string)) => {
      setDraft((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        if (resolved.trim()) {
          saveDraft(channelId, resolved);
          if (authUserId && isUuid(channelId)) {
            realtimeManager.emitTyping(channelId, authUserId);
          }
        } else {
          clearDraft(channelId);
        }
        return resolved;
      });
    },
    [authUserId, channelId],
  );

  // Reset per-channel state and clear signed-URL cache safely on channel switch
  useEffect(() => {
    setDraft(getDraft(channelId));
    setEditingMsgId(null);
    setActivePopupIndex(0);
    setPopupDismissedForDraft(null);
    setVoiceRecorderOpen(false);
    setEmojiOpen(false);
    setOlderMessages([]);
    setLoadingOlder(false);
    setLocalHasMoreOlder(true);
    setNewWhileScrolledUp(0);
    setUnreadDividerAfterId(lastReadProp ?? null);
    setRemoteSlowmodeSec(0);
    setSlowmodeRemaining(0);
    setAttachmentsByMsgId({});
    pendingAttRef.current.forEach((p) => {
      if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
    });
    setPendingAttachments([]);
    atBottomRef.current = true;
    setAtBottom(true);
    loadingOlderRef.current = false;
    scrollAnchorRef.current = null;
    prevMsgCountRef.current = 0;
    prevFirstMsgIdRef.current = null;
    lastMarkedReadRef.current = null;
    fetchedAttIdsRef.current.clear();
    signedUrlCacheRef.current.clear();
    signedUrlInflightRef.current.clear();
    if (slowmodeTimerRef.current !== null) {
      window.clearInterval(slowmodeTimerRef.current);
      slowmodeTimerRef.current = null;
    }
  }, [channelId, lastReadProp]);

  // Clean up caches and timers on unmount
  useEffect(() => {
    const cache = signedUrlCacheRef.current;
    const inflight = signedUrlInflightRef.current;
    return () => {
      cache.clear();
      inflight.clear();
      if (slowmodeTimerRef.current !== null) {
        window.clearInterval(slowmodeTimerRef.current);
        slowmodeTimerRef.current = null;
      }
    };
  }, []);

  // Fetch channel slowmode_seconds & read_states once per UUID channel when props not provided
  useEffect(() => {
    if (!authUserId || !isUuid(channelId)) return;
    const sb = getSupabase();
    if (!sb) return;
    let cancelled = false;

    if (slowmodeProp === undefined && isServerChannel) {
      void sb
        .from('channels')
        .select('slowmode_seconds')
        .eq('id', channelId)
        .maybeSingle()
        .then(({ data }) => {
          if (!cancelled && data && typeof data.slowmode_seconds === 'number') {
            setRemoteSlowmodeSec(Math.max(0, data.slowmode_seconds));
          }
        });
    }

    if (lastReadProp === undefined) {
      void sb
        .from('read_states')
        .select('last_read_message_id')
        .eq('user_id', authUserId)
        .eq('channel_id', channelId)
        .maybeSingle()
        .then(({ data }) => {
          if (!cancelled && data?.last_read_message_id) {
            setUnreadDividerAfterId(data.last_read_message_id as string);
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [authUserId, channelId, isServerChannel, slowmodeProp, lastReadProp]);

  // Merge older history + store messages, dedupe, and strictly isolate out thread replies
  const messages = useMemo<ChatMessage[]>(() => {
    const seen = new Set<string>();
    const merged: ChatMessage[] = [];
    for (const m of olderMessages) {
      const extra = m as MessageWithExtras;
      if (extra.threadParentId || extra.thread_parent_id) continue;
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      merged.push(m);
    }
    for (const m of storeMessages) {
      const extra = m as MessageWithExtras;
      if (extra.threadParentId || extra.thread_parent_id) continue;
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      merged.push(m);
    }
    return merged;
  }, [olderMessages, storeMessages]);

  // Auto-grow multiline composer cleanly up to 144px max height
  useLayoutEffect(() => {
    const el = composerInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [draft, voiceRecorderOpen]);

  // Clear unread divider if lastReadMessageId is the latest message already
  const unreadDividerMsgId = useMemo(() => {
    if (!unreadDividerAfterId || messages.length === 0) return null;
    if (unreadDividerAfterId === '__start__') return messages[0]?.id ?? null;
    const idx = messages.findIndex((m) => m.id === unreadDividerAfterId);
    if (idx < 0 || idx >= messages.length - 1) return null;
    return messages[idx + 1]?.id ?? null;
  }, [messages, unreadDividerAfterId]);

  // Cached short-lived signed URL helper (dedupes concurrent fetches)
  const getSignedUrl = useCallback(
    async (bucket: 'attachments' | 'voice-messages', path: string): Promise<string | null> => {
      const cacheKey = `${bucket}:${path}`;
      const cached = signedUrlCacheRef.current.get(cacheKey);
      if (cached && cached.expiresAt > Date.now() + SIGNED_URL_BUFFER_MS) {
        return cached.url;
      }
      const existing = signedUrlInflightRef.current.get(cacheKey);
      if (existing) return existing;

      const sb = getSupabase();
      if (!sb) return null;

      const promise = (async () => {
        try {
          const { data, error } = await sb.storage
            .from(bucket)
            .createSignedUrl(path, SIGNED_URL_TTL_SEC);
          if (error || !data?.signedUrl) return null;
          const safe = sanitizeUrl(data.signedUrl);
          if (!safe) return null;
          signedUrlCacheRef.current.set(cacheKey, {
            url: safe,
            expiresAt: Date.now() + SIGNED_URL_TTL_SEC * 1000,
          });
          return safe;
        } finally {
          signedUrlInflightRef.current.delete(cacheKey);
        }
      })();

      signedUrlInflightRef.current.set(cacheKey, promise);
      return promise;
    },
    [],
  );

  // Batch-fetch JSONB attachment metadata for messages flagged hasAttachment (race-free, zero poisoned refs!)
  useEffect(() => {
    if (!authUserId || !isUuid(channelId)) return;
    const missingIds: string[] = [];
    for (const m of messages) {
      if (!m.hasAttachment || !isUuid(m.id)) continue;
      const extra = m as MessageWithExtras;
      if (Array.isArray(extra.attachmentsJson) && extra.attachmentsJson.length > 0) continue;
      if (Array.isArray(extra.attachments) && extra.attachments.length > 0) continue;
      if (attachmentsByMsgIdRef.current[m.id]) continue;
      if (fetchedAttIdsRef.current.has(m.id)) continue;
      missingIds.push(m.id);
    }
    if (missingIds.length === 0) return;

    const sb = getSupabase();
    if (!sb) return;
    const batchIds = missingIds.slice(0, 60);
    for (const id of batchIds) fetchedAttIdsRef.current.add(id);

    const requestChannelId = channelId;
    void sb
      .from('messages')
      .select('id,attachments')
      .in('id', batchIds)
      .then(({ data, error }) => {
        if (error) {
          for (const id of batchIds) fetchedAttIdsRef.current.delete(id);
          return;
        }
        if (!data || activeChannelIdRef.current !== requestChannelId) {
          for (const id of batchIds) fetchedAttIdsRef.current.delete(id);
          return;
        }
        const patch: Record<string, MessageAttachment[]> = {};
        for (const row of data) {
          const mid = row.id as string;
          if (Array.isArray(row.attachments) && row.attachments.length > 0) {
            patch[mid] = row.attachments as MessageAttachment[];
          }
        }
        if (Object.keys(patch).length > 0) {
          setAttachmentsByMsgId((prev) => ({ ...prev, ...patch }));
        }
      }, () => {
        for (const id of batchIds) fetchedAttIdsRef.current.delete(id);
      });
  }, [authUserId, channelId, messages]);

  const markReadLatest = useCallback(
    (latestMsgId?: string) => {
      if (!authUserId || !isUuid(channelId)) return;
      if (!latestMsgId || !isUuid(latestMsgId)) return;
      if (lastMarkedReadRef.current === latestMsgId) return;
      const sb = getSupabase();
      if (!sb) return;
      lastMarkedReadRef.current = latestMsgId;
      void sb.rpc('mark_channel_read', {
        p_channel_id: channelId,
        p_last_read_message_id: latestMsgId,
      });
    },
    [authUserId, channelId],
  );

  const startSlowmodeCooldown = useCallback(() => {
    if (effectiveSlowmodeSec <= 0 || isChannelOwner) return;
    if (slowmodeTimerRef.current !== null) {
      window.clearInterval(slowmodeTimerRef.current);
      slowmodeTimerRef.current = null;
    }
    const expiresAt = Date.now() + effectiveSlowmodeSec * 1000;
    setSlowmodeRemaining(effectiveSlowmodeSec);
    slowmodeTimerRef.current = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setSlowmodeRemaining(left);
      if (left <= 0 && slowmodeTimerRef.current !== null) {
        window.clearInterval(slowmodeTimerRef.current);
        slowmodeTimerRef.current = null;
      }
    }, 500);
  }, [effectiveSlowmodeSec, isChannelOwner]);

  const virtualizer = useVirtualizer({
    count: messages.length,
    getItemKey: (index) => messages[index]?.id ?? index,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      const msg = messages[index];
      if (!msg) return 52;
      let est = 48;
      if (/:sticker_[a-z0-9_-]+:/i.test(msg.content)) est += 108;
      if (msg.replyTo) est += 22;
      if (msg.codeBlock) est += 128;
      if (msg.poll) est += 210;
      if (msg.hasAttachment) est += 120;
      if (msg.reactions?.length) est += 32;
      if (msg.content.length > 95) est += 22;
      const prev = messages[index - 1];
      if (
        prev &&
        prev.authorId === msg.authorId &&
        prev.dateLabel === msg.dateLabel &&
        msg.timestamp - prev.timestamp < 300_000 &&
        !msg.replyTo
      ) {
        est -= 16;
      }
      if (prev && prev.dateLabel !== msg.dateLabel) est += 32;
      if (unreadDividerMsgId && msg.id === unreadDividerMsgId) est += 26;
      return est;
    },
    overscan: 6,
  });

  // Load older messages while capturing scroll anchor so viewport NEVER jumps
  const canShowLoadOlder =
    messages.length > 0 &&
    (hasMoreHistory !== undefined ? hasMoreHistory : Boolean(onLoadOlder || (localHasMoreOlder && authUserId && isUuid(channelId))));

  const handleLoadOlder = useCallback(async () => {
    if (loadingOlderRef.current || !canShowLoadOlder) return;
    const el = scrollRef.current;
    if (el) {
      scrollAnchorRef.current = {
        scrollHeight: el.scrollHeight,
        scrollTop: el.scrollTop,
        firstMsgId: messages[0]?.id ?? null,
      };
    }

    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      if (onLoadOlder) {
        const more = await onLoadOlder();
        if (more === false) setLocalHasMoreOlder(false);
        return;
      }

      const sb = getSupabase();
      const oldest = messages[0];
      if (!sb || !oldest || !authUserId || !isUuid(channelId)) {
        setLocalHasMoreOlder(false);
        return;
      }

      const cursorIso = new Date(oldest.timestamp).toISOString();
      const { data: rows, error } = await sb
        .from('messages')
        .select('id,channel_id,author_id,content,attachments,is_pinned,edited_at,created_at')
        .eq('channel_id', channelId)
        .is('thread_parent_id', null)
        .is('deleted_at', null)
        .lt('created_at', cursorIso)
        .order('created_at', { ascending: false })
        .limit(OLDER_PAGE_SIZE);

      if (error || !rows || rows.length === 0) {
        setLocalHasMoreOlder(false);
        return;
      }

      if (rows.length < OLDER_PAGE_SIZE) {
        setLocalHasMoreOlder(false);
      }

      const attPatch: Record<string, MessageAttachment[]> = {};
      const parsed: ChatMessage[] = rows
        .slice()
        .reverse()
        .map((m) => {
          const t = formatMsgTimeLabels(m.created_at as string);
          const atts = Array.isArray(m.attachments) ? (m.attachments as MessageAttachment[]) : [];
          if (atts.length > 0) attPatch[m.id as string] = atts;
          return {
            id: m.id as string,
            channelId: m.channel_id as string,
            authorId: m.author_id as string,
            content: (m.content as string) || '',
            timestamp: t.timestamp,
            timeLabel: t.timeLabel,
            dateLabel: t.dateLabel,
            isPinned: Boolean(m.is_pinned),
            isEdited: Boolean(m.edited_at),
            hasAttachment: atts.length > 0,
            attachmentName: atts[0]?.name,
          };
        });

      if (Object.keys(attPatch).length > 0) {
        setAttachmentsByMsgId((prev) => ({ ...prev, ...attPatch }));
      }
      setOlderMessages((prev) => [...parsed, ...prev]);
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [authUserId, canShowLoadOlder, channelId, messages, onLoadOlder]);

  // Preserve scroll position when older messages are prepended
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const anchor = scrollAnchorRef.current;
    const firstId = messages[0]?.id ?? null;
    if (el && anchor && firstId && anchor.firstMsgId && firstId !== anchor.firstMsgId) {
      const delta = el.scrollHeight - anchor.scrollHeight;
      if (delta > 0) {
        el.scrollTop = anchor.scrollTop + delta;
      }
      scrollAnchorRef.current = null;
    }
  }, [messages]);

  // Initial scroll to bottom + conditional bottom-follow (NEVER yank user when scrolled up)
  useEffect(() => {
    if (messages.length === 0) return;
    const firstId = messages[0]?.id ?? null;
    const prevCount = prevMsgCountRef.current;
    const prevFirstId = prevFirstMsgIdRef.current;
    prevMsgCountRef.current = messages.length;
    prevFirstMsgIdRef.current = firstId;

    if (didInitScroll.current !== channelId) {
      didInitScroll.current = channelId;
      const snapToBottom = () => {
        if (!atBottomRef.current) return;
        virtualizer.scrollToIndex(messages.length - 1, { align: 'end' });
        const el = scrollRef.current;
        if (el) el.scrollTop = el.scrollHeight;
      };
      requestAnimationFrame(() => {
        atBottomRef.current = true;
        setAtBottom(true);
        setNewWhileScrolledUp(0);
        snapToBottom();
        markReadLatest(messages[messages.length - 1]?.id);
      });
      // Second settle pass for dynamic-height media/embeds so opening a DM or Quick Message always hits true bottom
      window.setTimeout(snapToBottom, 140);
      return;
    }

    const prependedOlder = Boolean(prevFirstId && firstId && prevFirstId !== firstId && messages.length > prevCount);
    if (prependedOlder) {
      // Viewport anchored by useLayoutEffect above
      return;
    }

    const appendedNew = messages.length > prevCount;
    if (appendedNew && !jumpMessageId) {
      if (atBottomRef.current) {
        requestAnimationFrame(() => {
          virtualizer.scrollToIndex(messages.length - 1, { align: 'end' });
          markReadLatest(messages[messages.length - 1]?.id);
        });
      } else {
        setNewWhileScrolledUp((c) => c + (messages.length - prevCount));
      }
    }
  }, [channelId, messages, virtualizer, jumpMessageId, markReadLatest]);

  useEffect(() => {
    if (!jumpMessageId) return;
    const idx = messages.findIndex((m) => m.id === jumpMessageId);
    if (idx >= 0) {
      atBottomRef.current = false;
      setAtBottom(false);
      virtualizer.scrollToIndex(idx, { align: 'center' });
      setHighlightId(jumpMessageId);
      const t = window.setTimeout(() => setHighlightId(null), 2000);
      setJumpMessageId(null);
      return () => window.clearTimeout(t);
    }
    // Wait briefly in case a cross-channel jump is still loading history.
    const fallbackTimer = window.setTimeout(() => {
      setJumpMessageId(null);
    }, 1200);
    return () => window.clearTimeout(fallbackTimer);
  }, [jumpMessageId, messages, virtualizer, setJumpMessageId]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const isBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 180;
    atBottomRef.current = isBottom;
    setAtBottom(isBottom);
    if (isBottom) {
      setNewWhileScrolledUp(0);
      markReadLatest(messages[messages.length - 1]?.id);
    }
    if (
      didInitScroll.current === channelId &&
      el.scrollTop < 36 &&
      !loadingOlderRef.current &&
      canShowLoadOlder
    ) {
      void handleLoadOlder();
    }
  };

  const slashSuggestions = useMemo(() => {
    if (!draft.startsWith('/') || draft.includes(' ')) return [];
    const q = draft.toLowerCase();
    return SLASH_COMMANDS.filter((s) => s.cmd.startsWith(q));
  }, [draft]);

  const emojiSuggestions = useMemo(() => {
    const m = draft.match(/:([a-z_]{1,12})$/i);
    if (!m) return [];
    const q = m[1].toLowerCase();
    return QUICK_EMOJIS.filter((e) => e.code.slice(1).startsWith(q));
  }, [draft]);

  const mentionSuggestions = useMemo(() => {
    const m = draft.match(/(?:^|\s)@([a-zA-Z0-9._-]{0,24})$/);
    if (!m) return [];
    const q = m[1].toLowerCase();
    const out: { key: string; handle: string; label: string; sub: string; user?: UserProfile }[] = [];
    if (isServerChannel && 'everyone'.startsWith(q)) {
      out.push({
        key: 'everyone',
        handle: 'everyone',
        label: '@everyone',
        sub: 'Notify all members in this channel',
      });
    }
    const friendsPool = useAppStore.getState().friends.map((f) => f.user);
    const serverPool = isServerChannel && serverMembersById[activeChannelServerId]?.length
      ? serverMembersById[activeChannelServerId]
      : [];
    const membersPool = [...serverPool, ...Object.values(usersById), ...friendsPool];
    const seenIds = new Set<string>();
    for (const u of membersPool) {
      if (!u?.id || seenIds.has(u.id)) continue;
      seenIds.add(u.id);
      const uname = (u.username || '').toLowerCase();
      const dname = (u.displayName || '').toLowerCase();
      if (!q || uname.includes(q) || dname.includes(q)) {
        out.push({
          key: u.id,
          handle: u.username || u.displayName.replace(/\s+/g, ''),
          label: u.displayName,
          sub: `@${u.username}`,
          user: u,
        });
      }
      if (out.length >= 8) break;
    }
    return out;
  }, [draft, isServerChannel, serverMembersById, activeChannelServerId, usersById]);

  const activePopup = useMemo(() => {
    if (voiceRecorderOpen) return null;
    if (slashSuggestions.length > 0) return { kind: 'slash' as const, count: slashSuggestions.length };
    if (mentionSuggestions.length > 0) return { kind: 'mention' as const, count: mentionSuggestions.length };
    if (emojiSuggestions.length > 0) return { kind: 'emoji' as const, count: emojiSuggestions.length };
    return null;
  }, [voiceRecorderOpen, slashSuggestions.length, mentionSuggestions.length, emojiSuggestions.length]);

  const popupVisible = Boolean(activePopup && popupDismissedForDraft !== draft);
  const clampedPopupIndex = activePopup ? Math.min(activePopupIndex, Math.max(0, activePopup.count - 1)) : 0;

  useEffect(() => {
    setActivePopupIndex(0);
  }, [activePopup?.kind, activePopup?.count]);

  const applyPopupSelection = useCallback(
    (index: number) => {
      if (!activePopup) return;
      if (activePopup.kind === 'slash') {
        const s = slashSuggestions[index];
        if (!s) return;
        setDraftAndPersist(`${s.cmd} `);
      } else if (activePopup.kind === 'mention') {
        const item = mentionSuggestions[index];
        if (!item) return;
        setDraftAndPersist((d) =>
          d.replace(/(^|\s)@([a-zA-Z0-9._-]{0,24})$/, `$1@${item.handle} `),
        );
      } else {
        const em = emojiSuggestions[index];
        if (!em) return;
        setDraftAndPersist((d) => d.replace(/:([a-z_]{1,12})$/i, `${em.emoji} `));
      }
      setActivePopupIndex(0);
      setPopupDismissedForDraft(null);
      window.requestAnimationFrame(() => {
        const el = composerInputRef.current;
        if (!el) return;
        el.focus();
        const end = el.value.length;
        try {
          el.setSelectionRange(end, end);
        } catch {}
      });
    },
    [activePopup, slashSuggestions, mentionSuggestions, emojiSuggestions, setDraftAndPersist],
  );

  const resetComposerHeight = () => {
    const el = composerInputRef.current;
    if (el) el.style.height = 'auto';
  };

  const handleSend = () => {
    if (!canPostInChannel || sendingAttachments) return;
    if (slowmodeRemaining > 0) {
      addToast(`Slowmode active — wait ${slowmodeRemaining}s`);
      return;
    }
    const trimmed = draft.trim();
    const staged = pendingAttachments;
    if (!trimmed && staged.length === 0) return;

    // Intercept `/lfg` slash command to open Team Lobby / LFG Modal prefilled
    if (staged.length === 0 && trimmed.toLowerCase().startsWith('/lfg')) {
      const parsed = parseLfgSlashCommand(trimmed);
      setDraft('');
      clearDraft(channelId);
      window.dispatchEvent(new CustomEvent('lc:open-lfg', { detail: parsed }));
      return;
    }

    // Upload & send any staged attachments together when user presses Enter / Send (no auto-send on paste/drop!)
    if (staged.length > 0) {
      void (async () => {
        setSendingAttachments(true);
        try {
          if (authUserId && isUuid(channelId)) {
            const uploadedMeta: MessageAttachment[] = [];
            const payloadAtts: Array<{ path: string; name: string; mime: string }> = [];
            for (const item of staged) {
              const extMime = (() => {
                const m = item.mimeType?.trim();
                if (m && m !== 'application/octet-stream') return m;
                const lower = item.fileName.toLowerCase();
                if (lower.endsWith('.webp')) return 'image/webp';
                if (lower.endsWith('.png')) return 'image/png';
                if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
                if (lower.endsWith('.gif')) return 'image/gif';
                if (lower.endsWith('.avif')) return 'image/avif';
                if (lower.endsWith('.bmp')) return 'image/bmp';
                return m || 'application/octet-stream';
              })();
              const path = await uploadAttachment(channelId, item.blob, item.fileName, extMime);
              uploadedMeta.push({
                bucket: 'attachments',
                kind: extMime.startsWith('image/') || IMAGE_EXT_RE.test(item.fileName) ? 'image' : 'file',
                path,
                name: item.fileName,
                mime: extMime,
                sizeBytes: item.finalBytes,
              });
              payloadAtts.push({ path, name: item.fileName, mime: extMime });
            }
            const contentText = trimmed;
            const activeReplyId = replyTarget?.id && isUuid(replyTarget.id) ? replyTarget.id : undefined;
            const saved = await insertRemoteMessage(channelId, contentText, {
              attachments: payloadAtts,
              replyToId: activeReplyId,
            });
            if (saved) {
              setAttachmentsByMsgId((prev) => ({ ...prev, [saved.id]: uploadedMeta }));
              useAppStore.getState().appendRemoteMessage(saved);
              if (activeReplyId) setReplyTarget(null);
              playSfx('message_sent');
              startSlowmodeCooldown();
            } else {
              addToast('Could not send message with attachment.');
              return;
            }
          } else {
            sendMessage(channelId, trimmed || `📎 ${staged.map((s) => s.fileName).join(', ')}`);
          }
          staged.forEach((p) => {
            if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
          });
          setPendingAttachments([]);
          setDraftAndPersist('');
          resetComposerHeight();
          setPopupDismissedForDraft(null);
          setUploadHint(null);
          atBottomRef.current = true;
          setAtBottom(true);
        } catch (err) {
          addToast(err instanceof Error ? err.message : 'Attachment upload failed.');
        } finally {
          setSendingAttachments(false);
        }
      })();
      return;
    }

    if (trimmed.startsWith('/poll ')) {
      const parts = trimmed.slice(6).split('|').map((s) => s.trim()).filter(Boolean);
      if (parts.length < 3) {
        addToast('Use: /poll Question | Option A | Option B');
        return;
      }
      sendMessage(channelId, '', {
        id: `poll-${Date.now()}`,
        question: parts[0],
        allowMultiple: false,
        endsIn: '24h left',
        options: parts.slice(1, 6).map((label, i) => ({ id: `opt-${i}-${Date.now()}`, label, votes: 0, voted: false })),
      });
      setDraftAndPersist('');
      resetComposerHeight();
      setPopupDismissedForDraft(null);
      startSlowmodeCooldown();
      atBottomRef.current = true;
      setAtBottom(true);
      return;
    }
    if (trimmed === '/ping') {
      sendMessage(channelId, `Latency \`${pingMs} ms\` · ${BRAND.regionFull}`);
      setDraftAndPersist('');
      resetComposerHeight();
      setPopupDismissedForDraft(null);
      startSlowmodeCooldown();
      atBottomRef.current = true;
      setAtBottom(true);
      return;
    }
    if (trimmed.startsWith('/status ')) {
      const statusText = trimmed.slice(8).trim();
      setCustomStatusText(statusText);
      addToast('Status updated');
      setDraftAndPersist('');
      resetComposerHeight();
      setPopupDismissedForDraft(null);
      return;
    }
    if (trimmed.startsWith('/shrug')) {
      const rest = trimmed.slice(6).trim();
      sendMessage(channelId, `${rest ? `${rest} ` : ''}¯\\_(ツ)_/¯`);
      setDraftAndPersist('');
      resetComposerHeight();
      setPopupDismissedForDraft(null);
      startSlowmodeCooldown();
      atBottomRef.current = true;
      setAtBottom(true);
      return;
    }
    sendMessage(channelId, draft);
    playSfx('message_sent');
    setDraftAndPersist('');
    resetComposerHeight();
    setPopupDismissedForDraft(null);
    startSlowmodeCooldown();
    atBottomRef.current = true;
    setAtBottom(true);
  };

  const handleFileAttach = async (file: File) => {
    if (!canPostInChannel) {
      addToast('This announcement channel is read-only.');
      return;
    }
    try {
      const prep = await prepareFileForUpload(file);
      const isImg = prep.mimeType.startsWith('image/');
      const previewUrl = isImg ? URL.createObjectURL(prep.blob) : null;
      const item = {
        id: `staged-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        blob: prep.blob,
        fileName: prep.fileName,
        mimeType: prep.mimeType,
        originalBytes: prep.originalBytes,
        finalBytes: prep.finalBytes,
        wasCompressed: prep.wasCompressed,
        previewUrl,
      };
      // Stage preview cleanly above composer — ONLY uploads & sends when user presses Enter / clicks Send!
      setPendingAttachments((prev) => [...prev.slice(0, 7), item]);
      setUploadHint(null);
      composerInputRef.current?.focus();
    } catch (err) {
      setUploadHint(err instanceof Error ? err.message : 'File check failed');
    }
  };

  const removeStagedAttachment = (id: string) => {
    setPendingAttachments((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleVoiceSend = useCallback(
    async (recording: RecordedVoiceMessage): Promise<boolean> => {
      if (!canPostInChannel) {
        addToast('This announcement channel is read-only.');
        return false;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        try {
          await saveOfflineVoiceDraft({
            channelId,
            userId: authUserId ?? '',
            blob: recording.blob,
            mimeType: recording.mimeType,
            fileName: recording.fileName,
            durationSec: recording.durationSec,
          });
          setVoiceRecorderOpen(false);
          const allDrafts = listOfflineVoiceDrafts(undefined, authUserId ?? undefined);
          void listOfflineOutbox(authUserId ?? '').then((q) => {
            useOfflineStore.getState().setOutboxCount(q.length + allDrafts.length);
          });
          addToast('Voice memo saved offline — will auto-send when back online.');
          return true;
        } catch (err) {
          addToast(err instanceof Error ? err.message : 'Could not save voice memo offline.');
          return false;
        }
      }
      const sb = getSupabase();
      if (!sb || !authUserId || !isUuid(channelId)) {
        addToast('Sign in and select a live channel to send voice messages.');
        return false;
      }
      if (slowmodeRemaining > 0) {
        addToast(`Slowmode active — wait ${slowmodeRemaining}s`);
        return false;
      }

      const safeFile = recording.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${channelId}/${authUserId}/${Date.now()}_${safeFile}`;

      const { error: uploadErr } = await sb.storage
        .from('voice-messages')
        .upload(storagePath, recording.blob, {
          contentType: recording.mimeType,
          upsert: false,
        });

      if (uploadErr) {
        addToast(uploadErr.message || 'Voice upload failed.');
        return false;
      }

      const attEntry: MessageAttachment = {
        bucket: 'voice-messages',
        kind: 'voice',
        path: storagePath,
        name: safeFile,
        mime: recording.mimeType,
        durationSec: recording.durationSec,
        sizeBytes: recording.sizeBytes,
      };

      const { data: row, error: msgErr } = await sb
        .from('messages')
        .insert({
          channel_id: channelId,
          author_id: authUserId,
          content: '',
          attachments: [attEntry],
        })
        .select('id,channel_id,author_id,content,attachments,is_pinned,edited_at,created_at')
        .single();

      if (msgErr || !row) {
        // Fallback cleanup best-effort if message insert failed
        void sb.storage.from('voice-messages').remove([storagePath]);
        addToast(msgErr?.message || 'Could not post voice message.');
        return false;
      }

      const t = formatMsgTimeLabels(row.created_at as string);
      const saved: ChatMessage = {
        id: row.id as string,
        channelId: row.channel_id as string,
        authorId: row.author_id as string,
        content: (row.content as string) || '',
        timestamp: t.timestamp,
        timeLabel: t.timeLabel,
        dateLabel: t.dateLabel,
        isPinned: Boolean(row.is_pinned),
        isEdited: Boolean(row.edited_at),
        hasAttachment: true,
        attachmentName: safeFile,
      };

      setAttachmentsByMsgId((prev) => ({ ...prev, [saved.id]: [attEntry] }));
      useAppStore.getState().appendRemoteMessage(saved);
      setVoiceRecorderOpen(false);
      startSlowmodeCooldown();
      atBottomRef.current = true;
      setAtBottom(true);
      return true;
    },
    [addToast, authUserId, canPostInChannel, channelId, slowmodeRemaining, startSlowmodeCooldown],
  );

  const handleCopyCode = useCallback(
    (msgId: string, code: string) => {
      void navigator.clipboard?.writeText(code);
      setCopiedMsgId(msgId);
      addToast('Code copied');
      window.setTimeout(() => setCopiedMsgId(null), 1500);
    },
    [addToast],
  );

  const handleOpenAttachmentLightbox = useCallback(
    (url: string, att: MessageAttachment) => {
      setLightboxAttachment({
        url,
        filename: att.name || att.path?.split('/').pop() || 'Attachment',
        contentType: att.mime,
        sizeBytes: att.sizeBytes,
      });
    },
    [setLightboxAttachment],
  );

  const handleMissingReplyTarget = useCallback(() => {
    addToast('Original message outside preview range');
  }, [addToast]);

  const handleStartEdit = useCallback((messageId: string) => {
    setEditingMsgId(messageId);
  }, []);

  const handleSaveEdit = useCallback(
    (messageId: string, value: string) => {
      editMessage(channelId, messageId, value);
      setEditingMsgId(null);
    },
    [channelId, editMessage],
  );

  const handleCancelEdit = useCallback(() => {
    setEditingMsgId(null);
  }, []);

  const handleToggleReaction = useCallback(
    (messageId: string, emoji: string) => {
      toggleReaction(channelId, messageId, emoji);
    },
    [channelId, toggleReaction],
  );

  const handleTogglePin = useCallback(
    (messageId: string) => {
      togglePin(channelId, messageId);
    },
    [channelId, togglePin],
  );

  const handleBookmark = useCallback(
    (msg: ChatMessage) => {
      addBookmark(`Saved from ${meta.name}`, msg.content || msg.poll?.question || 'Snippet', channelId, msg.id);
    },
    [addBookmark, channelId, meta.name],
  );

  const handleCopyLink = useCallback(
    (url: string) => {
      void navigator.clipboard?.writeText(url);
      addToast('Message link copied');
    },
    [addToast],
  );

  const handleCopyText = useCallback(
    (text: string) => {
      void navigator.clipboard?.writeText(text);
      addToast('Message copied');
    },
    [addToast],
  );

  const handleMarkUnread = useCallback(
    (msgIndex: number) => {
      const prevMsg = msgIndex > 0 ? messages[msgIndex - 1] : null;
      setUnreadDividerAfterId(prevMsg?.id ?? '__start__');
      markChannelUnread(channelId);
      addToast('Marked as unread');
    },
    [addToast, channelId, markChannelUnread, messages],
  );

  const handleDeleteMessage = useCallback(
    (messageId: string) => {
      deleteMessage(channelId, messageId);
    },
    [channelId, deleteMessage],
  );

  const handleVotePoll = useCallback(
    (messageId: string, optionId: string) => {
      votePoll(channelId, messageId, optionId);
    },
    [channelId, votePoll],
  );

  const avatarSize = density === 'compact' ? 28 : 40;
  const linkServerId = activeChannelServerId || '@me';
  const virtualItems = virtualizer.getVirtualItems();

  return (
    <main
      className="relative flex-1 flex flex-col min-w-0 overflow-hidden"
      style={{
        backgroundColor: 'var(--surface-2)',
        outline: isDraggingFile && canPostInChannel ? '2px dashed var(--accent)' : undefined,
        outlineOffset: '-4px',
      }}
      onDragOver={(e) => {
        if (!canPostInChannel) return;
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsDraggingFile(true);
        }
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        if (!canPostInChannel) return;
        const f = e.dataTransfer.files?.[0];
        if (f) void handleFileAttach(f);
      }}
    >
      {/* Hidden test-safe attribute keeps virtualization checkable without cluttering UI */}
      <span className="sr-only" data-testid="mounted-rows-count">
        {virtualItems.length}
      </span>

      {/* Persistent DM "Ongoing Call — Join Call" Bar (Add-On #3) */}
      {showOngoingDmCallBar && activeDm && (
        <div
          role="region"
          aria-label="Ongoing call"
          className="mx-3 mt-2.5 px-3.5 py-2 rounded-[10px] flex flex-wrap items-center justify-between gap-2.5 shrink-0"
          style={{
            backgroundColor: 'rgba(35, 165, 89, 0.14)',
            border: '1px solid rgba(35, 165, 89, 0.36)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'rgba(35, 165, 89, 0.22)', color: 'var(--status-online)' }}
            >
              <PhoneCall size={14} strokeWidth={1.9} />
            </span>
            <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
              <span className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Ongoing Call
              </span>
              {ongoingParticipantIds.length > 0 && (
                <div className="flex items-center gap-2">
                  <div className="flex items-center -space-x-1.5">
                    {ongoingParticipantIds.slice(0, 4).map((uid) => {
                      const u = usersById[uid];
                      return (
                        <Avatar
                          key={uid}
                          initials={u?.initials || '?'}
                          imageUrl={u?.avatarUrl}
                          color={u?.avatarColor || '#23A559'}
                          size={22}
                          ringBg="var(--surface-2)"
                        />
                      );
                    })}
                  </div>
                  <span className="text-[12px] tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {ongoingParticipantIds.length} in call
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isIncomingRingingHere && (
              <button
                type="button"
                onClick={() => setIncomingCall(null)}
                className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12.5px] font-medium text-white cursor-pointer"
                style={{ backgroundColor: 'var(--status-dnd)' }}
              >
                <PhoneOff size={13} strokeWidth={1.75} />
                <span>Decline</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isIncomingRingingHere) setIncomingCall(null);
                joinVoiceChannel(channelId, activeDm.name);
              }}
              className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] text-[12.5px] font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--status-online)' }}
            >
              <PhoneCall size={13} strokeWidth={1.75} />
              <span>Join Call</span>
            </button>
          </div>
        </div>
      )}

      {/* Virtualized Message Stream */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto lc-scroll pt-5 pb-2"
        role="log"
        aria-label={`${meta.name} messages`}
        data-testid="message-scroller"
      >
        {canShowLoadOlder && (
          <div className="flex justify-center pb-2">
            <button
              type="button"
              disabled={loadingOlder}
              onClick={() => void handleLoadOlder()}
              className="lc-press inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-[11.5px] font-medium hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-60"
              style={{
                backgroundColor: 'var(--surface-3)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {loadingOlder && <Loader2 size={12} strokeWidth={1.75} className="animate-spin" />}
              <span>{loadingOlder ? 'Loading older messages…' : 'Load older messages'}</span>
            </button>
          </div>
        )}

        {messages.length === 0 && (
          <div className="h-full flex flex-col justify-end px-6 pb-8 space-y-2.5 select-none">
            <h2 className="text-[22px] font-semibold tracking-[-0.02em]" style={{ color: 'var(--text-primary)' }}>
              {meta.name.startsWith('#') ? `Welcome to ${meta.name}` : meta.name}
            </h2>
            <p className="text-[13.5px]" style={{ color: 'var(--text-secondary)' }}>
              {meta.name.startsWith('#')
                ? `This is the start of the ${meta.name} channel. Send the first message below.`
                : activeDm?.isGroup
                  ? `Welcome to the beginning of the ${activeDm.name} group.`
                  : `This is the beginning of your conversation with ${meta.name}.`}
            </p>
            {activeDm?.isGroup && (
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => useAppStore.getState().setGroupDmSettingsOpen(true)}
                  className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-semibold text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Invite to Group DM
                </button>
                <button
                  type="button"
                  onClick={() => useAppStore.getState().setGroupDmSettingsOpen(true)}
                  className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
                  style={{
                    backgroundColor: 'var(--surface-3)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                >
                  Edit Group
                </button>
              </div>
            )}
          </div>
        )}
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            width: '100%',
            position: 'relative',
          }}
        >
          {virtualItems.map((vItem) => {
            const msg = messages[vItem.index];
            const prev = vItem.index > 0 ? messages[vItem.index - 1] : undefined;
            const author = usersById[msg.authorId] ?? {
              id: msg.authorId,
              displayName: 'Member',
              initials: 'MB',
              avatarColor: '#4B5563',
              roleColor: undefined,
            };
            const showDate = !prev || prev.dateLabel !== msg.dateLabel;
            const showUnreadDivider = unreadDividerMsgId === msg.id;
            const grouped =
              !showDate &&
              !showUnreadDivider &&
              !msg.replyTo &&
              prev &&
              prev.authorId === msg.authorId &&
              msg.timestamp - prev.timestamp < 300_000;
            const isHighlighted = highlightId === msg.id;
            const extraMsg = msg as MessageWithExtras;
            const resolvedAttachments: MessageAttachment[] =
              attachmentsByMsgId[msg.id]
              ?? (Array.isArray(extraMsg.attachmentsJson) && extraMsg.attachmentsJson.length > 0
                ? extraMsg.attachmentsJson
                : Array.isArray(extraMsg.attachments)
                  ? extraMsg.attachments
                  : EMPTY_ATTACHMENTS);

            return (
              <MessageRow
                key={msg.id}
                msg={msg}
                index={vItem.index}
                startOffset={vItem.start}
                showDate={showDate}
                showUnreadDivider={showUnreadDivider}
                grouped={Boolean(grouped)}
                isHighlighted={isHighlighted}
                isHovered={hoveredMsgId === msg.id}
                isEditing={editingMsgId === msg.id}
                isOwn={Boolean(authUserId && msg.authorId === authUserId)}
                isOfflineQueued={offlineOutboxKeys.has(msg.id) || (isOffline && msg.id.startsWith('m-tmp-'))}
                authUserId={authUserId}
                dmPeerUserId={dmPeerUserId}
                copied={copiedMsgId === msg.id}
                author={author}
                avatarSize={avatarSize}
                attachments={resolvedAttachments}
                channelId={channelId}
                linkServerId={linkServerId}
                measureRef={virtualizer.measureElement}
                onHoverChange={setHoveredMsgId}
                getSignedUrl={getSignedUrl}
                onOpenLightbox={handleOpenAttachmentLightbox}
                onOpenProfile={setProfilePopoverUserId}
                onJump={setJumpMessageId}
                onMissingReplyTarget={handleMissingReplyTarget}
                onStartEdit={handleStartEdit}
                onSaveEdit={handleSaveEdit}
                onCancelEdit={handleCancelEdit}
                onReply={setReplyTarget}
                onForward={setForwardMsg}
                onToggleReaction={handleToggleReaction}
                onTogglePin={handleTogglePin}
                onOpenThread={setActiveThreadMessage}
                onBookmark={handleBookmark}
                onCopyLink={handleCopyLink}
                onCopyText={handleCopyText}
                onCopyCode={handleCopyCode}
                onMarkUnread={handleMarkUnread}
                onDelete={handleDeleteMessage}
                onVotePoll={handleVotePoll}
              />
            );
          })}
        </div>
      </div>

      {/* Scroll to Latest */}
      {!atBottom && (
        <button
          type="button"
          onClick={() => {
            virtualizer.scrollToIndex(messages.length - 1, { align: 'end' });
            atBottomRef.current = true;
            setAtBottom(true);
            setNewWhileScrolledUp(0);
            markReadLatest(messages[messages.length - 1]?.id);
          }}
          className="lc-press lc-pop-in lc-glass-float absolute bottom-[88px] right-5 flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-medium z-20 cursor-pointer"
          style={{
            color: 'var(--text-primary)',
          }}
        >
          <ArrowDown size={14} strokeWidth={1.75} />
          <span>{newWhileScrolledUp > 0 ? `${newWhileScrolledUp} new · Scroll to latest` : 'Scroll to latest'}</span>
        </button>
      )}

      {/* Calm Rounded 12px Composer (or Read-Only Announcement Banner) */}
      <div className="relative px-4 pb-3 pt-1 shrink-0">
        {!canPostInChannel ? (
          <div
            role="status"
            aria-label="Announcement channel read-only"
            className="flex items-center gap-3 px-4 py-3 min-h-12 rounded-[12px]"
            style={{
              backgroundColor: 'var(--surface-1)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <span
              className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Megaphone size={16} strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Announcement Channel
              </div>
              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Only moderators and administrators can post updates in this channel.
              </div>
            </div>
          </div>
        ) : (
          <>
        {popupVisible && activePopup?.kind === 'slash' && (
          <div
            role="listbox"
            aria-label="Slash command suggestions"
            className="lc-pop-in lc-glass-float absolute left-4 right-4 bottom-full mb-2 rounded-[10px] p-1.5 z-30 space-y-0.5"
          >
            {slashSuggestions.map((s, idx) => {
              const selected = idx === clampedPopupIndex;
              return (
                <button
                  key={s.cmd}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActivePopupIndex(idx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyPopupSelection(idx)}
                  className="w-full flex items-center justify-between px-3 h-8 rounded-[6px] text-left cursor-pointer"
                  style={{ backgroundColor: selected ? 'var(--surface-4)' : undefined }}
                >
                  <span className="mono-font text-[12.5px] font-medium" style={{ color: 'var(--accent)' }}>{s.cmd}</span>
                  <span className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>{s.hint}</span>
                </button>
              );
            })}
          </div>
        )}

        {popupVisible && activePopup?.kind === 'mention' && (
          <div
            role="listbox"
            className="lc-pop-in absolute left-4 right-4 bottom-full mb-2 rounded-[10px] p-1.5 z-30 space-y-0.5"
            style={{
              backgroundColor: 'var(--surface-3)',
              border: '1px solid var(--border-strong)',
              boxShadow: 'var(--shadow-popover)',
            }}
            aria-label="Mention suggestions"
          >
            {mentionSuggestions.map((item, idx) => {
              const selected = idx === clampedPopupIndex;
              const liveStatus = item.user
                ? (useAppStore.getState().presenceByUserId[item.user.id]?.status ?? item.user.status ?? 'offline')
                : undefined;
              const statusLabel =
                liveStatus === 'online'
                  ? 'Online'
                  : liveStatus === 'idle'
                    ? 'Idle'
                    : liveStatus === 'dnd'
                      ? 'DND'
                      : liveStatus === 'offline'
                        ? 'Offline'
                        : '';
              return (
                <button
                  key={item.key}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActivePopupIndex(idx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyPopupSelection(idx)}
                  className="w-full flex items-center justify-between gap-2 px-3 h-10 rounded-[6px] text-left cursor-pointer"
                  style={{ backgroundColor: selected ? 'var(--surface-4)' : undefined }}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {item.user ? (
                      <Avatar
                        initials={item.user.initials}
                        imageUrl={item.user.avatarUrl}
                        color={item.user.avatarColor}
                        size={26}
                        status={liveStatus}
                        ringBg="var(--surface-3)"
                      />
                    ) : (
                      <span
                        className="w-[26px] h-[26px] rounded-full flex items-center justify-center text-[12px] font-bold"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                      >
                        @
                      </span>
                    )}
                    <span className="text-[13.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                      {item.label}
                    </span>
                    {statusLabel && (
                      <span
                        className="text-[11px] font-medium shrink-0"
                        style={{
                          color:
                            liveStatus === 'online'
                              ? 'var(--status-online)'
                              : liveStatus === 'idle'
                                ? 'var(--status-idle)'
                                : liveStatus === 'dnd'
                                  ? 'var(--status-dnd)'
                                  : 'var(--text-muted)',
                        }}
                      >
                        {statusLabel}
                      </span>
                    )}
                  </span>
                  <span className="text-[12px] truncate shrink-0" style={{ color: 'var(--text-muted)' }}>
                    {item.sub}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {popupVisible && activePopup?.kind === 'emoji' && (
          <div
            role="listbox"
            aria-label="Emoji suggestions"
            className="lc-pop-in lc-glass-float absolute left-4 bottom-full mb-2 rounded-[10px] p-1.5 z-30 flex flex-wrap gap-1.5"
          >
            {emojiSuggestions.map((em, idx) => {
              const selected = idx === clampedPopupIndex;
              return (
                <button
                  key={em.code}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActivePopupIndex(idx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyPopupSelection(idx)}
                  className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[6px] text-[12.5px] cursor-pointer"
                  style={{
                    color: 'var(--text-primary)',
                    backgroundColor: selected ? 'var(--surface-4)' : undefined,
                  }}
                >
                  <span>{em.emoji}</span>
                  <span className="mono-font text-[11px]" style={{ color: 'var(--text-muted)' }}>{em.code}</span>
                </button>
              );
            })}
          </div>
        )}

        {pendingAttachments.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-2 p-2 mb-2 rounded-[10px]"
            style={{
              backgroundColor: 'var(--surface-2)',
              border: '1px solid var(--border-default)',
            }}
          >
            {pendingAttachments.map((item) => (
              <div
                key={item.id}
                className="relative group flex items-center gap-2 p-1.5 rounded-[8px] max-w-[220px]"
                style={{
                  backgroundColor: 'var(--surface-3)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                {item.previewUrl ? (
                  <img
                    src={item.previewUrl}
                    alt={item.fileName}
                    className="w-12 h-12 rounded-[6px] object-cover shrink-0"
                  />
                ) : (
                  <div
                    className="w-12 h-12 rounded-[6px] flex items-center justify-center shrink-0"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                  >
                    <FileText size={18} strokeWidth={1.75} />
                  </div>
                )}
                <div className="min-w-0 flex-1 pr-3">
                  <div className="text-[12px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                    {item.fileName}
                  </div>
                  <div className="text-[10.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {formatBytes(item.finalBytes)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removeStagedAttachment(item.id)}
                  aria-label={`Remove ${item.fileName}`}
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
                  style={{
                    backgroundColor: 'var(--status-dnd)',
                    color: '#fff',
                  }}
                >
                  <X size={11} strokeWidth={2.5} />
                </button>
              </div>
            ))}
            <span className="text-[11px] ml-auto pr-1" style={{ color: 'var(--text-muted)' }}>
              {sendingAttachments ? 'Uploading…' : 'Press Enter to send'}
            </span>
          </div>
        )}

        {uploadHint && (
          <div
            className="flex items-center justify-between px-3 py-2 mb-2 rounded-[8px] text-[12px]"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
          >
            <span className="truncate">{uploadHint}</span>
            <button type="button" onClick={() => setUploadHint(null)} aria-label="Dismiss upload notice" className="cursor-pointer ml-2">
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
        )}

        <Suspense fallback={null}>
          {emojiOpen && (
            <EmojiPicker
              onPick={(v) => {
                setDraftAndPersist((d) => `${d}${d && !d.endsWith(' ') ? ' ' : ''}${v}`);
                setEmojiOpen(false);
                composerInputRef.current?.focus();
              }}
              onPickSticker={(key) => {
                sendMessage(channelId, `:sticker_${key}:`);
                playSfx('message_sent');
                setEmojiOpen(false);
                atBottomRef.current = true;
                setAtBottom(true);
                composerInputRef.current?.focus();
              }}
              onClose={() => setEmojiOpen(false)}
            />
          )}
        </Suspense>

        {replyTarget && (
          <div
            className="flex items-center justify-between px-3 py-1.5 mb-2 rounded-[8px] text-[12px]"
            style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <span className="truncate">
              Replying to <strong style={{ color: 'var(--text-primary)' }}>{usersById[replyTarget.authorId]?.displayName ?? 'Member'}</strong>
            </span>
            <button type="button" onClick={() => setReplyTarget(null)} aria-label="Cancel reply" className="cursor-pointer">
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>
        )}

        {/* Live Typing Indicator directly ABOVE the chatbox composer */}
        {(typingUsers.length > 0 || (effectiveSlowmodeSec > 0 && !isChannelOwner)) && (
          <div className="min-h-[20px] flex items-center justify-between gap-2 px-1 mb-1.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            <div className="flex items-center gap-2 min-w-0">
              {typingUsers.length > 0 && (
                <>
                  <span className="inline-flex items-center gap-0.5 shrink-0">
                    <span className="lc-typing-dot w-1.5 h-1.5 rounded-full" style={{ backgroundColor: 'var(--accent)' }} />
                    <span className="lc-typing-dot w-1.5 h-1.5 rounded-full" style={{ backgroundColor: 'var(--accent)' }} />
                    <span className="lc-typing-dot w-1.5 h-1.5 rounded-full" style={{ backgroundColor: 'var(--accent)' }} />
                  </span>
                  <span className="truncate">
                    <strong className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {typingUsers.join(', ')}
                    </strong>{' '}
                    {typingUsers.length === 1 ? 'is typing…' : 'are typing…'}
                  </span>
                </>
              )}
            </div>
            {effectiveSlowmodeSec > 0 && !isChannelOwner && (
              <span className="inline-flex items-center gap-1 tabular-nums shrink-0 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <Clock size={11} strokeWidth={1.75} />
                {slowmodeRemaining > 0 ? `Slowmode ${slowmodeRemaining}s` : `Slowmode ${effectiveSlowmodeSec}s`}
              </span>
            )}
          </div>
        )}

        {voiceDrafts.length > 0 && (
          <div
            className="mb-2 px-3 py-2 rounded-[10px] flex flex-col gap-1.5"
            style={{ backgroundColor: 'rgba(229,160,48,0.1)', border: '1px solid rgba(229,160,48,0.32)' }}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: '#FBBF24' }}>
              <CloudOff size={12} /> Queued Offline Voice Memos ({voiceDrafts.length}) — auto-sends on reconnect
            </div>
            {voiceDrafts.map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-2 text-[11.5px]" style={{ color: 'var(--text-primary)' }}>
                <span className="truncate flex items-center gap-1.5">
                  <Mic size={11} style={{ color: '#FBBF24' }} />
                  {d.fileName} · {Math.round(d.durationSec)}s · {formatBytes(d.sizeBytes)}
                </span>
                <button
                  type="button"
                  onClick={() => void removeOfflineVoiceDraft(d.id)}
                  className="text-[11px] font-medium hover:underline cursor-pointer shrink-0"
                  style={{ color: 'var(--status-dnd)' }}
                >
                  Cancel
                </button>
              </div>
            ))}
          </div>
        )}

        {voiceRecorderOpen ? (
          <VoiceMessageRecorder
            channelId={channelId}
            disabled={slowmodeRemaining > 0}
            onSend={handleVoiceSend}
            onCancel={() => setVoiceRecorderOpen(false)}
          />
        ) : (
          <div
            className="flex items-end gap-2 px-3 py-2 min-h-[48px] rounded-[12px]"
            style={{
              backgroundColor: 'var(--surface-3)',
              border: '1px solid var(--border-default)',
            }}
          >
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleFileAttach(file);
              }}
            />

            {compact ? (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    aria-label="More attachments and actions"
                    className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <Plus size={18} strokeWidth={1.75} />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    side="top"
                    align="start"
                    sideOffset={8}
                    className="lc-pop-in z-[85] w-48 p-1.5 rounded-[10px] focus:outline-none"
                    style={{
                      backgroundColor: 'var(--surface-3)',
                      border: '1px solid var(--border-default)',
                      boxShadow: 'var(--shadow-popover)',
                    }}
                  >
                    <DropdownMenu.Item
                      onSelect={() => fileRef.current?.click()}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <FileText size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                      <span>Upload file</span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => {
                        setEmojiOpen(false);
                        setVoiceRecorderOpen(true);
                      }}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Mic size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                      <span>Voice message</span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => setPollModalOpen(true)}
                      className="flex items-center gap-2 px-2.5 h-8 rounded-[6px] text-[13px] outline-none cursor-pointer data-[highlighted]:bg-[var(--surface-4)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <BarChart3 size={14} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} />
                      <span>Create poll</span>
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            ) : (
              <LcTooltip label="Attach file">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  aria-label="Attach file"
                  className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Plus size={18} strokeWidth={1.75} />
                </button>
              </LcTooltip>
            )}

            <SmoothTextarea
              ref={composerInputRef}
              rows={1}
              value={draft}
              onChange={(e) => {
                setDraftAndPersist(e.target.value);
                if (popupDismissedForDraft !== null) setPopupDismissedForDraft(null);
              }}
              onPaste={(e) => {
                const file = e.clipboardData?.files?.[0];
                if (file) {
                  e.preventDefault();
                  void handleFileAttach(file);
                }
              }}
              onKeyDown={(e) => {
                if (isImeComposing(e)) return;
                if (popupVisible && activePopup) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActivePopupIndex((i) => (i + 1) % activePopup.count);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActivePopupIndex((i) => (i - 1 + activePopup.count) % activePopup.count);
                    return;
                  }
                  if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                    e.preventDefault();
                    applyPopupSelection(clampedPopupIndex);
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    e.nativeEvent.stopPropagation();
                    setPopupDismissedForDraft(draft);
                    return;
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                } else if (e.key === 'ArrowUp' && !draft.trim()) {
                  for (let i = messages.length - 1; i >= 0; i--) {
                    if (authUserId && messages[i].authorId === authUserId && messages[i].content) {
                      e.preventDefault();
                      setEditingMsgId(messages[i].id);
                      break;
                    }
                  }
                }
              }}
              placeholder={meta.placeholder}
              aria-label={meta.placeholder}
              className="w-full bg-transparent text-[15px] leading-[22px] py-[5px] max-h-[144px] overflow-y-auto lc-scroll resize-none focus:outline-none min-w-0"
              style={{ color: 'var(--text-primary)' }}
            />

            <div className="flex items-center gap-1 shrink-0">
              {!compact && (
                <LcTooltip label="Record voice message">
                  <button
                    type="button"
                    onClick={() => {
                      setEmojiOpen(false);
                      setVoiceRecorderOpen(true);
                    }}
                    aria-label="Record voice message"
                    className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <Mic size={17} strokeWidth={1.75} />
                  </button>
                </LcTooltip>
              )}

              <LcTooltip label="Emoji & stickers">
                <button
                  type="button"
                  onClick={() => setEmojiOpen((o) => !o)}
                  aria-label="Open emoji picker"
                  className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                  style={{ color: emojiOpen ? 'var(--accent)' : 'var(--text-secondary)' }}
                >
                  <Smile size={17} strokeWidth={1.75} />
                </button>
              </LcTooltip>

              {!compact && (
                <>
                  <LcTooltip label="Create Poll">
                    <button
                      type="button"
                      onClick={() => setPollModalOpen(true)}
                      aria-label="Create poll"
                      className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <BarChart3 size={17} strokeWidth={1.75} />
                    </button>
                  </LcTooltip>
                  <LcTooltip label="Schedule Message">
                    <button
                      type="button"
                      onClick={() => setScheduleModalOpen(true)}
                      aria-label="Schedule message"
                      className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Clock size={16} strokeWidth={1.75} />
                    </button>
                  </LcTooltip>
                </>
              )}

              {slowmodeRemaining > 0 && (
                <span
                  aria-live="polite"
                  className="inline-flex items-center gap-1 px-1.5 h-7 rounded-[6px] text-[11.5px] tabular-nums font-medium"
                  style={{
                    backgroundColor: 'var(--surface-2)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Clock size={12} strokeWidth={1.75} />
                  <RollingNumber value={slowmodeRemaining} suffix="s" />
                </span>
              )}

              <button
                type="button"
                disabled={slowmodeRemaining > 0 || sendingAttachments || (!draft.trim() && pendingAttachments.length === 0)}
                onClick={handleSend}
                aria-label="Send message"
                title={effectiveSlowmodeSec > 0 && !isChannelOwner ? `Slowmode: ${effectiveSlowmodeSec}s` : 'Send message'}
                className="lc-press flex items-center justify-center w-9 h-8 rounded-[8px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                style={{
                  backgroundColor: (draft.trim() || pendingAttachments.length > 0) && slowmodeRemaining <= 0 ? 'var(--accent)' : 'var(--surface-4)',
                  color: (draft.trim() || pendingAttachments.length > 0) && slowmodeRemaining <= 0 ? 'var(--accent-ink)' : 'var(--text-muted)',
                }}
              >
                <Send size={15} strokeWidth={1.75} />
              </button>
            </div>
          </div>
        )}
          </>
        )}
      </div>

      <CreatePollModal
        open={pollModalOpen}
        onOpenChange={setPollModalOpen}
        onPostPoll={(poll) => {
          sendMessage(channelId, '', poll);
          playSfx('message_sent');
          atBottomRef.current = true;
          setAtBottom(true);
        }}
      />

      <ScheduledMessagesModal
        open={scheduleModalOpen}
        onOpenChange={setScheduleModalOpen}
        channelId={channelId}
        initialDraft={draft}
        onScheduled={() => {
          setDraft('');
          clearDraft(channelId);
        }}
      />

      <ForwardMessageModal
        open={Boolean(forwardMsg)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setForwardMsg(null);
        }}
        sourceMessage={forwardMsg}
        sourceAuthorName={forwardMsg ? (usersById[forwardMsg.authorId]?.displayName ?? 'Member') : undefined}
      />
    </main>
  );
}
