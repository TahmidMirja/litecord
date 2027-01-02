// Fast Ctrl+K Quick Switcher built on Radix Dialog + cmdk
// Includes all 12 Settings sections + live permission-safe message search via search_messages_safe RPC.
import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import {
  Calculator,
  Gamepad2,
  Gauge,
  Hash,
  Loader2,
  MessageSquare,
  MessageSquareText,
  NotebookPen,
  Search,
  Server,
  Settings,
  Users,
  Volume2,
  Wifi,
} from 'lucide-react';
import { evaluateQuickExpression } from '../../lib/safeCalc';
import { getSupabase } from '../../lib/supabase';
import { useOfflineStore } from '../../stores/useOfflineStore';
import type { SettingsSection } from '../../types/models';
import { useAppStore } from '../../stores/useAppStore';

interface MessageSearchHit {
  id: string;
  channel_id: string;
  server_id: string | null;
  author_id: string;
  content: string;
  attachments: unknown;
  is_pinned: boolean;
  has_spoiler: boolean;
  created_at: string;
  rank: number;
}

const SETTINGS_ITEMS: { id: SettingsSection; label: string; keywords: string }[] = [
  { id: 'account', label: 'Settings: My Account', keywords: 'email auth mfa 2fa sessions switch account logout' },
  { id: 'profile', label: 'Settings: Profile & Effects', keywords: 'avatar banner frame nameplate bio server profile' },
  { id: 'privacy', label: 'Settings: Privacy & Safety', keywords: 'dm permissions blocked sensitive media startup' },
  { id: 'connections', label: 'Settings: Connections & Apps', keywords: 'youtube twitch steam github links' },
  { id: 'appearance', label: 'Settings: Appearance & Themes', keywords: 'theme dark light accent density font bangla' },
  { id: 'performance', label: 'Settings: Performance & Motion', keywords: 'rich potato lite motion cpu ram tray' },
  { id: 'voice', label: 'Settings: Voice & Video', keywords: 'mic camera speaker test krisp aec agc stream 1080p source' },
  { id: 'notifications', label: 'Settings: Notifications & Sounds', keywords: 'sfx sound volume chime alert desktop mute' },
  { id: 'keybinds', label: 'Settings: Keybinds & Shortcuts', keywords: 'hotkey ptt mute deafen ctrl k shift esc' },
  { id: 'activity', label: 'Settings: Activity & Status', keywords: 'custom status voice activity visibility' },
  { id: 'diagnostics', label: 'Settings: Data Export & Diagnostics', keywords: 'ping ram cpu export json clear cache updater' },
  { id: 'about', label: 'Settings: About & Developer (Tahmid Mirja)', keywords: 'orix automation version free update' },
];

const GROUP_HEADING_CLASS =
  '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.06em] [&_[cmdk-group-heading]]:text-[var(--text-muted)]';

function formatHitDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(d);
}

