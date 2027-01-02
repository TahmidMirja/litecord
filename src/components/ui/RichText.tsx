// Single source of truth inline markdown + Sticker + Invite + Video Embed renderer (zero XSS, zero duplication)
import { useEffect, useState, type ReactNode } from 'react';
import { STICKER_ASSETS, useGeneratedAsset, type StickerAssetKey } from '../../config/assets';
import { tokenizeMarkdown, type MarkdownToken } from '../../lib/markdown';
import { getSupabase } from '../../lib/supabase';
import { openSafeUrl } from '../../lib/tauri';
import { useAppStore } from '../../stores/useAppStore';
import { CodeBlock } from './CodeBlock';
import { assessLinkSafety, SafeLinkDialog } from './SafeLinkDialog';

const STICKER_TOKEN_RE = /^:sticker_([a-z0-9_-]+):$/i;

function StickerDisplay({ stickerKey }: { stickerKey: StickerAssetKey }) {
  const url = useGeneratedAsset(STICKER_ASSETS[stickerKey]);
  return (
    <span
      className="block w-24 h-24 shrink-0 overflow-hidden my-1 rounded-[12px]"
      style={{ backgroundColor: url ? undefined : 'var(--surface-3)' }}
    >
      {url ? (
        <img
          src={url}
          alt={`${stickerKey} sticker`}
          title={stickerKey.toUpperCase()}
          width={96}
          height={96}
          loading="lazy"
          decoding="async"
          className="block w-24 h-24 object-contain select-none"
        />
      ) : (
        <span
          className="w-full h-full flex items-center justify-center text-[12px] uppercase tracking-wider"
          style={{ color: 'var(--text-muted)' }}
        >
          {stickerKey}
        </span>
      )}
    </span>
  );
}

function SpoilerPill({ children }: { children: ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setRevealed((r) => !r);
      }}
      title={revealed ? 'Hide spoiler' : 'Reveal spoiler'}
      className="inline px-1.5 py-0.5 rounded-[5px] text-left cursor-pointer lc-press"
      style={{
        backgroundColor: revealed ? 'var(--surface-3)' : 'var(--surface-4)',
        color: revealed ? 'var(--text-primary)' : 'transparent',
        userSelect: revealed ? 'text' : 'none',
      }}
    >
      {children}
    </button>
  );
}

function MentionPill({ label }: { label: string }) {
  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const raw = label.replace(/^@/, '').trim().toLowerCase();
    if (!raw || raw === 'everyone' || raw === 'here') return;
    const st = useAppStore.getState();
    const found = Object.values(st.usersById).find(
      (u) => u.username.toLowerCase() === raw || u.displayName.toLowerCase() === raw,
    );
    if (found) {
      st.setProfilePopoverUserId(found.id);
    } else {
      st.addToast(`User @${raw} not found in cache`);
    }
  };
  return (
    <button
      type="button"
      onClick={handleClick}
      className="inline px-1 py-0 rounded-[4px] font-medium cursor-pointer hover:brightness-110 transition-[filter] duration-100 leading-[1.3]"
      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
    >
      {label}
    </button>
  );
}

const inviteMetaCache = new Map<string, { serverId?: string; serverName?: string; iconUrl?: string | null; failed?: boolean }>();

