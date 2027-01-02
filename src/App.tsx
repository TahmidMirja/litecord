import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { domAnimation, LazyMotion } from 'motion/react';
import * as Dialog from '@radix-ui/react-dialog';
import { Topbar } from './components/shell/Topbar';
import { Dock } from './components/shell/Dock';
import { Sidebar } from './components/shell/Sidebar';
import { RightDrawer } from './components/shell/RightDrawer';
import { MobileBottomBar } from './components/shell/MobileBottomBar';
import { WindowControls } from './components/shell/WindowControls';
import { GlobalModalsRoot } from './components/shell/GlobalModalsRoot';
import { ViewErrorBoundary } from './components/ui/ViewErrorBoundary';
import StyleStudio from './features/studio/StyleStudio';
import { MessagePane } from './components/chat/MessagePane';
import { FriendsHub } from './components/friends/FriendsHub';
import { ProfilePopover } from './components/ui/ProfilePopover';
import { LcTooltipProvider, OfflineBanner } from './components/ui/primitives';
import { UpdateBanner } from './components/ui/UpdateBanner';
import { VoiceStage } from './components/call/VoiceStage';
import { CallPopout } from './components/call/CallPopout';
import SettingsModal from './features/settings/SettingsModal';
import SoundboardDrawer from './features/soundboard/SoundboardDrawer';
import ServerAdminModal from './features/server-admin/ServerAdminModal';
import QuickSearchModal from './features/search/QuickSearchModal';
import { GroupDmSettingsModal } from './components/friends/GroupDmSettingsModal';
import { AuthGate } from './features/auth/AuthGate';
import { MfaChallengeScreen } from './features/auth/MfaChallengeScreen';
import { SplashScreen } from './features/auth/SplashScreen';
import { ServerSetupWizard } from './features/setup/ServerSetupWizard';
import { OfflineWorkspace } from './features/setup/OfflineWorkspace';
import {
  getEffectiveServerConfig,
  hydrateServerConfigFromTauri,
  isStandaloneOfflineMode,
  subscribeServerConfig,
} from './lib/serverConfig';
import {
  checkForAppUpdate,
  downloadAndInstallUpdate,
  restartAppToUpdate,
  type UpdateInfo,
  type UpdateProgress,
  type UpdateState,
} from './lib/updater';
import {
  applyDocumentTheme,
  buildSelfPresencePayload,
  isContentMentioningSelf,
  useAppStore,
} from './stores/useAppStore';
import { getSupabase, getSupabaseHost } from './lib/supabase';
import { broadcastCallInvite, onCallInvite, onSoundboardTrigger, realtimeManager } from './lib/realtime';
import { invoke } from '@tauri-apps/api/core';
import { getSfxSettings, playSfx, setSfxDndActive, setSfxStreamerMode, startIncomingRingtone, stopRingtone, type SfxEvent } from './lib/sfx';
import { popDueReminders } from './lib/reminders';
import { isUuid } from './lib/supabaseData';
import { useVoiceStore } from './stores/useVoiceStore';
import {
  getProcessTelemetry,
  isForegroundFullscreen,
  isTauri,
  listenDeepLinks,
  onHotkeyToggleDeafen,
  onHotkeyToggleMute,
  onPttState,
  onSleepState,
  onTrayTogglePotato,
  probePingMs,
  pushOverlayState,
  sendNativeNotification,
  setOverlayEnabled,
  winSetZoom,
  winToggleFullscreen,
} from './lib/tauri';
import type { ChannelItem, ChatMessage, ServerItem } from './types/models';

import { CreateJoinServerModal } from './features/server-admin/CreateJoinServerModal';
import DiscoverPage from './features/discover/DiscoverPage';
import GroupDmModal from './components/friends/GroupDmModal';
import { KeyboardShortcutsModal } from './components/ui/KeyboardShortcutsModal';
import { LightboxModal } from './components/chat/LightboxModal';
import { IncomingCallModal } from './components/call/IncomingCallModal';
import { OfflineBanner as OfflineModePill } from './components/shell/OfflineBanner';
import { UiZoomHud } from './components/ui/UiZoomHud';
import { useOfflineStore } from './stores/useOfflineStore';

import ScratchpadModal from './features/notes/ScratchpadModal';
import LanModeModal from './features/lan/LanModeModal';
import OfflineMiniGamesModal from './features/games/OfflineMiniGamesModal';

// Strict lazy code-splitting for heavy secondary views only (tiny offline tools are bundled statically so they ALWAYS open offline!)
const LiveKitEngine = lazy(() => import('./features/call/LiveKitEngine'));
const AuthModal = lazy(() => import('./features/auth/AuthModal'));
const OnboardingModal = lazy(() => import('./features/onboarding/OnboardingModal'));
const EventsModal = lazy(() => import('./features/events/EventsModal'));
const XpLeaderboardView = lazy(() => import('./features/xp/XpLeaderboardView'));

function OfflineModalsHost() {
  const scratchpadOpen = useOfflineStore((s) => s.scratchpadOpen);
  const lanModalOpen = useOfflineStore((s) => s.lanModalOpen);
  const gamesModalOpen = useOfflineStore((s) => s.gamesModalOpen);
  const setScratchpadOpen = useOfflineStore((s) => s.setScratchpadOpen);
  const setLanModalOpen = useOfflineStore((s) => s.setLanModalOpen);
  const setGamesModalOpen = useOfflineStore((s) => s.setGamesModalOpen);

  if (!scratchpadOpen && !lanModalOpen && !gamesModalOpen) return null;
  return (
    <>
      {scratchpadOpen && (
        <ViewErrorBoundary name="Offline Scratchpad" onReset={() => setScratchpadOpen(false)}>
          <ScratchpadModal onClose={() => setScratchpadOpen(false)} />
        </ViewErrorBoundary>
      )}
      {lanModalOpen && (
        <ViewErrorBoundary name="Local LAN Mode" onReset={() => setLanModalOpen(false)}>
          <LanModeModal onClose={() => setLanModalOpen(false)} />
        </ViewErrorBoundary>
      )}
      {gamesModalOpen && (
        <ViewErrorBoundary name="Offline Mini-Games" onReset={() => setGamesModalOpen(false)}>
          <OfflineMiniGamesModal onClose={() => setGamesModalOpen(false)} />
        </ViewErrorBoundary>
      )}
    </>
  );
}
const ForumView = lazy(() => import('./features/forums/ForumView'));
const WikiChannelView = lazy(() => import('./features/wiki/WikiChannelView'));
import { useCosmeticsStore } from './stores/useCosmeticsStore';
import { AppLockOverlay } from './features/lock/AppLockOverlay';
import { WelcomeBackDigestCard } from './features/digest/WelcomeBackDigestCard';
import { loadAppLockConfig, loadPrivacyBlur, loadStoredPin, savePrivacyBlur } from './lib/appLock';
const ServerWelcomeCard = lazy(() => import('./features/onboarding/ServerWelcomeCard'));
const ThreadDrawer = lazy(() =>
  import('./components/chat/ThreadDrawer').then((m) => ({ default: m.ThreadDrawer })),
);

const INVITE_CODE_RE = /^[a-zA-Z0-9_-]{3,40}$/;

function isDesktopTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function flashTaskbarAttention(critical: boolean): void {
  if (!isDesktopTauri()) return;
  void invoke('flash_taskbar', { critical }).catch(() => {});
}

function clearTaskbarAttention(): void {
  if (!isDesktopTauri()) return;
  void invoke('clear_taskbar_flash').catch(() => {});
}

function escapeRegExpSafe(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isMessageMentioningSelf(
  rec: Record<string, unknown>,
  channelId: string,
  st: ReturnType<typeof useAppStore.getState>,
): boolean {
  const selfId = st.authUserId;
  if (!selfId) return false;

  const content = typeof rec.content === 'string' ? rec.content : '';
  if (content && isContentMentioningSelf(content, st.remoteProfile)) return true;

  // Check role mention (@roleName) for the user's role in that specific server
  if (content) {
    const ch = st.channels.find((c) => c.id === channelId);
    if (ch) {
      const selfMember = st.serverMembersById[ch.serverId]?.find((m) => m.id === selfId);
      const roleLabel = selfMember?.roleLabel?.trim();
      if (roleLabel && roleLabel.length >= 2) {
        const roleRe = new RegExp(`@${escapeRegExpSafe(roleLabel)}\\b`, 'i');
        if (roleRe.test(content)) return true;
      }
    }
  }

  // Check reply-to-self against cached channel history
  const replyToId = typeof rec.reply_to_id === 'string' && rec.reply_to_id ? rec.reply_to_id : null;
  if (replyToId) {
    const replied = (st.messagesByChannel[channelId] ?? []).find((m) => m.id === replyToId);
    if (replied?.authorId === selfId) return true;
  }

  return false;
}

type PendingChannelLink = {
  channelId: string;
  messageId?: string;
};

function parseDeepLink(rawUrl: string):
  | { kind: 'invite'; code: string }
  | { kind: 'channel'; channelId: string; messageId?: string }
  | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'litecord:') return null;
    const host = parsed.hostname.toLowerCase();
    const parts = parsed.pathname.split('/').filter(Boolean).map(decodeURIComponent);

    if (host === 'invite') {
      const code = (parts[0] || parsed.searchParams.get('code') || '').trim();
      if (INVITE_CODE_RE.test(code)) return { kind: 'invite', code };
      return null;
    }

    if (host === 'channels') {
      // Supports litecord://channels/<cid>/<mid> and litecord://channels/<serverId>/<cid>/<mid>
      if (parts.length === 1) {
        return { kind: 'channel', channelId: parts[0] };
      }
      if (parts.length === 2) {
        return { kind: 'channel', channelId: parts[0], messageId: parts[1] };
      }
      if (parts.length >= 3) {
        return { kind: 'channel', channelId: parts[1], messageId: parts[2] };
      }
    }
    return null;
  } catch {
    return null;
  }
}

function rulesAcceptedStorageKey(serverId: string, userId: string): string {
  return `lc.rules_accepted.v1.${serverId}.${userId}`;
}

function getOrderedServerChannels(
  channels: ChannelItem[],
  server: ServerItem | undefined,
): ChannelItem[] {
  if (!server) return [];
  const serverChannels = channels.filter((c) => c.serverId === server.id);
  const dbCats = [...(server.categories ?? [])].sort((a, b) => a.position - b.position);
  const assignedIds = new Set<string>();
  const ordered: ChannelItem[] = [];

  for (const cat of dbCats) {
    const items = serverChannels
      .filter((c) => (c.categoryId ?? null) === cat.id)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    for (const item of items) {
      assignedIds.add(item.id);
      ordered.push(item);
    }
  }

  const leftovers = serverChannels
    .filter((c) => !assignedIds.has(c.id))
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

  if (dbCats.length === 0) {
    for (const catName of Array.from(new Set(leftovers.map((c) => c.category)))) {
      ordered.push(...leftovers.filter((c) => c.category === catName));
    }
  } else {
    ordered.push(...leftovers);
  }
  return ordered;
}

function hasOpenRadixOverlay(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(
    document.querySelector(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]',
    ),
  );
}

const UI_ZOOM_KEY = 'litecord.uiZoom.v2';
const DEFAULT_UI_ZOOM = 1.0;
const MIN_UI_ZOOM = 0.85;
const MAX_UI_ZOOM = 1.35;