export default function QuickSearchModal() {
  const close = () => useAppStore.getState().setQuickSearchOpen(false);
  const authUserId = useAppStore((s) => s.authUserId);
  const servers = useAppStore((s) => s.servers);
  const channels = useAppStore((s) => s.channels);
  const dms = useAppStore((s) => s.dms);
  const usersById = useAppStore((s) => s.usersById);
  const selectServer = useAppStore((s) => s.selectServer);
  const selectChannel = useAppStore((s) => s.selectChannel);
  const selectDm = useAppStore((s) => s.selectDm);
  const setJumpMessageId = useAppStore((s) => s.setJumpMessageId);
  const joinVoiceChannel = useAppStore((s) => s.joinVoiceChannel);
  const openSettings = useAppStore((s) => s.openSettings);
  const togglePotatoMode = useAppStore((s) => s.togglePotatoMode);
  const potatoMode = useAppStore((s) => s.potatoMode);

  const [query, setQuery] = useState('');
  const [msgHits, setMsgHits] = useState<MessageSearchHit[]>([]);
  const [msgSearching, setMsgSearching] = useState(false);
  const [msgError, setMsgError] = useState<string | null>(null);
  const searchSeqRef = useRef(0);

  const trimmedQuery = query.trim();
  const calcResult = trimmedQuery ? evaluateQuickExpression(trimmedQuery) : null;

  useEffect(() => {
    const seq = ++searchSeqRef.current;
    if (trimmedQuery.length < 2 || !authUserId) {
      setMsgHits([]);
      setMsgSearching(false);
      setMsgError(null);
      return;
    }

    const sb = getSupabase();
    if (!sb) {
      setMsgHits([]);
      setMsgSearching(false);
      setMsgError(null);
      return;
    }

    setMsgSearching(true);
    setMsgError(null);

    const timer = window.setTimeout(() => {
      void sb
        .rpc('search_messages_safe', {
          p_query: trimmedQuery,
          p_server_id: null,
          p_channel_id: null,
          p_author_id: null,
          p_has_attachments: false,
          p_limit: 12,
          p_offset: 0,
        })
        .then(({ data, error }) => {
          if (searchSeqRef.current !== seq) return;
          setMsgSearching(false);
          if (error) {
            setMsgHits([]);
            setMsgError(error.message || 'Message search unavailable.');
            return;
          }
          setMsgHits(Array.isArray(data) ? (data as MessageSearchHit[]) : []);
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
    };
  }, [trimmedQuery, authUserId]);

  const jumpToMessage = (hit: MessageSearchHit) => {
    if (hit.server_id) {
      selectServer(hit.server_id);
      selectChannel(hit.channel_id);
    } else {
      selectDm(hit.channel_id);
    }
    setJumpMessageId(hit.id);
    close();
  };

  const itemClass =
    'flex items-center justify-between gap-3 px-3 h-9 rounded-[8px] text-[13px] cursor-pointer outline-none data-[selected=true]:bg-[var(--surface-4)] data-[selected=true]:text-[var(--text-primary)]';

  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50" style={{ backgroundColor: 'rgba(0,0,0,0.56)' }} />
        <Dialog.Content
          aria-describedby={undefined}
          className="lc-pop-in fixed left-1/2 top-[16vh] -translate-x-1/2 z-50 w-[92vw] max-w-[560px] rounded-[12px] overflow-hidden focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-3)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          <Dialog.Title className="sr-only">Quick Switcher</Dialog.Title>
          <Command label="Quick Switcher">
            <div
              className="flex items-center gap-2.5 px-4 h-12"
              style={{ borderBottom: '1px solid var(--border-subtle)' }}
            >
              <Search size={16} strokeWidth={1.75} style={{ color: 'var(--text-muted)' }} />
              <Command.Input
                autoFocus
                value={query}
                onValueChange={setQuery}
                placeholder="Jump to a channel, DM, server, message, or setting"
                className="flex-1 bg-transparent text-[14px] focus:outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              {msgSearching && (
                <Loader2 size={14} className="animate-spin shrink-0" style={{ color: 'var(--text-muted)' }} />
              )}
              <kbd className="mono-font text-[10.5px] px-1.5 py-0.5 rounded" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}>
                Esc
              </kbd>
            </div>

            <Command.List className="max-h-96 overflow-y-auto lc-scroll p-2 space-y-2">
              {calcResult && (
                <Command.Group forceMount heading="Instant Calculator & Converter" className={GROUP_HEADING_CLASS}>
                  <Command.Item
                    forceMount
                    value={`calc ${trimmedQuery}`}
                    onSelect={() => {
                      void navigator.clipboard?.writeText(calcResult.formatted);
                      useAppStore.getState().addToast(`Copied: ${calcResult.formatted}`);
                      close();
                    }}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-[9px] text-[13px] cursor-pointer data-[selected=true]:bg-[var(--accent-soft)]"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--accent)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Calculator size={16} style={{ color: 'var(--accent)' }} className="shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                          {calcResult.expression} · {calcResult.detail}
                        </span>
                        <span className="mono-font text-[15px] font-bold" style={{ color: 'var(--text-primary)' }}>
                          = {calcResult.formatted}
                        </span>
                      </span>
                    </span>
                    <span className="text-[11px] font-semibold shrink-0" style={{ color: 'var(--accent)' }}>Copy</span>
                  </Command.Item>
                </Command.Group>
              )}

              <Command.Empty className="py-8 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
                {msgSearching ? 'Searching messages…' : 'No matching results.'}
              </Command.Empty>

              {/* Live permission-safe Message Search (search_messages_safe RPC) */}
              {trimmedQuery.length >= 2 && authUserId && (
                <Command.Group forceMount heading="Messages" className={GROUP_HEADING_CLASS}>
                  {msgSearching && msgHits.length === 0 && (
                    <div
                      role="status"
                      className="flex items-center gap-2 px-3 py-2 text-[12px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Loader2 size={13} className="animate-spin" />
                      <span>Searching messages you can access…</span>
                    </div>
                  )}
                  {!msgSearching && msgError && (
                    <div
                      role="alert"
                      className="px-3 py-2 text-[12px]"
                      style={{ color: '#F28B8B' }}
                    >
                      {msgError}
                    </div>
                  )}
                  {!msgSearching && !msgError && msgHits.length === 0 && (
                    <div className="px-3 py-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      No accessible messages matched &ldquo;{trimmedQuery}&rdquo;.
                    </div>
                  )}
                  {msgHits.map((hit) => {
                    const ch = channels.find((c) => c.id === hit.channel_id);
                    const dm = dms.find((d) => d.id === hit.channel_id);
                    const srv = hit.server_id ? servers.find((s) => s.id === hit.server_id) : null;
                    const author = usersById[hit.author_id];
                    const authorLabel = author?.displayName || author?.username || 'Member';
                    const locLabel = ch
                      ? `#${ch.name}${srv ? ` · ${srv.name}` : ''}`
                      : dm
                        ? dm.name
                        : 'Direct Message';
                    const dateText = formatHitDate(hit.created_at);
                    const snippet = hit.has_spoiler
                      ? 'Spoiler message — click to view'
                      : (hit.content || '[Attachment]').replace(/\s+/g, ' ').trim();

                    return (
                      <Command.Item
                        key={`msg:${hit.id}`}
                        forceMount
                        value={`msg:${hit.id}`}
                        keywords={[trimmedQuery, snippet, locLabel, authorLabel]}
                        onSelect={() => jumpToMessage(hit)}
                        className="flex items-start gap-2.5 px-3 py-2 rounded-[8px] text-[13px] cursor-pointer outline-none data-[selected=true]:bg-[var(--surface-4)] data-[selected=true]:text-[var(--text-primary)]"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <MessageSquareText size={15} strokeWidth={1.75} className="shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2 text-[11.5px]">
                            <span className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                              {authorLabel} <span style={{ color: 'var(--text-muted)' }}>in {locLabel}</span>
                            </span>
                            {dateText && (
                              <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                                {dateText}
                              </span>
                            )}
                          </div>
                          <div className="text-[12.5px] truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                            {snippet}
                          </div>
                        </div>
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              )}

              <Command.Group heading="Channels" className={GROUP_HEADING_CLASS}>
                {channels.map((c) => {
                  const srv = servers.find((s) => s.id === c.serverId)?.name ?? '';
                  return (
                    <Command.Item
                      key={c.id}
                      value={`${c.name} ${srv} ${c.kind}`}
                      onSelect={() => {
                        if (c.kind === 'voice') joinVoiceChannel(c.id, c.name);
                        else { selectServer(c.serverId); selectChannel(c.id); }
                        close();
                      }}
                      className={itemClass}
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        {c.kind === 'voice' ? <Volume2 size={15} strokeWidth={1.75} /> : <Hash size={15} strokeWidth={1.75} />}
                        <span className="truncate font-medium">{c.name}</span>
                      </span>
                      <span className="text-[11.5px] shrink-0" style={{ color: 'var(--text-muted)' }}>{srv}</span>
                    </Command.Item>
                  );
                })}
              </Command.Group>

              <Command.Group heading="Direct messages" className={GROUP_HEADING_CLASS}>
                <Command.Item
                  value="friends hub online"
                  onSelect={() => { selectDm(null); close(); }}
                  className={itemClass}
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="flex items-center gap-2.5"><Users size={15} strokeWidth={1.75} />Friends</span>
                </Command.Item>
                {dms.map((dm) => (
                  <Command.Item
                    key={dm.id}
                    value={`${dm.name} dm`}
                    onSelect={() => { selectDm(dm.id); close(); }}
                    className={itemClass}
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <MessageSquare size={15} strokeWidth={1.75} />
                      <span className="truncate">{dm.name}</span>
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>

              <Command.Group heading="Servers" className={GROUP_HEADING_CLASS}>
                {servers.map((s) => (
                  <Command.Item
                    key={s.id}
                    value={`${s.name} server`}
                    onSelect={() => { selectServer(s.id); close(); }}
                    className={itemClass}
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span className="flex items-center gap-2.5"><Server size={15} strokeWidth={1.75} />{s.name}</span>
                  </Command.Item>
                ))}
              </Command.Group>

              <Command.Group heading="Offline & Local Tools" className={GROUP_HEADING_CLASS}>
                <Command.Item
                  value="offline scratchpad personal notes markdown checklist"
                  onSelect={() => { useOfflineStore.getState().setScratchpadOpen(true); close(); }}
                  className={itemClass}
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="flex items-center gap-2.5"><NotebookPen size={15} strokeWidth={1.75} />Offline Scratchpad / Notes</span>
                </Command.Item>
                <Command.Item
                  value="local lan mode wifi chat file drop voice"
                  onSelect={() => { useOfflineStore.getState().setLanModalOpen(true); close(); }}
                  className={itemClass}
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="flex items-center gap-2.5"><Wifi size={15} strokeWidth={1.75} />Local LAN Mode (No Internet)</span>
                </Command.Item>
                <Command.Item
                  value="offline mini games typing 2048 tic tac toe"
                  onSelect={() => { useOfflineStore.getState().setGamesModalOpen(true); close(); }}
                  className={itemClass}
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="flex items-center gap-2.5"><Gamepad2 size={15} strokeWidth={1.75} />Offline Mini-Games (Typing · 2048 · TTT)</span>
                </Command.Item>
              </Command.Group>

              <Command.Group heading="Settings & Actions" className={GROUP_HEADING_CLASS}>
                <Command.Item
                  value="toggle potato lite rich mode performance"
                  onSelect={() => { togglePotatoMode(); close(); }}
                  className={itemClass}
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="flex items-center gap-2.5">
                    <Gauge size={15} strokeWidth={1.75} />
                    {potatoMode ? 'Switch to Rich Mode' : 'Switch to Potato / Lite Mode'}
                  </span>
                </Command.Item>
                <Command.Item
                  value="mark all channels read shift esc"
                  onSelect={() => { useAppStore.getState().markAllChannelsRead(); close(); }}
                  className={itemClass}
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="flex items-center gap-2.5"><Settings size={15} strokeWidth={1.75} />Mark all channels as read</span>
                  <kbd className="mono-font text-[10.5px]" style={{ color: 'var(--text-muted)' }}>Shift+Esc</kbd>
                </Command.Item>
                <Command.Item
                  value="onboarding setup wizard first launch"
                  onSelect={() => { useAppStore.getState().setOnboardingOpen(true); close(); }}
                  className={itemClass}
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span className="flex items-center gap-2.5"><Settings size={15} strokeWidth={1.75} />Run Setup Wizard (Onboarding)</span>
                </Command.Item>
                {SETTINGS_ITEMS.map((item) => (
                  <Command.Item
                    key={item.id}
                    value={`${item.label} ${item.keywords}`}
                    onSelect={() => { openSettings(item.id); close(); }}
                    className={itemClass}
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span className="flex items-center gap-2.5"><Settings size={15} strokeWidth={1.75} />{item.label}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