function InviteLinkCard({ code }: { code: string }) {
  const servers = useAppStore((s) => s.servers);
  const selectServer = useAppStore((s) => s.selectServer);
  const [joining, setJoining] = useState(false);
  const [meta, setMeta] = useState<{ serverId?: string; serverName?: string; iconUrl?: string | null; failed?: boolean } | null>(
    () => inviteMetaCache.get(code.toUpperCase()) ?? null,
  );

  useEffect(() => {
    const key = code.toUpperCase();
    if (inviteMetaCache.has(key)) return;
    const sb = getSupabase();
    if (!sb) return;
    let cancelled = false;
    void sb
      .from('server_invites')
      .select('server_id, expires_at, max_uses, uses, servers(id, name, icon_url)')
      .eq('code', key)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        const srvObj = data && typeof data.servers === 'object' && !Array.isArray(data.servers)
          ? (data.servers as { id?: string; name?: string; icon_url?: string | null })
          : null;
        const entry = data
          ? {
              serverId: (srvObj?.id ?? (data.server_id as string | undefined)),
              serverName: srvObj?.name || undefined,
              iconUrl: srvObj?.icon_url ?? null,
            }
          : { failed: true };
        inviteMetaCache.set(key, entry);
        setMeta(entry);
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  const joinedServer = meta?.serverId ? servers.find((s) => s.id === meta.serverId) : undefined;
  const displayName = joinedServer?.name || meta?.serverName || `Invite: ${code}`;
  const iconUrl = joinedServer?.iconUrl ?? meta?.iconUrl ?? null;

  const handleAction = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (joinedServer) {
      selectServer(joinedServer.id);
      return;
    }
    if (joining) return;
    setJoining(true);
    try {
      const st = useAppStore.getState();
      await st.redeemLiveInvite(code);
      st.addToast('Joined server!');
    } catch (err) {
      useAppStore.getState().addToast(err instanceof Error ? err.message : 'Invalid or expired invite.');
    } finally {
      setJoining(false);
    }
  };
  return (
    <div
      className="my-1.5 flex items-center justify-between gap-3 p-3 rounded-[12px] max-w-[380px]"
      style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)' }}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className="w-11 h-11 rounded-[12px] overflow-hidden flex items-center justify-center shrink-0 text-[13px] font-bold text-white"
          style={{ backgroundColor: joinedServer?.color || 'var(--accent)' }}
        >
          {iconUrl ? (
            <img src={iconUrl} alt={displayName} className="w-full h-full object-cover" />
          ) : (
            (displayName.slice(0, 2).toUpperCase())
          )}
        </div>
        <div className="min-w-0">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--text-muted)' }}>
            {joinedServer ? 'You’re in this server' : 'You’ve been invited to join'}
          </div>
          <div className="text-[14px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
            {displayName}
          </div>
          <div className="mono-font text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
            {code}
          </div>
        </div>
      </div>
      <button
        type="button"
        disabled={joining}
        onClick={(e) => void handleAction(e)}
        className="lc-press shrink-0 h-9 px-3.5 rounded-[8px] text-[12.5px] font-semibold text-white cursor-pointer disabled:opacity-60"
        style={{ backgroundColor: joinedServer ? 'var(--accent)' : 'var(--status-online)' }}
      >
        {joinedServer ? 'Go to Server' : joining ? 'Joining…' : 'Join'}
      </button>
    </div>
  );
}

function SafeExternalLink({ href, label }: { href: string; label: string }) {
  const [warnReasons, setWarnReasons] = useState<string[] | null>(null);
  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const check = assessLinkSafety(href, label);
    if (check.suspicious) {
      setWarnReasons(check.reasons);
    } else {
      void openSafeUrl(href);
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="lc-link-anim cursor-pointer hover:opacity-90"
        style={{ color: 'var(--accent)' }}
      >
        <span>{label}</span>
        <svg
          className="lc-link-arrow"
          viewBox="0 0 10 10"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M2.5 7.5L7.5 2.5M7.5 2.5H3.5M7.5 2.5V6.5"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <SafeLinkDialog
        url={warnReasons ? href : null}
        reasons={warnReasons ?? []}
        onClose={() => setWarnReasons(null)}
      />
    </>
  );
}