export function applyUiZoom(zoom: number, showHud = true): number {
  const clamped = Math.min(MAX_UI_ZOOM, Math.max(MIN_UI_ZOOM, Math.round(zoom * 100) / 100));
  if (typeof document !== 'undefined') {
    // NEVER use CSS `document.documentElement.style.zoom` — in WebView2/Chromium it
    // multiplies `100vw`/`100vh` and clips Minimize/Maximize/Close + bottom composer off-screen!
    (document.documentElement.style as CSSStyleDeclaration & { zoom?: string }).zoom = '';
    if (isTauri) {
      document.documentElement.style.fontSize = '';
      void winSetZoom(clamped);
    } else {
      document.documentElement.style.fontSize = `${Math.round(16 * clamped * 100) / 100}px`;
    }
    if (showHud) {
      try {
        window.dispatchEvent(new CustomEvent('lc:ui-zoom-hud', { detail: Math.round(clamped * 100) }));
      } catch {}
    }
  }
  try {
    localStorage.removeItem('litecord.uiZoom.v1');
    localStorage.setItem(UI_ZOOM_KEY, String(clamped));
  } catch {}
  return clamped;
}

export function loadUiZoom(): number {
  try {
    const raw = Number(localStorage.getItem(UI_ZOOM_KEY));
    if (Number.isFinite(raw) && raw >= MIN_UI_ZOOM && raw <= MAX_UI_ZOOM) return raw;
  } catch {}
  return DEFAULT_UI_ZOOM;
}