function renderTokens(tokens: MarkdownToken[], prefix: string): ReactNode[] {
  return tokens.map((tok, i) => {
    const key = `${prefix}-${i}`;
    switch (tok.type) {
      case 'text': {
        const parts = tok.value.split(/(:sticker_[a-z0-9_-]+:|litecord:\/\/invite\/[a-z0-9_-]+)/gi);
        if (parts.length === 1) return <span key={key}>{tok.value}</span>;
        return (
          <span key={key}>
            {parts.map((part, pIdx) => {
              const sm = part.match(STICKER_TOKEN_RE);
              if (sm) {
                const candidate = sm[1].toLowerCase() as StickerAssetKey;
                if (candidate in STICKER_ASSETS) {
                  return <StickerDisplay key={`${key}-st-${pIdx}`} stickerKey={candidate} />;
                }
              }
              const im = part.match(/^litecord:\/\/invite\/([a-z0-9_-]+)$/i);
              if (im) {
                return <InviteLinkCard key={`${key}-inv-${pIdx}`} code={im[1]} />;
              }
              return part ? <span key={`${key}-t-${pIdx}`}>{part}</span> : null;
            })}
          </span>
        );
      }
      case 'bold':
        return <strong key={key} className="font-semibold">{renderTokens(tok.children, key)}</strong>;
      case 'italic':
        return <em key={key} className="italic">{renderTokens(tok.children, key)}</em>;
      case 'code':
        return (
          <code
            key={key}
            className="mono-font px-1.5 py-0.5 rounded-[5px] text-[0.88em]"
            style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            {tok.value}
          </code>
        );
      case 'spoiler':
        return <SpoilerPill key={key}>{renderTokens(tok.children, key)}</SpoilerPill>;
      case 'mention':
        return <MentionPill key={key} label={tok.value} />;
      case 'channel':
        return (
          <span
            key={key}
            className="px-1 rounded-[4px] font-medium"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            {tok.value}
          </span>
        );
      case 'link': {
        if (GIF_URL_RE.test(tok.href)) {
          return <InlineGif key={key} src={tok.href} />;
        }
        const inv = tok.href.match(/(?:litecord:\/\/invite\/|\/invite\/|\/i\/)([A-Za-z0-9_-]{6,16})/i);
        if (inv) {
          return <InviteLinkCard key={key} code={inv[1]} />;
        }
        const video = parseVideoEmbed(tok.href);
        if (video) {
          return <InlineVideoEmbed key={key} embed={video} />;
        }
        const social = parseSocialVideoCard(tok.href);
        if (social) {
          return <SocialVideoLinkCard key={key} info={social} />;
        }
        return <SafeExternalLink key={key} href={tok.href} label={tok.value} />;
      }
    }
  });
}

const GIF_URL_RE = /^https?:\/\/(?:[^\s]+\.(?:gif)(?:\?[^\s]*)?|media\d*\.giphy\.com\/[^\s]+|media\.tenor\.com\/[^\s]+|c\.tenor\.com\/[^\s]+)$/i;
const YOUTUBE_RE = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#][^\s]*)?$/i;
const VIMEO_RE = /^https?:\/\/(?:www\.)?vimeo\.com\/(?:video\/)?(\d+)(?:[?&#][^\s]*)?$/i;
const DAILYMOTION_RE = /^https?:\/\/(?:www\.)?(?:dailymotion\.com\/video\/|dai\.ly\/)([A-Za-z0-9]+)(?:[?&#][^\s]*)?$/i;
const STREAMABLE_RE = /^https?:\/\/(?:www\.)?streamable\.com\/([A-Za-z0-9]+)(?:[?&#][^\s]*)?$/i;
const TWITCH_CLIP_RE = /^https?:\/\/clips\.twitch\.tv\/([A-Za-z0-9_-]+)(?:[?&#][^\s]*)?$/i;
const FACEBOOK_VIDEO_RE = /^https?:\/\/(?:www\.|m\.|web\.)?(?:facebook\.com\/(?:watch|.*\/videos\/|reel\/|share\/(?:r|v)\/)|fb\.watch\/)[^\s]+$/i;
const TIKTOK_RE = /^https?:\/\/(?:www\.|vm\.|vt\.)?tiktok\.com\/[^\s]+$/i;
const INSTAGRAM_RE = /^https?:\/\/(?:www\.)?instagram\.com\/(?:reel|p|tv)\/[^\s]+$/i;

interface VideoEmbedInfo {
  provider: string;
  accent: string;
  embedUrl: string;
  originalUrl: string;
  thumbUrl?: string;
  portrait?: boolean;
}

function parseVideoEmbed(url: string): VideoEmbedInfo | null {
  const yt = url.match(YOUTUBE_RE);
  if (yt) {
    const isShort = /\/shorts\//i.test(url);
    const isLive = /\/live\//i.test(url);
    return {
      provider: isShort ? 'YouTube Shorts' : isLive ? 'YouTube Live' : 'YouTube',
      accent: '#FF0033',
      embedUrl: `https://www.youtube-nocookie.com/embed/${yt[1]}?autoplay=1&rel=0&playsinline=1&modestbranding=1`,
      originalUrl: url,
      thumbUrl: `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg`,
      portrait: isShort,
    };
  }
  const vm = url.match(VIMEO_RE);
  if (vm) {
    return {
      provider: 'Vimeo',
      accent: '#1AB7EA',
      embedUrl: `https://player.vimeo.com/video/${vm[1]}?autoplay=1`,
      originalUrl: url,
    };
  }
  const dm = url.match(DAILYMOTION_RE);
  if (dm) {
    return {
      provider: 'Dailymotion',
      accent: '#0066DC',
      embedUrl: `https://www.dailymotion.com/embed/video/${dm[1]}?autoplay=1`,
      originalUrl: url,
    };
  }
  const st = url.match(STREAMABLE_RE);
  if (st) {
    return {
      provider: 'Streamable',
      accent: '#0F90FA',
      embedUrl: `https://streamable.com/e/${st[1]}?autoplay=1`,
      originalUrl: url,
    };
  }
  const tw = url.match(TWITCH_CLIP_RE);
  if (tw) {
    return {
      provider: 'Twitch Clip',
      accent: '#9146FF',
      embedUrl: `https://clips.twitch.tv/embed?clip=${tw[1]}&parent=localhost&parent=tauri.localhost&autoplay=true`,
      originalUrl: url,
    };
  }
  return null;
}

interface SocialCardInfo {
  provider: string;
  accent: string;
  label: string;
  url: string;
  embedUrl?: string;
  portrait?: boolean;
}

function parseSocialVideoCard(url: string): SocialCardInfo | null {
  if (FACEBOOK_VIDEO_RE.test(url)) {
    const encoded = encodeURIComponent(url);
    return {
      provider: 'Facebook',
      accent: '#1877F2',
      label: 'Watch video / reel on Facebook',
      url,
      embedUrl: `https://www.facebook.com/plugins/video.php?href=${encoded}&show_text=false&autoplay=true`,
      portrait: /\/reel\//i.test(url),
    };
  }
  const tk = url.match(/tiktok\.com\/(?:@[^/]+\/video\/|v\/)(\d+)/i);
  if (TIKTOK_RE.test(url)) {
    return {
      provider: 'TikTok',
      accent: '#FE2C55',
      label: 'Watch video on TikTok',
      url,
      embedUrl: tk ? `https://www.tiktok.com/embed/v2/${tk[1]}` : undefined,
      portrait: true,
    };
  }
  const ig = url.match(/instagram\.com\/(reel|p|tv)\/([A-Za-z0-9_-]+)/i);
  if (INSTAGRAM_RE.test(url)) {
    return {
      provider: 'Instagram',
      accent: '#E1306C',
      label: 'View post / reel on Instagram',
      url,
      embedUrl: ig ? `https://www.instagram.com/${ig[1]}/${ig[2]}/embed` : undefined,
      portrait: ig?.[1] === 'reel',
    };
  }
  return null;
}

function InlineVideoEmbed({ embed }: { embed: VideoEmbedInfo }) {
  const [playing, setPlaying] = useState(!embed.thumbUrl);
  return (
    <div
      className={`mt-1.5 rounded-[12px] overflow-hidden ${embed.portrait ? 'max-w-[270px]' : 'max-w-[440px]'}`}
      style={{
        backgroundColor: 'var(--surface-1)',
        border: '1px solid var(--border-default)',
        borderLeft: `3px solid ${embed.accent}`,
      }}
    >
      <div className="px-3 pt-2 pb-1 flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        <span className="font-semibold" style={{ color: embed.accent }}>{embed.provider}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPlaying((p) => !p);
            }}
            className="font-medium hover:underline cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            {playing ? 'Close' : 'Play here'}
          </button>
          <button
            type="button"
            title="Open in external browser"
            onClick={(e) => {
              e.stopPropagation();
              void openSafeUrl(embed.originalUrl);
            }}
            className="opacity-65 hover:opacity-100 hover:underline cursor-pointer"
          >
            ↗
          </button>
        </div>
      </div>
      <div className={`relative w-full bg-black ${embed.portrait ? 'aspect-[9/16]' : 'aspect-video'}`}>
        {playing ? (
          <iframe
            src={embed.embedUrl}
            title={`${embed.provider} video player`}
            referrerPolicy="origin"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            allowFullScreen
            className="w-full h-full border-0"
          />
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setPlaying(true);
            }}
            aria-label={`Play ${embed.provider} video`}
            className="group relative w-full h-full cursor-pointer"
          >
            <img src={embed.thumbUrl} alt={`${embed.provider} thumbnail`} loading="lazy" className="w-full h-full object-cover" />
            <span className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/40 transition-colors">
              <span
                className="w-14 h-10 rounded-[12px] text-white flex items-center justify-center shadow-lg"
                style={{ backgroundColor: embed.accent }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M8 5v14l11-7z" />
                </svg>
              </span>
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

function SocialVideoLinkCard({ info }: { info: SocialCardInfo }) {
  // Facebook & Instagram frequently block WebView2 iframe embeds with login walls / ugly black error boxes.
  // Default to a crisp Rich Media Preview Card with prominent Watch in Browser + optional Try Inline button.
  const [expanded, setExpanded] = useState(false);
  const canTryInline = Boolean(info.embedUrl);
  const isBlockedProne = info.provider === 'Facebook' || info.provider === 'Instagram';

  if (expanded && info.embedUrl) {
    return (
      <div
        className={`mt-1.5 rounded-[12px] overflow-hidden ${info.portrait ? 'max-w-[320px]' : 'max-w-[440px]'}`}
        style={{
          backgroundColor: 'var(--surface-1)',
          border: '1px solid var(--border-default)',
          borderLeft: `3px solid ${info.accent}`,
        }}
      >
        <div className="px-3 pt-2 pb-1.5 flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <span className="font-semibold" style={{ color: info.accent }}>{info.provider}</span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void openSafeUrl(info.url);
              }}
              className="font-medium hover:underline cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              Open in Browser ↗
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpanded(false);
              }}
              className="hover:underline cursor-pointer"
            >
              Hide
            </button>
          </div>
        </div>
        <div className={`relative w-full bg-black ${info.portrait ? 'h-[460px]' : 'aspect-video'}`}>
          <iframe
            src={info.embedUrl}
            title={`${info.provider} video player`}
            referrerPolicy="origin"
            allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share; fullscreen"
            allowFullScreen
            className="w-full h-full border-0"
          />
        </div>
      </div>
    );
  }

  let displayHost = info.provider;
  let displayPath = info.url;
  try {
    const u = new URL(info.url);
    displayHost = u.hostname.replace(/^www\./, '');
    displayPath = u.pathname === '/' ? u.hostname : `${displayHost}${u.pathname.slice(0, 42)}${u.pathname.length > 42 ? '…' : ''}`;
  } catch {}

  return (
    <div
      className="mt-1.5 rounded-[12px] overflow-hidden max-w-[420px]"
      style={{
        backgroundColor: 'var(--surface-1)',
        border: '1px solid var(--border-default)',
        borderLeft: `3px solid ${info.accent}`,
      }}
    >
      <div
        className="px-3.5 py-3 flex items-center justify-between gap-3"
        style={{
          background: `linear-gradient(125deg, ${info.accent}1a 0%, transparent 65%)`,
        }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-10 h-10 rounded-[10px] flex items-center justify-center shrink-0 text-white shadow-sm"
            style={{ backgroundColor: info.accent }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M8 5v14l11-7z" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold" style={{ color: info.accent }}>{info.provider}</span>
              <span className="text-[10.5px] truncate" style={{ color: 'var(--text-muted)' }}>· {displayHost}</span>
            </div>
            <div className="text-[13px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
              {info.label}
            </div>
            <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
              {isBlockedProne
                ? `${displayPath} · Some reels require your browser`
                : displayPath}
            </div>
          </div>
        </div>
      </div>

      <div
        className="px-3.5 py-2 flex items-center justify-between gap-2"
        style={{ borderTop: '1px solid var(--border-subtle)', backgroundColor: 'rgba(0,0,0,0.14)' }}
      >
        {canTryInline ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(true);
            }}
            className="lc-press h-7 px-2.5 rounded-[7px] text-[11.5px] font-medium cursor-pointer hover:bg-[var(--surface-4)]"
            style={{
              backgroundColor: 'var(--surface-2)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-secondary)',
            }}
          >
            {isBlockedProne ? 'Try Inline' : 'Play'}
          </button>
        ) : (
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>External video</span>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void openSafeUrl(info.url);
          }}
          className="lc-press h-7 px-3 rounded-[7px] text-[11.5px] font-semibold text-white cursor-pointer"
          style={{ backgroundColor: info.accent }}
        >
          Watch in Browser ↗
        </button>
      </div>
    </div>
  );
}

function InlineGif({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void openSafeUrl(src);
        }}
        className="underline cursor-pointer hover:opacity-85"
        style={{ color: 'var(--accent)' }}
      >
        {src}
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void openSafeUrl(src);
      }}
      title="Open GIF"
      className="mt-1 block rounded-[10px] overflow-hidden cursor-pointer border border-[var(--border-subtle)] bg-[var(--surface-0)]"
    >
      <img
        src={src}
        alt="GIF"
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="block max-w-[min(320px,100%)] max-h-[240px] w-auto h-auto object-contain"
      />
    </button>
  );
}