export default function App() {
  const [configReady, setConfigReady] = useState(false);
  const [hasServerConfig, setHasServerConfig] = useState(() => Boolean(getEffectiveServerConfig()));
  const [offlineStandalone, setOfflineStandalone] = useState(() => isStandaloneOfflineMode());
  const [switchServerOpen, setSwitchServerOpen] = useState(false);
  const [switchAccountOpen, setSwitchAccountOpen] = useState(false);
  const [switchAccountEmail, setSwitchAccountEmail] = useState('');
  const authReady = useAppStore((s) => s.authReady);
  const authUserId = useAppStore((s) => s.authUserId);

  // Global non-destructive navigation events from Settings / AuthGate / ServerConnectionCard
  useEffect(() => {
    const onSwitchServer = () => setSwitchServerOpen(true);
    const onSwitchAccount = (ev: Event) => {
      const detail = (ev as CustomEvent<{ email?: string }>).detail;
      setSwitchAccountEmail(detail?.email ?? '');
      setSwitchAccountOpen(true);
    };
    window.addEventListener('lc:open-switch-server', onSwitchServer);
    window.addEventListener('lc:open-switch-account', onSwitchAccount);
    return () => {
      window.removeEventListener('lc:open-switch-server', onSwitchServer);
      window.removeEventListener('lc:open-switch-account', onSwitchAccount);
    };
  }, []);
  const authNotice = useAppStore((s) => s.authNotice);
  const pendingInviteCode = useAppStore((s) => s.pendingInviteCode);
  const viewMode = useAppStore((s) => s.viewMode);
  const activeServerId = useAppStore((s) => s.activeServerId);
  const activeChannelId = useAppStore((s) => s.activeChannelId);
  const activeDmId = useAppStore((s) => s.activeDmId);
  const activeVoiceViewChannelId = useAppStore((s) => s.activeVoiceViewChannelId);
  const drawerOpen = useAppStore((s) => s.drawerOpen);
  const quickSearchOpen = useAppStore((s) => s.quickSearchOpen);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const activeCall = useAppStore((s) => s.activeCall);
  const callPopoutOpen = useAppStore((s) => s.callPopoutOpen);
  const soundboardOpen = useAppStore((s) => s.soundboardOpen);
  const serverAdminOpen = useAppStore((s) => s.serverAdminOpen);
  const createServerModalOpen = useAppStore((s) => s.createServerModalOpen);
  const groupDmModalOpen = useAppStore((s) => s.groupDmModalOpen);
  const groupDmSettingsOpen = useAppStore((s) => s.groupDmSettingsOpen);
  const eventsModalOpen = useAppStore((s) => s.eventsModalOpen);
  const xpLeaderboardOpen = useAppStore((s) => s.xpLeaderboardOpen);
  const authModalOpen = useAppStore((s) => s.authModalOpen);
  const onboardingOpen = useAppStore((s) => s.onboardingOpen);
  const activeThreadMessage = useAppStore((s) => s.activeThreadMessage);
  const lightboxAttachment = useAppStore((s) => s.lightboxAttachment);
  const incomingCall = useAppStore((s) => s.incomingCall);
  const theme = useAppStore((s) => s.theme);
  const density = useAppStore((s) => s.density);
  const customAccent = useAppStore((s) => s.customAccent);
  const fontScale = useAppStore((s) => s.fontScale);
  const glassEnabled = useAppStore((s) => s.glassEnabled);
  const glassOpacity = useAppStore((s) => s.glassOpacity);
  const userStatus = useAppStore((s) => s.userStatus);
  const streamerMode = useAppStore((s) => s.streamerMode);
  const potatoMode = useAppStore((s) => s.potatoMode);
  const sleeping = useAppStore((s) => s.sleeping);
  const toasts = useAppStore((s) => s.toasts);
  const servers = useAppStore((s) => s.servers);
  const channels = useAppStore((s) => s.channels);
  const dms = useAppStore((s) => s.dms);
  const serverOwners = useAppStore((s) => s.serverOwners);

  const [authError, setAuthError] = useState<string | null>(null);
  const [authBootSeq, setAuthBootSeq] = useState(0);
  const [mfaChallenge, setMfaChallenge] = useState<{
    userId: string;
    factorId: string;
    friendlyName: string;
  } | null>(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [retryingNetwork, setRetryingNetwork] = useState(false);
  const [pendingChannelLink, setPendingChannelLink] = useState<PendingChannelLink | null>(null);
  const [welcomeGateServerId, setWelcomeGateServerId] = useState<string | null>(null);
  const [welcomeDismissed, setWelcomeDismissed] = useState<Record<string, boolean>>({});
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [appLocked, setAppLocked] = useState(false);
  const studioOpen = useCosmeticsStore((s) => s.studioOpen);
  const usersById = useAppStore((s) => s.usersById);

  // Auto-exit Style Studio when user navigates to a server, DM, Discover, or Voice Stage
  useEffect(() => {
    if (studioOpen && (viewMode !== 'dms' || activeDmId !== null || activeVoiceViewChannelId !== null)) {
      useCosmeticsStore.getState().setStudioOpen(false);
    }
  }, [studioOpen, viewMode, activeDmId, activeVoiceViewChannelId]);

  // Global toast bridge for modals (e.g. Lightbox saved Downloads notification)
  useEffect(() => {
    const onToast = (ev: Event) => {
      const msg = (ev as CustomEvent<string>).detail;
      if (typeof msg === 'string' && msg) {
        useAppStore.getState().addToast(msg);
      }
    };
    window.addEventListener('lc:toast', onToast);
    return () => window.removeEventListener('lc:toast', onToast);
  }, []);

  // Subscribe live Supabase Realtime cosmetics sync & batch-load equipped cosmetics for all known users
  useEffect(() => {
    const store = useCosmeticsStore.getState();
    store.subscribeRealtime(authUserId);
    if (authUserId) void store.loadUserCosmetics(authUserId);
    return () => store.unsubscribeRealtime();
  }, [authUserId]);

  useEffect(() => {
    if (!authUserId) return;
    const sb = getSupabase();
    if (!sb) return;
    const userIds = Object.keys(usersById).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    const existing = useCosmeticsStore.getState().byUserId;
    const missing = userIds.filter((id) => !(id in existing)).slice(0, 120);
    if (missing.length === 0) return;
    void sb
      .from('profiles')
      .select('id,avatar_decoration_id,nameplate_id,profile_effect_id,profile_frame_id')
      .in('id', missing)
      .then(({ data }) => {
        if (data && data.length > 0) useCosmeticsStore.getState().hydrateProfiles(data, authUserId);
      });
  }, [authUserId, usersById]);

  // Lightweight privacy-safe Game Activity detector (only known PC games, zero browser tabs/docs!)
  useEffect(() => {
    if (!authUserId || !isDesktopTauri()) return;
    let lastGame: string | null = null;
    const check = () => {
      void invoke<string | null>('get_active_game')
        .then((game) => {
          const clean = game && game.trim() ? game.trim() : null;
          if (clean === lastGame) return;
          lastGame = clean;
          const st = useAppStore.getState();
          const me = st.usersById[authUserId];
          useAppStore.setState((s) => ({
            presenceByUserId: {
              ...s.presenceByUserId,
              [authUserId]: {
                ...(s.presenceByUserId[authUserId] ?? {
                  userId: authUserId,
                  status: me?.status ?? 'online',
                  voiceChannelId: st.activeCall?.channelId ?? null,
                  muted: Boolean(st.activeCall?.muted),
                  deafened: Boolean(st.activeCall?.deafened),
                  camera: Boolean(st.activeCall?.cameraOn),
                  streaming: Boolean(st.activeCall?.screenSharing),
                  lastSeen: Date.now(),
                }),
                activityGame: clean,
                lastSeen: Date.now(),
              },
            },
          }));
          // Broadcast as dedicated activityGame field (NEVER overwrites user's manual customStatus!)
          realtimeManager.updatePresence({
            userId: authUserId,
            status: me?.status ?? 'online',
            customStatus: me?.customStatus ?? '',
            activityGame: clean,
            voiceChannelId: st.activeCall?.channelId ?? null,
            muted: Boolean(st.activeCall?.muted),
            deafened: Boolean(st.activeCall?.deafened),
            camera: Boolean(st.activeCall?.cameraOn),
            streaming: Boolean(st.activeCall?.screenSharing),
          });
        })
        .catch(() => {});
    };
    check();
    const timer = window.setInterval(check, 8_000);
    return () => window.clearInterval(timer);
  }, [authUserId]);

  // Keep body.lc-potato-mode synced for instant GPU CSS animation pause
  useEffect(() => {
    document.body.classList.toggle('lc-potato-mode', Boolean(potatoMode));
  }, [potatoMode]);

  // Global Privacy Blur (Ctrl+Shift+B) & App Lock (Ctrl+Shift+L) hotkeys + idle auto-lock
  useEffect(() => {
    if (loadPrivacyBlur()) document.body.classList.add('lc-privacy-blur');
    const toggleBlur = () => {
      const next = !document.body.classList.contains('lc-privacy-blur');
      document.body.classList.toggle('lc-privacy-blur', next);
      savePrivacyBlur(next);
    };
    const lockIfSet = () => {
      if (loadStoredPin()) setAppLocked(true);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || !e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k === 'b') { e.preventDefault(); toggleBlur(); }
      else if (k === 'l' && loadStoredPin()) { e.preventDefault(); setAppLocked(true); }
    };
    window.addEventListener('lc:toggle-privacy-blur', toggleBlur);
    window.addEventListener('lc:lock-app', lockIfSet);
    window.addEventListener('keydown', onKey);
    let lastTouch = Date.now();
    const bump = () => { lastTouch = Date.now(); };
    window.addEventListener('pointerdown', bump, { passive: true });
    window.addEventListener('keydown', bump, { passive: true });
    const idleTimer = window.setInterval(() => {
      const cfg = loadAppLockConfig();
      if (cfg.enabled && cfg.idleMinutes > 0 && loadStoredPin() && Date.now() - lastTouch >= cfg.idleMinutes * 60_000) {
        setAppLocked(true);
      }
    }, 30_000);
    return () => {
      window.removeEventListener('lc:toggle-privacy-blur', toggleBlur);
      window.removeEventListener('lc:lock-app', lockIfSet);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', bump);
      window.removeEventListener('keydown', bump);
      window.clearInterval(idleTimer);
    };
  }, []);

  const [updState, setUpdState] = useState<UpdateState>('idle');
  const [updInfo, setUpdInfo] = useState<UpdateInfo | null>(null);
  const [updProgress, setUpdProgress] = useState<UpdateProgress | null>(null);
  const [updMessage, setUpdMessage] = useState<string | null>(null);
  const [updDismissed, setUpdDismissed] = useState(false);

  const redeemInFlightRef = useRef<string | null>(null);
  const typingUsersMapRef = useRef<Map<string, number>>(new Map());
  const callRingTimerRef = useRef<number | null>(null);
  const cancelledCallAtRef = useRef<Map<string, number>>(new Map());

  const clearCallRingTimer = useCallback(() => {
    if (callRingTimerRef.current !== null) {
      window.clearTimeout(callRingTimerRef.current);
      callRingTimerRef.current = null;
    }
  }, []);

  const retryAuthBoot = useCallback(() => {
    setAuthError(null);
    useAppStore.setState({ authReady: false });
    setAuthBootSeq((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void hydrateServerConfigFromTauri().finally(() => {
      if (cancelled) return;
      setHasServerConfig(Boolean(getEffectiveServerConfig()));
      setOfflineStandalone(isStandaloneOfflineMode());
      setConfigReady(true);
    });
    const unsub = subscribeServerConfig(() => {
      setHasServerConfig(Boolean(getEffectiveServerConfig()));
      setOfflineStandalone(isStandaloneOfflineMode());
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  // Boot theme, SFX mode flags & real Supabase Auth listener (ZERO fake session!)
  useEffect(() => {
    const s = useAppStore.getState();
    applyDocumentTheme(
      s.theme,
      s.density,
      s.potatoMode,
      s.customAccent,
      s.fontScale,
      s.glassEnabled,
      s.glassOpacity,
    );
    setSfxDndActive(s.userStatus === 'dnd');
    setSfxStreamerMode(s.streamerMode);

    const sb = getSupabase();
    if (!sb) {
      useAppStore.setState({ authReady: true });
      return;
    }

    let cancelled = false;
    setAuthError(null);

    const resolveSessionWithMfa = async (userId: string | null) => {
      if (cancelled) return;
      if (!userId) {
        setMfaChallenge(null);
        void useAppStore.getState().syncAuthSession(null);
        return;
      }
      try {
        const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
        if (cancelled) return;
        if (aal?.currentLevel === 'aal1' && aal?.nextLevel === 'aal2') {
          const { data: factors } = await sb.auth.mfa.listFactors();
          if (cancelled) return;
          const verifiedTotp = (factors?.totp ?? []).find((f) => f.status === 'verified');
          if (verifiedTotp) {
            setMfaChallenge({
              userId,
              factorId: verifiedTotp.id,
              friendlyName: verifiedTotp.friendly_name || 'Authenticator App',
            });
            useAppStore.setState({ authReady: true });
            return;
          }
        }
      } catch {
        // If MFA API is unreachable, fail closed only when aal2 is confirmed above
      }
      if (cancelled) return;
      setMfaChallenge(null);
      void useAppStore.getState().syncAuthSession(userId);
    };

    void sb.auth
      .getSession()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setAuthError(error.message || 'Could not restore your session.');
          return;
        }
        void resolveSessionWithMfa(data.session?.user?.id ?? null);
      })
      .catch((err) => {
        if (cancelled) return;
        setAuthError(err instanceof Error ? err.message : 'Unable to reach LiteCord authentication.');
      });

    const { data: sub } = sb.auth.onAuthStateChange((evt, session) => {
      if (cancelled) return;
      const uid = session?.user?.id ?? null;
      // Ignore silent hourly TOKEN_REFRESHED when already authenticated — prevents full workspace re-sync & freeze!
      if (evt === 'TOKEN_REFRESHED' && uid && useAppStore.getState().authUserId === uid) {
        return;
      }
      setAuthError(null);
      void resolveSessionWithMfa(uid);
    });

    const onUnload = () => realtimeManager.disposeAll();
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);

    return () => {
      cancelled = true;
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pagehide', onUnload);
      sub.subscription.unsubscribe();
      realtimeManager.disposeAll();
    };
  }, [authBootSeq]);

  // Auto-Idle after 5 minutes of no mouse/keyboard/scroll activity (auto-restores Online on return!)
  useEffect(() => {
    if (!authUserId) return;
    const IDLE_TIMEOUT_MS = 5 * 60 * 1000;
    let lastActiveAt = Date.now();
    let autoIdled = false;

    const markActive = () => {
      const now = Date.now();
      if (now - lastActiveAt < 2_500 && !autoIdled) return;
      lastActiveAt = now;
      if (autoIdled) {
        autoIdled = false;
        useAppStore.getState().setTransientIdle(false);
      }
    };

    const checker = window.setInterval(() => {
      const st = useAppStore.getState();
      // Never auto-idle during an active voice/video call, and NEVER overwrite preferred_status in DB!
      if (
        !autoIdled &&
        !st.activeCall &&
        st.userStatus === 'online' &&
        Date.now() - lastActiveAt >= IDLE_TIMEOUT_MS
      ) {
        autoIdled = true;
        st.setTransientIdle(true);
        playSfx('idle_chime');
      }
    }, 15_000);

    const opts: AddEventListenerOptions = { passive: true };
    window.addEventListener('mousemove', markActive, opts);
    window.addEventListener('mousedown', markActive, opts);
    window.addEventListener('keydown', markActive, opts);
    window.addEventListener('wheel', markActive, opts);
    window.addEventListener('touchstart', markActive, opts);

    return () => {
      window.clearInterval(checker);
      window.removeEventListener('mousemove', markActive);
      window.removeEventListener('mousedown', markActive);
      window.removeEventListener('keydown', markActive);
      window.removeEventListener('wheel', markActive);
      window.removeEventListener('touchstart', markActive);
    };
  }, [authUserId]);

  // Network connectivity listener -> OfflineBanner + auto-resync on reconnect
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      const st = useAppStore.getState();
      if (st.authUserId) {
        void st.refreshWorkspace();
        const cid = st.viewMode === 'dms' ? st.activeDmId : st.activeChannelId;
        if (cid && isUuid(cid)) void st.loadChannelHistory(cid);
      }
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Live document theme sync (including glassEnabled & glassOpacity updates from Settings!)
  useEffect(() => {
    applyDocumentTheme(theme, density, potatoMode, customAccent, fontScale, glassEnabled, glassOpacity);
  }, [theme, density, potatoMode, customAccent, fontScale, glassEnabled, glassOpacity]);

  // Keep SFX silence flags in sync with DND & Streamer Mode
  useEffect(() => {
    setSfxDndActive(userStatus === 'dnd');
    setSfxStreamerMode(streamerMode);
  }, [userStatus, streamerMode]);

  // Clear Windows taskbar flash whenever user returns focus to LiteCord
  useEffect(() => {
    const onFocus = () => clearTaskbarAttention();
    const onVisibility = () => {
      if (!document.hidden && document.hasFocus()) clearTaskbarAttention();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Global Realtime Workspace DB changes, Live Presence & Cross-Channel @mention / DM delivery
  useEffect(() => {
    if (!authUserId) return;
    const payload = buildSelfPresencePayload(useAppStore.getState());
    if (!payload) return;

    const handleGlobalMessage = async (rec: Record<string, unknown>) => {
      const msgId = typeof rec.id === 'string' ? rec.id : '';
      const channelId = typeof rec.channel_id === 'string' ? rec.channel_id : '';
      const authorId = typeof rec.author_id === 'string' ? rec.author_id : '';
      if (!channelId || !authorId || authorId === authUserId) return;

      const isThreadReply =
        rec.thread_parent_id !== null &&
        rec.thread_parent_id !== undefined &&
        rec.thread_parent_id !== '';
      if (isThreadReply || Boolean(rec.deleted_at)) return;

      let st = useAppStore.getState();
      let dmRow = st.dms.find((d) => d.id === channelId);
      let chRow = st.channels.find((c) => c.id === channelId);

      // New-DM race: refresh workspace and verify DM membership via RLS before notifying
      if (!dmRow && !chRow && isUuid(channelId)) {
        void st.refreshWorkspace();
        const sb = getSupabase();
        if (sb) {
          const { data, error } = await sb
            .from('channels')
            .select('id,kind,name')
            .eq('id', channelId)
            .maybeSingle();
          if (error || !data) return;
          st = useAppStore.getState();
          dmRow = st.dms.find((d) => d.id === channelId);
          chRow = st.channels.find((c) => c.id === channelId);
          if (!dmRow && !chRow && data.kind !== 'dm' && data.kind !== 'group_dm') return;
        } else {
          return;
        }
      }

      const isDm = Boolean(dmRow) || !chRow;
      const content = typeof rec.content === 'string' ? rec.content : '';
      const isMention = isMessageMentioningSelf(rec, channelId, st);
      const isMuted = st.isChannelMuted(channelId);
      const silencedByMode = st.userStatus === 'dnd' || st.streamerMode;

      const activeRoomId =
        st.activeVoiceViewChannelId ||
        (st.viewMode === 'dms' ? (st.activeDmId ?? '') : st.viewMode === 'servers' ? st.activeChannelId : '');
      const windowFocused =
        typeof document !== 'undefined' && !document.hidden && document.hasFocus() && !st.sleeping;
      const isViewingFocused = windowFocused && activeRoomId === channelId;

      // Immediately update unread / mentions badge & bump active DM to the top of the list!
      if (!isViewingFocused) {
        const snippet = content.trim().slice(0, 80);
        useAppStore.setState((cur) => {
          const updatedDms = cur.dms.map((d) =>
            d.id === channelId
              ? {
                  ...d,
                  unread: d.unread + 1,
                  lastSnippet: snippet || d.lastSnippet,
                }
              : d,
          );
          const dmIdx = updatedDms.findIndex((d) => d.id === channelId);
          if (dmIdx > 0) {
            const [moved] = updatedDms.splice(dmIdx, 1);
            updatedDms.unshift(moved);
          }
          return {
            unreadClearedChannels: { ...cur.unreadClearedChannels, [channelId]: false },
            channels: cur.channels.map((c) =>
              c.id === channelId
                ? {
                    ...c,
                    unread: (c.unread ?? 0) + 1,
                    mentions: (c.mentions ?? 0) + (isMention ? 1 : 0),
                  }
                : c,
            ),
            dms: updatedDms,
          };
        });
      }

      if (isMuted || silencedByMode) return;

      // Deduplicated SFX playback across active-channel & global listeners
      if (isMention || isDm) {
        if (realtimeManager.claimMessageSfx(msgId)) {
          playSfx('mention_ping');
        }
      } else if (!isViewingFocused) {
        if (realtimeManager.claimMessageSfx(msgId)) {
          playSfx('message_ping');
        }
      }

      const authorName = st.usersById[authorId]?.displayName || dmRow?.name || 'New message';
      const chName = chRow?.name;
      const hasAttachments = Array.isArray(rec.attachments) && rec.attachments.length > 0;
      const previewBody = content.slice(0, 140) || (hasAttachments ? 'Sent an attachment' : 'New message');

      // Background / unfocused / minimized-to-tray attention: taskbar flash + OS notification
      if (!windowFocused) {
        flashTaskbarAttention(isMention || isDm);
        const isHidden = typeof document !== 'undefined' && document.hidden;
        const storeAlreadyNotified =
          isHidden &&
          activeRoomId === channelId &&
          (isDm || isContentMentioningSelf(content, st.remoteProfile));
        if (st.desktopNotifsEnabled && !storeAlreadyNotified) {
          const title = isDm
            ? authorName
            : isMention
              ? `${authorName} mentioned you in #${chName || 'channel'}`
              : `${authorName} in #${chName || 'channel'}`;
          void sendNativeNotification(title, previewBody);
        }
      } else if (activeRoomId !== channelId && (isMention || isDm)) {
        const toastText = isDm
          ? `DM from ${authorName}: ${previewBody.slice(0, 64)}`
          : `${authorName} mentioned you in #${chName || 'channel'}`;
        st.addToast(toastText);
      }
    };

    return realtimeManager.subscribeWorkspaceEvents(
      () => void useAppStore.getState().refreshWorkspace(),
      (map) => useAppStore.getState().applyPresenceMap(map),
      payload,
      (rec) => void handleGlobalMessage(rec),
    );
  }, [authUserId]);

  // DM / Group DM incoming call signaling over Realtime broadcast (with new-DM race fix & immediate ringtone)
  useEffect(() => {
    if (!authUserId) {
      clearCallRingTimer();
      return;
    }
    const cancelledMap = cancelledCallAtRef.current;

    const triggerIncomingRing = (
      payload: Parameters<Parameters<typeof onCallInvite>[0]>[0],
    ) => {
      const st = useAppStore.getState();
      const existing = st.ongoingCallsByChannel[payload.channelId];
      const participants = existing?.participants.includes(payload.callerId)
        ? existing.participants
        : [...(existing?.participants ?? []), payload.callerId];
      st.setOngoingCallForChannel(payload.channelId, {
        channelId: payload.channelId,
        participants,
        startedAt: existing?.startedAt ?? payload.at ?? Date.now(),
      });

      if (
        st.activeCall?.channelId !== payload.channelId &&
        st.userStatus !== 'dnd' &&
        !st.streamerMode &&
        (!st.incomingCall || st.incomingCall.channelId === payload.channelId)
      ) {
        st.setIncomingCall({
          callerName: payload.callerName,
          callerInitials: payload.callerInitials,
          callerColor: payload.callerColor,
          channelId: payload.channelId,
        });

        // Start ringtone DIRECTLY in App.tsx so it rings immediately even while in tray
        // (without waiting for the lazy IncomingCallModal chunk to download).
        if (st.chimesEnabled) {
          startIncomingRingtone();
        }

        const windowFocused =
          typeof document !== 'undefined' && !document.hidden && document.hasFocus() && !st.sleeping;
        if (!windowFocused) {
          flashTaskbarAttention(true);
          if (st.desktopNotifsEnabled) {
            void sendNativeNotification(
              `Incoming call from ${payload.callerName}`,
              'Click to open LiteCord and join',
            );
          }
        }

        clearCallRingTimer();
        const targetChannelId = payload.channelId;
        callRingTimerRef.current = window.setTimeout(() => {
          callRingTimerRef.current = null;
          stopRingtone();
          clearTaskbarAttention();
          const cur = useAppStore.getState();
          if (cur.incomingCall?.channelId === targetChannelId) {
            cur.setIncomingCall(null);
          }
        }, 45_000);
      }
    };

    const unsub = onCallInvite((payload) => {
      if (payload.callerId === authUserId) return;
      const st = useAppStore.getState();

      if (payload.type === 'cancel' || payload.type === 'end') {
        cancelledMap.set(payload.channelId, payload.at || Date.now());
        if (st.incomingCall?.channelId === payload.channelId) {
          clearCallRingTimer();
          stopRingtone();
          clearTaskbarAttention();
          st.setIncomingCall(null);
        }
        if (payload.type === 'end' && payload.ended) {
          st.setOngoingCallForChannel(payload.channelId, null);
        } else {
          const existing = st.ongoingCallsByChannel[payload.channelId];
          if (existing) {
            const nextParticipants = existing.participants.filter((id) => id !== payload.callerId);
            st.setOngoingCallForChannel(
              payload.channelId,
              nextParticipants.length === 0
                ? null
                : { ...existing, participants: nextParticipants },
            );
          }
        }
        return;
      }

      if (payload.type === 'decline') {
        if (
          st.activeCall?.channelId === payload.channelId &&
          !payload.isGroup &&
          useVoiceStore.getState().participants.filter((p) => !p.isLocal).length === 0
        ) {
          stopRingtone();
          st.addToast(`${payload.callerName} declined the call`);
        }
        return;
      }

      // payload.type === 'ring'
      const belongsToDm = st.dms.some((d) => d.id === payload.channelId);
      if (belongsToDm) {
        triggerIncomingRing(payload);
        return;
      }

      // New-DM race fix: refresh workspace and verify DM membership via RLS before dropping!
      if (!isUuid(payload.channelId)) return;
      const ringAt = payload.at || Date.now();
      void st.refreshWorkspace();
      const sb = getSupabase();
      if (!sb) return;
      void sb
        .from('channels')
        .select('id,kind,name')
        .eq('id', payload.channelId)
        .maybeSingle()
        .then(({ data, error }) => {
          if (error || !data || (data.kind !== 'dm' && data.kind !== 'group_dm')) return;
          if (useAppStore.getState().authUserId !== authUserId) return;
          const cancelledAt = cancelledMap.get(payload.channelId) ?? 0;
          if (cancelledAt >= ringAt) return;
          triggerIncomingRing(payload);
        });
    });

    const unsubSoundboard = onSoundboardTrigger((payload) => {
      if (payload.senderId === authUserId) return;
      const st = useAppStore.getState();
      if (!st.activeCall || st.activeCall.channelId !== payload.channelId) return;
      if (st.activeCall.deafened) return;
      const sfxCfg = getSfxSettings();
      if (sfxCfg.globalMuted) return;

      if (payload.kind === 'builtin' && payload.sfxEvent) {
        playSfx(payload.sfxEvent as SfxEvent);
        return;
      }
      if (payload.kind === 'custom' && payload.storagePath) {
        const sb = getSupabase();
        if (!sb) return;
        const rawPath = payload.storagePath;
        void (async () => {
          let playUrl: string | null = null;
          if (/^https?:\/\//i.test(rawPath)) {
            playUrl = rawPath;
          } else if (rawPath.startsWith('custom-assets/')) {
            playUrl = sb.storage.from('custom-assets').getPublicUrl(rawPath.slice('custom-assets/'.length)).data.publicUrl;
          } else {
            const clean = rawPath.startsWith('soundboard/') ? rawPath.slice('soundboard/'.length) : rawPath;
            const { data } = await sb.storage.from('soundboard').createSignedUrl(clean, 90);
            playUrl = data?.signedUrl ?? null;
          }
          if (!playUrl) return;
          const el = new Audio(playUrl);
          el.volume = Math.min(1, Math.max(0, sfxCfg.masterVolume));
          const sinkId = useVoiceStore.getState().selectedAudioOutputId;
          if (sinkId) {
            const sinkable = el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
            if (typeof sinkable.setSinkId === 'function') {
              void sinkable.setSinkId(sinkId).catch(() => {});
            }
          }
          void el.play().catch(() => {});
        })();
      }
    });

    return () => {
      clearCallRingTimer();
      stopRingtone();
      cancelledMap.clear();
      unsub();
      unsubSoundboard();
    };
  }, [authUserId, clearCallRingTimer]);

  // Dismiss incoming call modal & stop ringtone automatically if user joins that same call directly
  useEffect(() => {
    if (incomingCall && activeCall?.channelId === incomingCall.channelId) {
      clearCallRingTimer();
      stopRingtone();
      clearTaskbarAttention();
      useAppStore.getState().setIncomingCall(null);
    }
  }, [activeCall?.channelId, incomingCall, clearCallRingTimer]);

  // Active channel Realtime messages, scoped reactions/poll votes, typing & SFX pings
  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) ?? null,
    [channels, activeChannelId],
  );
  const activeServer = useMemo(
    () => servers.find((s) => s.id === activeServerId) ?? null,
    [servers, activeServerId],
  );
  const activeDm = useMemo(
    () => (activeDmId ? dms.find((d) => d.id === activeDmId) ?? null : null),
    [dms, activeDmId],
  );

  const canManageActiveServer = Boolean(
    authUserId && activeServerId && serverOwners[activeServerId] === authUserId,
  );

  const subscribedChId =
    activeVoiceViewChannelId ||
    (viewMode === 'dms' ? (activeDmId ?? '') : viewMode === 'servers' ? activeChannelId : '');

  const screenSharing = Boolean(activeCall?.screenSharing);
  const cameraOn = Boolean(activeCall?.cameraOn);

  const overlayEnabledPref = useVoiceStore((s) => s.overlayEnabled);
  const overlayOpacityPref = useVoiceStore((s) => s.overlayOpacity);
  const autoGameMode = useVoiceStore((s) => s.autoGameMode);
  const manualGameMode = useVoiceStore((s) => s.manualGameMode);
  const gameModeActive = useVoiceStore((s) => s.gameModeActive);
  const setGameModeActive = useVoiceStore((s) => s.setGameModeActive);

  // Auto-pause ambient motion during background, tray sleep, potato/game mode, or active video/screen share
  useEffect(() => {
    const root = document.documentElement;
    const syncAmbientPaused = () => {
      const shouldPause =
        document.hidden || potatoMode || gameModeActive || sleeping || screenSharing || cameraOn;
      root.classList.toggle('lc-ambient-paused', shouldPause);
    };
    syncAmbientPaused();
    document.addEventListener('visibilitychange', syncAmbientPaused);
    return () => {
      document.removeEventListener('visibilitychange', syncAmbientPaused);
    };
  }, [potatoMode, gameModeActive, sleeping, screenSharing, cameraOn]);

  useEffect(() => {
    const typingMap = typingUsersMapRef.current;
    if (!authUserId || !isUuid(subscribedChId)) {
      if (typingMap.size > 0) {
        typingMap.clear();
        useAppStore.getState().setTypingUsers([]);
      }
      return;
    }

    typingMap.clear();
    useAppStore.getState().setTypingUsers([]);
    let sweepTimer: number | null = null;

    const stopSweep = () => {
      if (sweepTimer !== null) {
        window.clearInterval(sweepTimer);
        sweepTimer = null;
      }
    };

    const flushTyping = () => {
      const now = Date.now();
      let changed = false;
      for (const [name, expiresAt] of typingMap) {
        if (expiresAt <= now) {
          typingMap.delete(name);
          changed = true;
        }
      }
      if (changed) {
        useAppStore.getState().setTypingUsers(Array.from(typingMap.keys()));
      }
      if (typingMap.size === 0) stopSweep();
    };

    const unsub = realtimeManager.subscribeChannel(
      subscribedChId,
      (payload, eventType) => {
        useAppStore.getState().applyRemoteMessageEvent(payload, eventType);
      },
      () => {
        void useAppStore.getState().loadChannelHistory(subscribedChId);
      },
      (typingUid) => {
        if (typingUid === authUserId) return;
        const u = useAppStore.getState().usersById[typingUid];
        const label = u?.displayName || 'Someone';
        const hadLabel = typingMap.has(label);
        typingMap.set(label, Date.now() + 3400);
        if (!hadLabel) {
          useAppStore.getState().setTypingUsers(Array.from(typingMap.keys()));
        }
        if (sweepTimer === null) {
          sweepTimer = window.setInterval(flushTyping, 1500);
        }
      },
      {
        selfUserId: authUserId,
        isActiveChannel: () => {
          const st = useAppStore.getState();
          const current =
            st.activeVoiceViewChannelId || (st.viewMode === 'dms' ? (st.activeDmId ?? '') : st.activeChannelId);
          return current === subscribedChId;
        },
        getUserStatus: () => useAppStore.getState().userStatus,
        isMuted: () => useAppStore.getState().isChannelMuted(subscribedChId),
        isMention: (rec) => {
          const st = useAppStore.getState();
          if (st.dms.some((d) => d.id === subscribedChId)) return true;
          return isMessageMentioningSelf(rec, subscribedChId, st);
        },
        getRelevantIds: () => {
          const list = useAppStore.getState().messagesByChannel[subscribedChId] ?? [];
          const messageIds = new Set<string>();
          const pollIds = new Set<string>();
          for (const m of list) {
            messageIds.add(m.id);
            if (m.poll?.id) pollIds.add(m.poll.id);
          }
          return { messageIds, pollIds };
        },
      },
    );
    return () => {
      stopSweep();
      if (typingMap.size > 0) {
        typingMap.clear();
        useAppStore.getState().setTypingUsers([]);
      }
      unsub();
    };
  }, [authUserId, subscribedChId]);

  // Deep link handler: litecord://invite/<code> and litecord://channels/<cid>/<mid>
  useEffect(() => {
    let cleanup: (() => void) | null = null;
    void listenDeepLinks((rawUrl) => {
      const parsed = parseDeepLink(rawUrl);
      if (!parsed) return;
      const st = useAppStore.getState();

      if (parsed.kind === 'invite') {
        if (!st.authUserId) {
          st.setPendingInviteCode(parsed.code);
          st.setAuthNotice('Sign in to accept your server invite.');
          return;
        }
        st.setPendingInviteCode(parsed.code);
      } else if (parsed.kind === 'channel') {
        setPendingChannelLink({ channelId: parsed.channelId, messageId: parsed.messageId });
      }
    }).then((unlisten) => {
      cleanup = unlisten;
    });
    return () => {
      if (cleanup) cleanup();
    };
  }, []);

  // Consume pending invite deep link once authenticated
  useEffect(() => {
    if (!authUserId || !pendingInviteCode) return;
    if (redeemInFlightRef.current === pendingInviteCode) return;
    const code = pendingInviteCode;
    redeemInFlightRef.current = code;

    void useAppStore
      .getState()
      .redeemLiveInvite(code)
      .then(() => {
        useAppStore.getState().addToast('Joined server from invite link!');
      })
      .catch((err) => {
        useAppStore.getState().setServerAdminOpen(true);
        useAppStore
          .getState()
          .addToast(err instanceof Error ? `Invite failed: ${err.message}` : `Could not redeem invite ${code}`);
      })
      .finally(() => {
        redeemInFlightRef.current = null;
        useAppStore.getState().setPendingInviteCode(null);
      });
  }, [authUserId, pendingInviteCode]);

  // Consume pending channel/message deep link once channels/DMs are hydrated
  useEffect(() => {
    if (!authUserId || !pendingChannelLink) return;
    const { channelId, messageId } = pendingChannelLink;
    const targetCh = channels.find((c) => c.id === channelId);
    if (targetCh) {
      const st = useAppStore.getState();
      st.selectServer(targetCh.serverId);
      st.selectChannel(targetCh.id);
      if (messageId) st.setJumpMessageId(messageId);
      setPendingChannelLink(null);
      return;
    }
    const targetDm = dms.find((d) => d.id === channelId);
    if (targetDm) {
      const st = useAppStore.getState();
      st.selectDm(targetDm.id);
      if (messageId) st.setJumpMessageId(messageId);
      setPendingChannelLink(null);
    }
  }, [authUserId, pendingChannelLink, channels, dms]);

  // Check if active server has unaccepted rules screening enabled
  useEffect(() => {
    if (viewMode !== 'servers' || !authUserId || !activeServerId || !isUuid(activeServerId)) {
      setWelcomeGateServerId(null);
      return;
    }
    if (welcomeDismissed[activeServerId]) {
      setWelcomeGateServerId(null);
      return;
    }
    try {
      if (localStorage.getItem(rulesAcceptedStorageKey(activeServerId, authUserId)) === 'true') {
        setWelcomeGateServerId(null);
        return;
      }
    } catch {}

    const sb = getSupabase();
    if (!sb) {
      setWelcomeGateServerId(null);
      return;
    }

    let cancelled = false;
    void sb
      .from('server_safety_settings')
      .select('rules_screening_enabled')
      .eq('server_id', activeServerId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data?.rules_screening_enabled) {
          setWelcomeGateServerId(null);
        } else {
          setWelcomeGateServerId(activeServerId);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [viewMode, authUserId, activeServerId, welcomeDismissed]);

  // Non-blocking background update check: on startup (3s), every 20 min while open, & on focus/reconnect.
  useEffect(() => {
    const SKIP_KEY = 'lc.skippedUpdateVersion';
    let lastCheckedAt = 0;
    const runCheck = (force = false) => {
      const now = Date.now();
      if (!force && now - lastCheckedAt < 10 * 60_000) return;
      lastCheckedAt = now;
      void checkForAppUpdate().then((res) => {
        if (res.state === 'available' && res.update) {
          let skipped: string | null = null;
          try {
            skipped = window.localStorage.getItem(SKIP_KEY);
          } catch {}
          if (skipped && skipped === res.update.version) return;
          setUpdState('available');
          setUpdInfo(res.update);
          setUpdMessage(res.message);
          setUpdDismissed(false);
        }
      }).catch(() => {});
    };
    const t = window.setTimeout(() => runCheck(true), 3000);
    const interval = window.setInterval(() => runCheck(true), 20 * 60_000);
    const onOnline = () => runCheck(true);
    const onFocus = () => runCheck(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearTimeout(t);
      window.clearInterval(interval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // Rich-Mode-Only transparent click-through In-Game Voice Overlay (zero IPC storm!)
  const voiceParticipants = useVoiceStore((s) => s.participants);
  const spotlightIdentity = useVoiceStore((s) => s.spotlightIdentity);
  // In-game overlay MUST stay visible when a fullscreen game triggers auto Game Mode!
  const shouldShowOverlay = Boolean(activeCall && !potatoMode && overlayEnabledPref);
  const overlayReadyRef = useRef(false);
  const lastOverlayPayloadRef = useRef('');
  const overlayPushTimerRef = useRef<number | null>(null);

  // Sync minimize-to-tray preference to Rust once at startup (prevents stale default mismatch)
  useEffect(() => {
    void import('./lib/tauri').then((m) => m.syncMinimizeToTray(useAppStore.getState().minimizeToTray));
  }, []);

  // Lightweight Auto Game Mode (skips when hidden/sleeping; 0% idle CPU)
  useEffect(() => {
    if (manualGameMode) {
      setGameModeActive(true);
      return;
    }
    if (!autoGameMode || !isTauri) {
      setGameModeActive(false);
      return;
    }
    let cancelled = false;
    const check = () => {
      if (document.hidden || useAppStore.getState().sleeping) return;
      void isForegroundFullscreen().then((fs) => {
        if (!cancelled) setGameModeActive(fs);
      });
    };
    const timer = window.setInterval(check, 12_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [autoGameMode, manualGameMode, setGameModeActive]);

  // Ctrl+Shift+O hotkey to toggle In-Game Mini Voice Overlay
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        const cur = useVoiceStore.getState().overlayEnabled;
        useVoiceStore.getState().setOverlayEnabledPref(!cur);
        useAppStore.getState().addToast(!cur ? 'In-game overlay enabled' : 'In-game overlay hidden');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Gentle 20s dispatcher for due Message Reminders & Scheduled Messages (atomic claim — zero duplicates!)
  const claimedScheduledRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!authUserId) return;
    const tick = () => {
      const dueRem = popDueReminders();
      for (const r of dueRem) {
        useAppStore.getState().addToast(`Reminder: ${r.snippet}`);
      }
      const sb = getSupabase();
      if (!sb) return;
      void (async () => {
        try {
          const { data } = await sb
            .from('scheduled_messages')
            .select('id,channel_id,content')
            .eq('author_id', authUserId)
            .eq('status', 'pending')
            .lte('scheduled_for', new Date().toISOString())
            .limit(5);
          if (!Array.isArray(data) || data.length === 0) return;
          for (const row of data) {
            const id = row.id as string;
            if (claimedScheduledRef.current.has(id)) continue;
            claimedScheduledRef.current.add(id);
            const { data: claimed, error: claimErr } = await sb
              .from('scheduled_messages')
              .update({ status: 'sent', updated_at: new Date().toISOString() })
              .eq('id', id)
              .eq('status', 'pending')
              .select('id');
            if (!claimErr && Array.isArray(claimed) && claimed.length > 0) {
              useAppStore.getState().sendMessage(row.channel_id as string, row.content as string);
            } else {
              claimedScheduledRef.current.delete(id);
            }
          }
        } catch {
          // Non-fatal network hiccup; retry on next tick
        }
      })();
    };
    const timer = window.setInterval(tick, 20_000);
    return () => window.clearInterval(timer);
  }, [authUserId]);

  // 1. Create/destroy overlay window ONLY when shouldShowOverlay actually flips!
  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    overlayReadyRef.current = false;
    lastOverlayPayloadRef.current = '';
    void setOverlayEnabled(shouldShowOverlay).then(() => {
      if (!cancelled && shouldShowOverlay) {
        overlayReadyRef.current = true;
      }
    });
    return () => {
      cancelled = true;
    };
  }, [shouldShowOverlay]);

  // 2. Push throttled (250ms) & deduplicated state updates — zero Win32 IPC storm!
  useEffect(() => {
    if (!isTauri || !shouldShowOverlay || !activeCall) return;
    if (overlayPushTimerRef.current !== null) return;
    overlayPushTimerRef.current = window.setTimeout(() => {
      overlayPushTimerRef.current = null;
      if (!overlayReadyRef.current) return;
      const users = useAppStore.getState().usersById;
      const pres = useAppStore.getState().presenceByUserId;
      const mapped = voiceParticipants.slice(0, 12).map((p) => {
        const u = users[p.identity];
        const name = u?.displayName || p.name || 'Member';
        const watcherNames: string[] = [];
        if (p.isScreenSharing) {
          if (spotlightIdentity === p.identity && authUserId) {
            watcherNames.push(users[authUserId]?.displayName || 'You');
          }
          for (const [uid, entry] of Object.entries(pres)) {
            if (uid !== authUserId && entry?.watchingStreamOf === p.identity) {
              watcherNames.push(users[uid]?.displayName || 'Member');
            }
          }
        }
        return {
          id: p.identity,
          name,
          initials: u?.initials || name.slice(0, 2).toUpperCase(),
          avatarUrl: u?.avatarUrl ?? null,
          avatarColor: u?.avatarColor ?? '#4F7DF3',
          speaking: Boolean(p.isSpeaking),
          muted: Boolean(p.isMuted),
          deafened: Boolean(pres[p.identity]?.deafened),
          streaming: Boolean(p.isScreenSharing),
          watching: Boolean(
            (p.identity === authUserId && spotlightIdentity) ||
            pres[p.identity]?.watchingStreamOf,
          ),
          watchersCount: watcherNames.length,
          watcherNames: watcherNames.slice(0, 3),
        };
      });
      const payload = {
        channelName: activeCall.channelName,
        opacity: overlayOpacityPref,
        participants: mapped,
      };
      const serialized = JSON.stringify(payload);
      if (serialized === lastOverlayPayloadRef.current) return;
      lastOverlayPayloadRef.current = serialized;
      void pushOverlayState(payload);
    }, 250);
    return () => {
      if (overlayPushTimerRef.current !== null) {
        window.clearTimeout(overlayPushTimerRef.current);
        overlayPushTimerRef.current = null;
      }
    };
  }, [shouldShowOverlay, activeCall, overlayOpacityPref, voiceParticipants, spotlightIdentity, authUserId]);

  // Deterministic Esc stack & global desktop shortcuts (Bangla IME-safe)
  // Apply native WebView2 UI zoom (default 100% crisp full-window fit) + Ctrl+Zoom shortcuts
  useEffect(() => {
    applyUiZoom(loadUiZoom(), false);
    const onZoomEvent = (ev: Event) => {
      const val = (ev as CustomEvent<number>).detail;
      if (typeof val === 'number') applyUiZoom(val);
    };
    const onWatchStreamChange = (ev: Event) => {
      const raw = (ev as CustomEvent<unknown>).detail;
      const target = typeof raw === 'string' && raw.length > 0 ? raw : null;
      useAppStore.getState().setWatchingStreamOf(target);
    };
    let wheelRafId: number | null = null;
    let pendingWheelZoom: number | null = null;
    const onCtrlWheelZoom = (ev: WheelEvent) => {
      if (!(ev.ctrlKey || ev.metaKey)) return;
      if ((ev.target as HTMLElement | null)?.closest('[role="dialog"] img')) return;
      ev.preventDefault();
      const delta = ev.deltaY < 0 ? 0.05 : -0.05;
      pendingWheelZoom = Math.min(MAX_UI_ZOOM, Math.max(MIN_UI_ZOOM, (pendingWheelZoom ?? loadUiZoom()) + delta));
      if (wheelRafId === null) {
        wheelRafId = window.requestAnimationFrame(() => {
          wheelRafId = null;
          if (pendingWheelZoom !== null) {
            applyUiZoom(pendingWheelZoom);
            pendingWheelZoom = null;
          }
        });
      }
    };
    window.addEventListener('lc:ui-zoom', onZoomEvent);
    window.addEventListener('lc:watching-stream-change', onWatchStreamChange);
    window.addEventListener('wheel', onCtrlWheelZoom, { passive: false });
    return () => {
      window.removeEventListener('lc:ui-zoom', onZoomEvent);
      window.removeEventListener('lc:watching-stream-change', onWatchStreamChange);
      window.removeEventListener('wheel', onCtrlWheelZoom);
      if (wheelRafId !== null) window.cancelAnimationFrame(wheelRafId);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === 'F11') {
        e.preventDefault();
        void winToggleFullscreen();
        return;
      }

      if (mod && !e.altKey && !e.shiftKey && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        const next = applyUiZoom(loadUiZoom() + 0.05);
        useAppStore.getState().addToast(`UI Zoom: ${Math.round(next * 100)}%`);
        return;
      } else if (mod && !e.altKey && !e.shiftKey && e.key === '-') {
        e.preventDefault();
        const next = applyUiZoom(loadUiZoom() - 0.05);
        useAppStore.getState().addToast(`UI Zoom: ${Math.round(next * 100)}%`);
        return;
      } else if (mod && !e.altKey && !e.shiftKey && e.key === '0') {
        e.preventDefault();
        const next = applyUiZoom(DEFAULT_UI_ZOOM);
        useAppStore.getState().addToast(`UI Zoom reset: ${Math.round(next * 100)}%`);
        return;
      } else if (mod && e.shiftKey && !e.altKey && key === 's') {
        const st = useAppStore.getState();
        if (st.authUserId && st.activeCall) {
          e.preventDefault();
          st.toggleScreenShare();
          st.addToast(st.activeCall.screenSharing ? 'Screen share stopped' : 'Opening screen share picker…');
          return;
        }
      }

      if (mod && !e.shiftKey && !e.altKey && key === 'k') {
        e.preventDefault();
        const st = useAppStore.getState();
        if (st.authUserId) st.setQuickSearchOpen(!st.quickSearchOpen);
      } else if (mod && !e.shiftKey && !e.altKey && key === 'i') {
        if (e.defaultPrevented) return;
        const st = useAppStore.getState();
        if (!st.authUserId) return;
        e.preventDefault();
        const inboxBtn = document.querySelector<HTMLButtonElement>('header button[aria-label^="Inbox"]');
        if (inboxBtn) {
          inboxBtn.click();
        } else {
          st.toggleDrawer('notes');
        }
      } else if (mod && !e.shiftKey && !e.altKey && e.key === '/') {
        e.preventDefault();
        const st = useAppStore.getState();
        if (st.authUserId) setShortcutsOpen((open) => !open);
      } else if (mod && e.shiftKey && !e.altKey && (key === 'm' || key === 'd')) {
        e.preventDefault();
        const st = useAppStore.getState();
        if (!st.authUserId) return;
        if (key === 'm') st.toggleMute();
        else st.toggleDeafen();
      } else if (e.altKey && !mod && !e.shiftKey && e.key === 'ArrowLeft') {
        const st = useAppStore.getState();
        if (!st.authUserId) return;
        e.preventDefault();
        st.navBack();
      } else if (e.altKey && !mod && !e.shiftKey && e.key === 'ArrowRight') {
        const st = useAppStore.getState();
        if (!st.authUserId) return;
        e.preventDefault();
        st.navForward();
      } else if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const st = useAppStore.getState();
        if (!st.authUserId || st.viewMode !== 'servers' || !st.activeServerId) return;
        const srv = st.servers.find((s) => s.id === st.activeServerId);
        const ordered = getOrderedServerChannels(st.channels, srv);
        if (ordered.length === 0) return;
        e.preventDefault();
        const idx = ordered.findIndex((c) => c.id === st.activeChannelId);
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx = idx === -1 ? (delta > 0 ? 0 : ordered.length - 1) : (idx + delta + ordered.length) % ordered.length;
        st.selectChannel(ordered[nextIdx].id);
      } else if (e.shiftKey && e.key === 'Escape') {
        e.preventDefault();
        const st = useAppStore.getState();
        if (st.authUserId) st.markAllRead();
      } else if (e.key === 'Escape' && !e.shiftKey) {
        if (e.defaultPrevented || hasOpenRadixOverlay()) return;
        const st = useAppStore.getState();
        const activeCh = st.channels.find((c) => c.id === st.activeChannelId);
        const isVoiceCh = st.viewMode === 'servers' && (activeCh?.kind === 'voice' || activeCh?.kind === 'stage');
        const isShowingFriends = st.viewMode === 'dms' && st.activeDmId === null && !st.activeVoiceViewChannelId;
        const isShowingDiscover = st.viewMode === 'discover' && !st.activeVoiceViewChannelId;
        const isShowingVoice = Boolean(st.activeVoiceViewChannelId || isVoiceCh);
        const isShowingNoServer = st.viewMode === 'servers' && st.servers.length === 0 && !st.activeVoiceViewChannelId;
        const isShowingWelcome =
          st.viewMode === 'servers' &&
          Boolean(st.activeServerId) &&
          welcomeGateServerId === st.activeServerId &&
          !isShowingVoice;
        const drawerVisible =
          st.drawerOpen && !isShowingFriends && !isShowingDiscover && !isShowingVoice && !isShowingNoServer && !isShowingWelcome;

        if (st.profilePopoverUserId) {
          e.preventDefault();
          st.setProfilePopoverUserId(null);
        } else if (shortcutsOpen) {
          e.preventDefault();
          setShortcutsOpen(false);
        } else if (st.authModalOpen) {
          e.preventDefault();
          st.setAuthModalOpen(false);
        } else if (st.soundboardOpen) {
          e.preventDefault();
          st.setSoundboardOpen(false);
        } else if (st.xpLeaderboardOpen) {
          e.preventDefault();
          st.setXpLeaderboardOpen(false);
        } else if (st.createServerModalOpen) {
          e.preventDefault();
          st.setCreateServerModalOpen(false);
        } else if (st.serverAdminOpen) {
          e.preventDefault();
          st.setServerAdminOpen(false);
        } else if (st.groupDmModalOpen) {
          e.preventDefault();
          st.setGroupDmModalOpen(false);
        } else if (st.groupDmSettingsOpen) {
          e.preventDefault();
          st.setGroupDmSettingsOpen(false);
        } else if (st.eventsModalOpen) {
          e.preventDefault();
          st.setEventsModalOpen(false);
        } else if (st.onboardingOpen) {
          e.preventDefault();
          st.setOnboardingOpen(false);
        } else if (st.lightboxAttachment) {
          e.preventDefault();
          st.setLightboxAttachment(null);
        } else if (st.activeThreadMessage) {
          e.preventDefault();
          st.setActiveThreadMessage(null);
        } else if (drawerVisible) {
          e.preventDefault();
          st.toggleDrawer();
        } else if (st.replyTarget) {
          e.preventDefault();
          st.setReplyTarget(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsOpen, welcomeGateServerId]);

  // Master UI-unlock guard: guarantees Radix UI can NEVER leave `pointer-events: none`,
  // `data-scroll-locked`, `aria-hidden`, or `inert` stuck on <body>/#root after ANY transition.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    let rafId: number | null = null;
    const hasVisibleOpenOverlay = () => {
      const nodes = document.querySelectorAll(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]',
      );
      for (const node of nodes) {
        const el = node as HTMLElement;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        const cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
        return true;
      }
      return false;
    };
    const ensureClickableBody = () => {
      const root = document.getElementById('root');
      const bodyLocked =
        document.body.style.pointerEvents === 'none' ||
        document.body.hasAttribute('data-scroll-locked') ||
        Boolean(root && (root.getAttribute('aria-hidden') === 'true' || root.hasAttribute('inert')));
      if (!bodyLocked) return;
      if (hasVisibleOpenOverlay()) return;
      document.body.style.pointerEvents = '';
      document.body.removeAttribute('data-scroll-locked');
      if (root) {
        if (root.getAttribute('aria-hidden') === 'true') root.removeAttribute('aria-hidden');
        if (root.hasAttribute('inert')) root.removeAttribute('inert');
      }
    };
    const scheduleCheck = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        ensureClickableBody();
      });
    };
    const mo = new MutationObserver(scheduleCheck);
    mo.observe(document.body, {
      attributes: true,
      attributeFilter: ['style', 'data-scroll-locked'],
      childList: true,
    });
    const watchdog = window.setInterval(ensureClickableBody, 2000);
    window.addEventListener('pointerdown', ensureClickableBody, true);
    window.addEventListener('blur', ensureClickableBody);
    document.addEventListener('visibilitychange', ensureClickableBody);
    return () => {
      mo.disconnect();
      window.clearInterval(watchdog);
      window.removeEventListener('pointerdown', ensureClickableBody, true);
      window.removeEventListener('blur', ensureClickableBody);
      document.removeEventListener('visibilitychange', ensureClickableBody);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Global mouse side-button navigation (Back = button 3, Forward = button 4) everywhere in the app
  useEffect(() => {
    let lastSideNavAt = 0;
    const handleSideNav = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();
      e.stopPropagation();
      const now = Date.now();
      if (now - lastSideNavAt < 120) return;
      const st = useAppStore.getState();
      if (!st.authUserId) return;
      lastSideNavAt = now;
      if (e.button === 3) st.navBack();
      else st.navForward();
    };
    window.addEventListener('mouseup', handleSideNav, true);
    window.addEventListener('auxclick', handleSideNav, true);
    return () => {
      window.removeEventListener('mouseup', handleSideNav, true);
      window.removeEventListener('auxclick', handleSideNav, true);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const cleanups: (() => void)[] = [];
    void Promise.all([
      onTrayTogglePotato(() => useAppStore.getState().togglePotatoMode()),
      onHotkeyToggleMute(() => useAppStore.getState().toggleMute()),
      onHotkeyToggleDeafen(() => useAppStore.getState().toggleDeafen()),
      onPttState((pressed) => useAppStore.getState().setPttActive(pressed)),
      onSleepState((sleeping) => useAppStore.getState().setSleeping(sleeping)),
    ])
      .then((list) => {
        if (cancelled) {
          for (const u of list) u?.();
          return;
        }
        for (const u of list) if (u) cleanups.push(u);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      cleanups.forEach((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (!hasServerConfig) {
      useAppStore.getState().setPingSample(0, 0, 0);
      return;
    }
    const host = getSupabaseHost();
    if (!host) {
      useAppStore.getState().setPingSample(0, 0, 0);
      return;
    }
    let pingInFlight = false;
    const probe = async () => {
      if (pingInFlight) return;
      const st = useAppStore.getState();
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        st.setPingSample(0, 0, 0);
        return;
      }
      if (document.hidden || st.sleeping) return;
      pingInFlight = true;
      try {
        const ms = await probePingMs(host, 443);
        if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
          st.setPingSample(Math.round(ms), Math.max(1, Math.round(ms * 0.08)), 0);
        } else {
          st.setPingSample(0, 0, 0);
        }
      } catch {
        st.setPingSample(0, 0, 0);
      } finally {
        pingInFlight = false;
      }
    };
    const onOffline = () => useAppStore.getState().setPingSample(0, 0, 0);
    const onOnline = () => void probe();
    void probe();
    const timer = window.setInterval(() => void probe(), potatoMode ? 15000 : 8000);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [hasServerConfig, potatoMode]);

  useEffect(() => {
    let telInFlight = false;
    const sample = async () => {
      if (telInFlight) return;
      const st = useAppStore.getState();
      if (document.hidden || st.sleeping) return;
      telInFlight = true;
      try {
        const t = await getProcessTelemetry();
        if (t) st.setHudTelemetry(t.ram_private_mb, t.cpu_pct);
      } finally {
        telInFlight = false;
      }
    };
    void sample();
    const timer = window.setInterval(() => void sample(), potatoMode ? 10000 : 4000);
    return () => window.clearInterval(timer);
  }, [potatoMode]);

  const handleOpenForumPost = useCallback(
    async (starterMessageId: string) => {
      const st = useAppStore.getState();
      const cached = (st.messagesByChannel[activeChannelId] ?? []).find((m) => m.id === starterMessageId);
      if (cached) {
        st.setActiveThreadMessage(cached);
        return;
      }
      const sb = getSupabase();
      if (!sb || !isUuid(starterMessageId)) return;
      const { data } = await sb
        .from('messages')
        .select('id,channel_id,author_id,content,is_pinned,edited_at,created_at')
        .eq('id', starterMessageId)
        .maybeSingle();
      if (!data) return;
      const d = new Date(data.created_at as string);
      const hh = d.getHours();
      const mm = String(d.getMinutes()).padStart(2, '0');
      const msg: ChatMessage = {
        id: data.id as string,
        channelId: data.channel_id as string,
        authorId: data.author_id as string,
        content: (data.content as string) || '',
        timestamp: d.getTime(),
        timeLabel: `${hh % 12 || 12}:${mm} ${hh >= 12 ? 'PM' : 'AM'}`,
        dateLabel: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
        isPinned: Boolean(data.is_pinned),
        isEdited: Boolean(data.edited_at),
      };
      useAppStore.getState().setActiveThreadMessage(msg);
    },
    [activeChannelId],
  );

  // Startup SplashScreen while hydrating server config + Supabase session
  if (!configReady || (hasServerConfig && !offlineStandalone && (!authReady || authError))) {
    return (
      <>
        <WindowControls />
        <SplashScreen
          status="Starting LiteCord…"
          error={authError}
          onRetry={retryAuthBoot}
        />
      </>
    );
  }

  // Standalone Offline / Local LAN Mode (no server or internet required)
  if (!hasServerConfig && offlineStandalone) {
    return (
      <LazyMotion features={domAnimation}>
        <WindowControls />
        <OfflineModePill />
        <UiZoomHud />
        <OfflineModalsHost />
        <OfflineWorkspace onOpenSetup={() => setOfflineStandalone(false)} />
      </LazyMotion>
    );
  }

  // First-Run BYOB "Connect Your Own Server" Wizard (public builds ship with ZERO baked backend creds!)
  if (!hasServerConfig) {
    return (
      <LazyMotion features={domAnimation}>
        <WindowControls />
        <UiZoomHud />
        <OfflineModalsHost />
        <ServerSetupWizard
          onConnected={() => {
            setOfflineStandalone(false);
            setHasServerConfig(true);
            retryAuthBoot();
          }}
          onEnterOffline={() => setOfflineStandalone(true)}
        />
      </LazyMotion>
    );
  }

  // Real 2FA (aal2) TOTP enforcement before entering the app!
  if (mfaChallenge) {
    return (
      <LazyMotion features={domAnimation}>
        <WindowControls />
        <MfaChallengeScreen
          factorId={mfaChallenge.factorId}
          friendlyName={mfaChallenge.friendlyName}
          onVerified={() => {
            const uid = mfaChallenge.userId;
            setMfaChallenge(null);
            void useAppStore.getState().syncAuthSession(uid);
          }}
          onSignedOut={() => {
            setMfaChallenge(null);
            void useAppStore.getState().syncAuthSession(null);
          }}
        />
      </LazyMotion>
    );
  }

  // Non-destructive Switch Server overlay (preserves active config, session & caches until connecting to a new server!)
  if (switchServerOpen) {
    const currentServerCfg = getEffectiveServerConfig();
    return (
      <LazyMotion features={domAnimation}>
        <WindowControls />
        <UiZoomHud />
        <OfflineModalsHost />
        <ServerSetupWizard
          returnToServerName={currentServerCfg?.name ?? 'Current Server'}
          onCancelSwitch={() => setSwitchServerOpen(false)}
          onConnected={() => {
            setSwitchServerOpen(false);
            setOfflineStandalone(false);
            setHasServerConfig(true);
            retryAuthBoot();
          }}
          onEnterOffline={() => {
            setSwitchServerOpen(false);
            setOfflineStandalone(true);
          }}
        />
      </LazyMotion>
    );
  }

  // Non-destructive Switch Account overlay (keeps current session alive until new sign-in succeeds!)
  if (switchAccountOpen && authUserId) {
    const curProf = useAppStore.getState().remoteProfile;
    const curUser = useAppStore.getState().usersById[authUserId];
    return (
      <LazyMotion features={domAnimation}>
        <WindowControls />
        <OfflineModePill />
        <UiZoomHud />
        <OfflineModalsHost />
        <AuthGate
          initialEmail={switchAccountEmail}
          returnToAccount={{
            displayName: curProf?.display_name || curUser?.displayName || 'Current Account',
            username: curProf?.username || curUser?.username || undefined,
          }}
          onCancelSwitch={() => setSwitchAccountOpen(false)}
          onOpenServerSetup={() => {
            setSwitchAccountOpen(false);
            setSwitchServerOpen(true);
          }}
          onAuthSuccess={() => {
            setSwitchAccountOpen(false);
            retryAuthBoot();
          }}
        />
      </LazyMotion>
    );
  }

  // Real Auth Gate: zero fake logged-in workspace!
  if (!authUserId) {
    return (
      <LazyMotion features={domAnimation}>
        <WindowControls />
        <OfflineModePill />
        <UiZoomHud />
        <OfflineModalsHost />
        <AuthGate
          notice={authNotice}
          onOpenServerSetup={() => setSwitchServerOpen(true)}
        />
      </LazyMotion>
    );
  }

  const showingFriends = viewMode === 'dms' && activeDmId === null && !activeVoiceViewChannelId;
  const showingDiscover = viewMode === 'discover' && !activeVoiceViewChannelId;
  const showingNoServerEmpty = viewMode === 'servers' && servers.length === 0 && !activeVoiceViewChannelId;
  const incomingDm = incomingCall ? (dms.find((d) => d.id === incomingCall.channelId) ?? null) : null;
  const isActiveVoiceOrStage =
    viewMode === 'servers' && (activeChannel?.kind === 'voice' || activeChannel?.kind === 'stage');
  const isActiveForum = viewMode === 'servers' && activeChannel?.kind === 'forum';
  const effectiveVoiceStageChannelId =
    activeVoiceViewChannelId || (isActiveVoiceOrStage ? activeChannelId : null);
  const effectiveVoiceStageChannelName =
    channels.find((c) => c.id === effectiveVoiceStageChannelId)?.name ||
    activeCall?.channelName ||
    'Voice Channel';
  const showingVoiceStage = Boolean(effectiveVoiceStageChannelId);
  const showingWelcomeGate =
    viewMode === 'servers' &&
    Boolean(activeServerId) &&
    welcomeGateServerId === activeServerId &&
    !showingVoiceStage;
  const currentMessageChannel = viewMode === 'dms' ? (activeDmId ?? '') : activeChannelId;

  return (
    <LazyMotion features={domAnimation}>
      <LcTooltipProvider>
        <div
          className="fixed inset-0 pt-[28px] flex h-full w-full overflow-hidden"
          style={{ backgroundColor: 'var(--surface-0)', color: 'var(--text-primary)' }}
        >
          <Dock
            onOpenCreateServer={() => useAppStore.getState().setCreateServerModalOpen(true)}
            onOpenDiscover={() => useAppStore.getState().setViewMode('discover')}
          />
          {!showingDiscover && <Sidebar />}

          <div
            className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden pb-14 md:pb-0"
            style={{ backgroundColor: 'var(--surface-2)' }}
          >
            <Topbar />
            <OfflineBanner
              visible={!isOnline}
              retrying={retryingNetwork}
              onRetry={() => {
                setRetryingNetwork(true);
                const onlineNow = typeof navigator === 'undefined' ? true : navigator.onLine;
                setIsOnline(onlineNow);
                void useAppStore
                  .getState()
                  .refreshWorkspace()
                  .finally(() => setRetryingNetwork(false));
              }}
            />

            <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
              {showingVoiceStage && effectiveVoiceStageChannelId ? (
                <ViewErrorBoundary name="Voice Stage" onReset={() => useAppStore.getState().setActiveVoiceViewChannelId(null)}>
                  <VoiceStage
                    channelId={effectiveVoiceStageChannelId}
                    channelName={effectiveVoiceStageChannelName}
                  />
                </ViewErrorBoundary>
              ) : showingDiscover ? (
                <ViewErrorBoundary name="Discover Servers">
                  <DiscoverPage />
                </ViewErrorBoundary>
              ) : studioOpen ? (
                <ViewErrorBoundary name="Style Studio" onReset={() => useCosmeticsStore.getState().setStudioOpen(false)}>
                  <StyleStudio />
                </ViewErrorBoundary>
              ) : showingFriends ? (
                <ViewErrorBoundary name="Friends">
                  <FriendsHub />
                </ViewErrorBoundary>
              ) : showingNoServerEmpty ? (
                <main className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-4">
                  <h2 className="text-[20px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    No servers yet
                  </h2>
                  <p className="text-[13.5px] max-w-sm" style={{ color: 'var(--text-secondary)' }}>
                    Create your own free server or join a friend&apos;s server using an invite code.
                  </p>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => useAppStore.getState().setCreateServerModalOpen(true)}
                      className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                    >
                      Create or Join Server
                    </button>
                  </div>
                </main>
              ) : showingWelcomeGate && activeServer ? (
                <main className="flex-1 overflow-y-auto lc-scroll p-6 flex items-start justify-center">
                  <div className="w-full max-w-2xl">
                    <Suspense fallback={null}>
                      <ServerWelcomeCard
                        serverId={activeServer.id}
                        serverName={activeServer.name}
                        onDismiss={() => {
                          setWelcomeDismissed((prev) => ({ ...prev, [activeServer.id]: true }));
                          setWelcomeGateServerId(null);
                        }}
                      />
                    </Suspense>
                  </div>
                </main>
              ) : activeChannel?.kind === 'wiki' ? (
                <Suspense fallback={null}>
                  <WikiChannelView
                    serverId={activeChannel.serverId}
                    channelId={activeChannel.id}
                    channelName={activeChannel.name}
                  />
                </Suspense>
              ) : isActiveForum && activeChannel ? (
                <Suspense fallback={null}>
                  <ForumView
                    channelId={activeChannel.id}
                    serverId={activeChannel.serverId}
                    channelName={activeChannel.name}
                    canModerate={canManageActiveServer}
                    onOpenPost={(msgId) => void handleOpenForumPost(msgId)}
                  />
                </Suspense>
              ) : currentMessageChannel ? (
                <ViewErrorBoundary name="Chat">
                  <MessagePane channelId={currentMessageChannel} />
                </ViewErrorBoundary>
              ) : (
                <main className="flex-1 flex items-center justify-center text-[13.5px]" style={{ color: 'var(--text-muted)' }}>
                  Select a channel to start chatting.
                </main>
              )}

              {activeThreadMessage && !showingFriends && !showingDiscover && !showingVoiceStage ? (
                <Suspense fallback={null}>
                  <ThreadDrawer
                    threadId={`th-${activeThreadMessage.id}`}
                    title={activeThreadMessage.content.slice(0, 48) || 'Thread'}
                    parentMessage={activeThreadMessage}
                    onClose={() => useAppStore.getState().setActiveThreadMessage(null)}
                    onJumpToParent={(id) => useAppStore.getState().setJumpMessageId(id)}
                    onAuthorClick={(uid) => useAppStore.getState().setProfilePopoverUserId(uid)}
                  />
                </Suspense>
              ) : (
                drawerOpen && !studioOpen && !showingFriends && !showingDiscover && !showingVoiceStage && !showingNoServerEmpty && !showingWelcomeGate && (
                  <ViewErrorBoundary name="Side Drawer">
                    <RightDrawer />
                  </ViewErrorBoundary>
                )
              )}
            </div>
          </div>

          <MobileBottomBar />

          <ProfilePopover />

          {!updDismissed && updState !== 'idle' && updState !== 'checking' && updState !== 'up-to-date' && (
            <UpdateBanner
              state={updState}
              update={updInfo}
              progress={updProgress}
              message={updMessage}
              onDownloadAndRestart={async () => {
                setUpdState('downloading');
                const nextState = await downloadAndInstallUpdate((p) => setUpdProgress(p));
                setUpdState(nextState);
                if (nextState === 'ready') setUpdMessage('Update installed — restart LiteCord to finish.');
                else if (nextState === 'error') setUpdMessage('Download failed. You can retry anytime.');
              }}
              onRestartNow={() => void restartAppToUpdate()}
              onDismiss={() => {
                if (updState === 'available' && updInfo?.version) {
                  try {
                    window.localStorage.setItem('lc.skippedUpdateVersion', updInfo.version);
                  } catch {}
                }
                setUpdDismissed(true);
              }}
            />
          )}

          {toasts.length > 0 && (
            <div className="fixed bottom-16 md:bottom-4 right-4 z-[60] flex flex-col gap-2 pointer-events-none" aria-live="polite">
              {toasts.map((t) => (
                <div
                  key={t.id}
                  className="lc-toast-in px-3.5 py-2 rounded-[8px] text-[12.5px] font-medium"
                  style={{
                    backgroundColor: 'var(--surface-3)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                    boxShadow: 'var(--shadow-popover)',
                  }}
                >
                  {t.text}
                </div>
              ))}
            </div>
          )}

          {/* Instant zero-Suspense core overlays: NEVER blank out due to lazy chunk stalls! */}
          {activeCall && callPopoutOpen && (
            <CallPopout
              onPopIn={() => useAppStore.getState().setCallPopoutOpen(false)}
              onDisconnect={() => {
                useAppStore.getState().setCallPopoutOpen(false);
                useAppStore.getState().leaveCall();
              }}
            />
          )}
          {quickSearchOpen && <QuickSearchModal />}
          {settingsOpen && (
            <ViewErrorBoundary name="User Settings" onReset={() => useAppStore.getState().closeSettings()}>
              <SettingsModal />
            </ViewErrorBoundary>
          )}
          {soundboardOpen && <SoundboardDrawer onClose={() => useAppStore.getState().setSoundboardOpen(false)} />}
          {serverAdminOpen && (
            <ViewErrorBoundary name="Server Settings" onReset={() => useAppStore.getState().setServerAdminOpen(false)}>
              <ServerAdminModal onClose={() => useAppStore.getState().setServerAdminOpen(false)} />
            </ViewErrorBoundary>
          )}
          {groupDmSettingsOpen && activeDm?.isGroup && (
            <GroupDmSettingsModal
              open
              dm={activeDm}
              onClose={() => useAppStore.getState().setGroupDmSettingsOpen(false)}
            />
          )}
          {createServerModalOpen && (
            <CreateJoinServerModal
              open={createServerModalOpen}
              onClose={() => useAppStore.getState().setCreateServerModalOpen(false)}
            />
          )}
          {groupDmModalOpen && <GroupDmModal onClose={() => useAppStore.getState().setGroupDmModalOpen(false)} />}
          {shortcutsOpen && (
            <KeyboardShortcutsModal open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
          )}
          {incomingCall && (
            <IncomingCallModal
              open
              callerName={incomingCall.callerName}
              callerInitials={incomingCall.callerInitials}
              callerColor={incomingCall.callerColor}
              isGroup={incomingDm?.isGroup}
              memberCount={incomingDm?.memberCount}
              onAccept={() => {
                const c = incomingCall;
                const targetDm = useAppStore.getState().dms.find((d) => d.id === c.channelId);
                clearCallRingTimer();
                stopRingtone();
                clearTaskbarAttention();
                useAppStore.getState().setIncomingCall(null);
                useAppStore
                  .getState()
                  .joinVoiceChannel(c.channelId, targetDm?.name || `${c.callerName} (Call)`);
              }}
              onDecline={() => {
                const c = incomingCall;
                const st = useAppStore.getState();
                const selfId = st.authUserId;
                const selfProf = selfId ? st.usersById[selfId] : undefined;
                const targetDm = st.dms.find((d) => d.id === c.channelId);
                if (selfId) {
                  const selfName =
                    selfProf?.displayName ||
                    st.remoteProfile?.display_name ||
                    st.remoteProfile?.username ||
                    'Someone';
                  broadcastCallInvite({
                    type: 'decline',
                    channelId: c.channelId,
                    callerId: selfId,
                    callerName: selfName,
                    callerInitials: selfProf?.initials || selfName.slice(0, 2).toUpperCase(),
                    callerColor: selfProf?.avatarColor || '#4F7DF3',
                    isGroup: targetDm?.isGroup,
                    memberIds: targetDm?.memberIds,
                  });
                }
                clearCallRingTimer();
                stopRingtone();
                clearTaskbarAttention();
                st.setIncomingCall(null);
              }}
            />
          )}
          {lightboxAttachment && (
            <LightboxModal
              open
              attachment={lightboxAttachment}
              onClose={() => {
                if (lightboxAttachment.url.startsWith('blob:')) URL.revokeObjectURL(lightboxAttachment.url);
                useAppStore.getState().setLightboxAttachment(null);
              }}
            />
          )}

          {/* Isolated Suspense boundary for LiveKit voice engine */}
          <Suspense fallback={null}>
            {activeCall && <LiveKitEngine />}
          </Suspense>

          <Suspense fallback={null}>
            {eventsModalOpen && activeServerId && isUuid(activeServerId) && (
              <EventsModal
                open
                serverId={activeServerId}
                canManage={canManageActiveServer}
                onClose={() => useAppStore.getState().setEventsModalOpen(false)}
              />
            )}
            {xpLeaderboardOpen && activeServerId && isUuid(activeServerId) && (
              <Dialog.Root
                open
                onOpenChange={(o) => {
                  if (!o) useAppStore.getState().setXpLeaderboardOpen(false);
                }}
              >
                <Dialog.Portal>
                  <Dialog.Overlay
                    className="fixed inset-0 z-[80]"
                    style={{ backgroundColor: 'rgba(10, 12, 16, 0.65)' }}
                  />
                  <Dialog.Content
                    className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[81] w-[calc(100vw-32px)] max-w-[780px] max-h-[85vh] rounded-[14px] overflow-hidden flex flex-col focus:outline-none"
                    style={{
                      backgroundColor: 'var(--surface-1)',
                      border: '1px solid var(--border-default)',
                      boxShadow: 'var(--shadow-popover)',
                    }}
                  >
                    <Dialog.Title className="sr-only">Server XP Leaderboard</Dialog.Title>
                    <Dialog.Description className="sr-only">
                      View server member XP rankings and reward roles.
                    </Dialog.Description>
                    <XpLeaderboardView
                      serverId={activeServerId}
                      onClose={() => useAppStore.getState().setXpLeaderboardOpen(false)}
                    />
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
            )}
            {authModalOpen && <AuthModal onClose={() => useAppStore.getState().setAuthModalOpen(false)} />}
            {onboardingOpen && <OnboardingModal onClose={() => useAppStore.getState().setOnboardingOpen(false)} />}
          </Suspense>
          <WelcomeBackDigestCard />
          <GlobalModalsRoot />
          <OfflineModePill />
          <UiZoomHud />
          <OfflineModalsHost />
          {appLocked && <AppLockOverlay onUnlock={() => setAppLocked(false)} />}
          <WindowControls />
        </div>
      </LcTooltipProvider>
    </LazyMotion>
  );
}