export function RichText({ text }: { text: string }) {
  const trimmed = text.trim();
  const whole = trimmed.match(STICKER_TOKEN_RE);
  if (whole) {
    const candidate = whole[1].toLowerCase() as StickerAssetKey;
    if (candidate in STICKER_ASSETS) {
      return <StickerDisplay stickerKey={candidate} />;
    }
  }
  if (GIF_URL_RE.test(trimmed)) {
    return <InlineGif src={trimmed} />;
  }
  const wholeInvite = trimmed.match(/^(?:https?:\/\/[^\s]+\/(?:invite|i)\/|litecord:\/\/invite\/)([A-Za-z0-9_-]{6,16})$/i);
  if (wholeInvite) {
    return <InviteLinkCard code={wholeInvite[1]} />;
  }
  const wholeVideo = parseVideoEmbed(trimmed);
  if (wholeVideo) {
    return <InlineVideoEmbed embed={wholeVideo} />;
  }
  const wholeSocial = parseSocialVideoCard(trimmed);
  if (wholeSocial) {
    return <SocialVideoLinkCard info={wholeSocial} />;
  }
  const FENCE_RE = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  if (FENCE_RE.test(text)) {
    FENCE_RE.lastIndex = 0;
    const parts: ReactNode[] = [];
    let last = 0;
    let m: RegExpExecArray | null;
    let idx = 0;
    while ((m = FENCE_RE.exec(text)) !== null) {
      if (m.index > last) {
        const before = text.slice(last, m.index).trim();
        if (before) parts.push(<span key={`txt-${idx++}`}>{renderTokens(tokenizeMarkdown(before), `pre-${idx}`)}</span>);
      }
      parts.push(<CodeBlock key={`cb-${idx++}`} language={m[1]} code={m[2]} />);
      last = m.index + m[0].length;
    }
    if (last < text.length) {
      const after = text.slice(last).trim();
      if (after) parts.push(<span key={`txt-${idx++}`}>{renderTokens(tokenizeMarkdown(after), `post-${idx}`)}</span>);
    }
    return <>{parts}</>;
  }
  return <>{renderTokens(tokenizeMarkdown(text), 'rt')}</>;
}
