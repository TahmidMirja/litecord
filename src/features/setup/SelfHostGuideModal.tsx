// In-App Interactive 4-Tab Self-Host & Local LAN Onboarding Companion.
// Global button order: Close on LEFT · Watch 60s Setup Video & Open Full Visual Guide on RIGHT.
import { useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  HelpCircle,
  KeyRound,
  PlayCircle,
  Radio,
  Server,
  ShieldCheck,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { openSafeUrl } from '../../lib/tauri';

const FULL_GUIDE_URL = 'https://github.com/TahmidMirja/litecord/blob/main/SELF_HOST_GUIDE.md';
const SETUP_VIDEO_URL =
  'https://github.com/TahmidMirja/litecord/releases/download/v1.5.0/LiteCord-v1.4.1-Setup-Walkthrough.mp4';

type GuideTab = 'admin' | 'friend' | 'lan' | 'troubleshoot';

function ClickPath({ steps }: { steps: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1 pt-0.5">
      {steps.map((s, idx) => (
        <span key={`${s}-${idx}`} className="inline-flex items-center gap-1">
          <span
            className="px-2 py-0.5 rounded-full text-[10.5px] font-medium"
            style={{
              backgroundColor: 'rgba(79,125,243,0.14)',
              border: '1px solid rgba(79,125,243,0.28)',
              color: '#BFD2FF',
            }}
          >
            {s}
          </span>
          {idx < steps.length - 1 && (
            <span className="text-[10px]" style={{ color: '#6E7789' }}>
              →
            </span>
          )}
        </span>
      ))}
    </div>
  );
}

function CopyChip({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <div className="space-y-1">
      <div className="text-[10px] font-semibold uppercase tracking-[0.04em]" style={{ color: '#8A93A6' }}>
        {label}
      </div>
      <div
        className="flex items-center gap-2 px-2.5 py-1.5 rounded-[8px]"
        style={{ backgroundColor: 'rgba(6, 8, 12, 0.88)', border: '1px solid rgba(255,255,255,0.09)' }}
      >
        <code className="mono-font text-[11px] flex-1 min-w-0 break-all" style={{ color: '#DCE4F2' }}>
          {value}
        </code>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={`Copy ${label}`}
          className="lc-press shrink-0 inline-flex items-center gap-1 h-6 px-2 rounded-[6px] text-[10.5px] font-semibold cursor-pointer hover:bg-white/10"
          style={{
            backgroundColor: copied ? 'rgba(35,165,89,0.22)' : 'rgba(255,255,255,0.07)',
            color: copied ? '#4ADE80' : '#C8D0DF',
          }}
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
    </div>
  );
}

const TROUBLE_ITEMS: Array<{ q: string; a: string; tip?: string }> = [
  {
    q: "Friend doesn't appear in Local LAN Mode",
    a: 'Make sure both PCs are connected to the exact same Wi-Fi router or phone hotspot. On the first launch, allow Windows Defender Firewall on "Private networks". If your router isolates Wi-Fi clients (AP Isolation), click "Copy Local IP" (e.g. 192.168.1.14:47892) and paste it into Direct IP Connect.',
  },
  {
    q: '"That is a Secret / service_role key!" security error',
    a: 'LiteCord strictly blocks privileged keys inside the desktop app. Click the top "Connect" button in Supabase — OR go to Project Settings (gear) → CONFIGURATION → API Keys — and copy your Publishable key (starts with sb_publishable_...). Never copy Secret keys (sb_secret_...) or legacy service_role keys.',
  },
  {
    q: 'Voice call or 1080p60 screen share fails to connect',
    a: 'Verify that LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET are saved inside Supabase → Edge Functions → Secrets, and that livekit-token, livekit-mod, and webhook (--no-verify-jwt) are all deployed.',
    tip: 'supabase functions deploy livekit-token && supabase functions deploy livekit-mod && supabase functions deploy webhook --no-verify-jwt',
  },
  {
    q: 'How do I switch between my personal server and a friend’s server?',
    a: 'Go to Settings → My Account → Server Connection and use the Saved Servers Quick-Switch list (or click "Switch / Disconnect Server" to return to the Setup Wizard). Your local cache is cleanly wiped when switching so zero old messages mix between servers.',
  },
  {
    q: 'Connection test says "You appear to be offline" or times out (7s)',
    a: 'Double-check your internet connection, confirm your Supabase Project URL starts with https:// and matches your project dashboard, and check that your free Supabase project is not paused.',
  },
];

export function SelfHostGuideModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<GuideTab>('admin');
  const [openFaq, setOpenFaq] = useState<number>(0);

  return (
    <div
      className="fixed inset-0 z-[10000] pt-[28px] flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(6, 8, 12, 0.78)', backdropFilter: 'blur(6px)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Self-Host Setup Guide"
        data-testid="self-host-guide-modal"
        className="lc-pop-in w-full max-w-[700px] max-h-[calc(100vh-52px)] flex flex-col rounded-[16px] overflow-hidden"
        style={{
          backgroundColor: 'rgba(18, 21, 28, 0.98)',
          border: '1px solid rgba(255,255,255,0.1)',
          boxShadow: '0 24px 70px rgba(0,0,0,0.68)',
          color: 'var(--text-primary, #EEF0F4)',
        }}
      >
        {/* Header */}
        <div
          className="px-5 py-3.5 flex items-center justify-between gap-3 shrink-0"
          style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}
        >
          <div>
            <h2 className="text-[16.5px] font-semibold tracking-[-0.015em]">
              LiteCord Visual Setup Guide
            </h2>
            <p className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-secondary, #9CA3B2)' }}>
              Beginner-friendly click-by-click instructions — free Supabase + LiveKit cloud, or zero-internet Local LAN.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="w-7 h-7 rounded-[7px] flex items-center justify-center hover:bg-white/10 cursor-pointer shrink-0"
            style={{ color: 'var(--text-secondary, #9CA3B2)' }}
          >
            <X size={15} />
          </button>
        </div>

        {/* 4-Tab Bar */}
        <div
          role="tablist"
          aria-label="Setup guide sections"
          className="px-5 pt-3 pb-2 grid grid-cols-2 sm:grid-cols-4 gap-1.5 shrink-0"
          style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}
        >
          {([
            { id: 'admin', label: 'Admin Setup (5 Min)', icon: Server },
            { id: 'friend', label: 'Friend Join (30s)', icon: Users },
            { id: 'lan', label: 'Local LAN (Wi-Fi)', icon: Wifi },
            { id: 'troubleshoot', label: 'Troubleshooting', icon: HelpCircle },
          ] as const).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`guide-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className="lc-press h-8 px-2.5 rounded-[8px] inline-flex items-center justify-center gap-1.5 text-[11.5px] font-semibold cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: active ? 'rgba(79,125,243,0.2)' : 'rgba(255,255,255,0.03)',
                  border: active ? '1px solid rgba(79,125,243,0.45)' : '1px solid rgba(255,255,255,0.06)',
                  color: active ? '#EEF0F4' : '#9CA3B2',
                }}
              >
                <Icon size={13} style={{ color: active ? '#6D93F6' : '#7D8596' }} className="shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto lc-scroll px-5 py-4 space-y-3">
          {tab === 'admin' && (
            <>
              <div className="p-3.5 rounded-[12px] space-y-2" style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                  <span className="w-5 h-5 rounded-[6px] inline-flex items-center justify-center text-[11px] font-bold" style={{ backgroundColor: 'rgba(79,125,243,0.2)', color: '#6D93F6' }}>1</span>
                  <span>Create a Free Supabase Project (~60s)</span>
                </div>
                <ClickPath steps={['supabase.com', 'Start your project', 'Sign in with GitHub', 'New Project', 'Create new project']} />
                <p className="text-[11.5px] leading-relaxed" style={{ color: '#9CA3B2' }}>
                  Pick the nearest region for lowest ping and save your database password safely. Free tier gives you unlimited channels, accounts &amp; chat.
                </p>
              </div>

              <div className="p-3.5 rounded-[12px] space-y-2" style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                  <span className="w-5 h-5 rounded-[6px] inline-flex items-center justify-center text-[11px] font-bold" style={{ backgroundColor: 'rgba(79,125,243,0.2)', color: '#6D93F6' }}>2</span>
                  <span>Run the 1-Click Database Schema</span>
                </div>
                <ClickPath steps={['Left sidebar: SQL Editor', '+ New query', 'Paste schema', 'Run (Success)']} />
                <CopyChip label="Schema File Path" value="supabase/migrations/0001_litecord_full_schema.sql" />
              </div>

              <div className="p-3.5 rounded-[12px] space-y-2" style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                  <span className="w-5 h-5 rounded-[6px] inline-flex items-center justify-center text-[11px] font-bold" style={{ backgroundColor: 'rgba(79,125,243,0.2)', color: '#6D93F6' }}>3</span>
                  <span>Copy Your Project URL &amp; Publishable Key</span>
                </div>
                <div className="space-y-1">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.04em]" style={{ color: '#4ADE80' }}>Fastest Way (Gets Both in 1 Place)</div>
                  <ClickPath steps={['Top bar: Connect', 'App Frameworks (React / Vite)', 'Project URL + sb_publishable_...']} />
                </div>
                <div className="space-y-1 pt-0.5">
                  <div className="text-[10.5px] font-semibold uppercase tracking-[0.04em]" style={{ color: '#9CA3B2' }}>Manual Settings Way</div>
                  <ClickPath steps={['Settings (gear)', 'CONFIGURATION → API Keys', 'sb_publishable_...']} />
                  <ClickPath steps={['Settings (gear)', 'INTEGRATIONS → Data API', 'Project URL']} />
                </div>
                <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] text-[11px]" style={{ backgroundColor: 'rgba(218,55,60,0.12)', border: '1px solid rgba(218,55,60,0.28)', color: '#FCA5A5' }}>
                  <ShieldCheck size={13} className="shrink-0" />
                  <span><strong>NEVER copy</strong> <code>sb_secret_...</code> or legacy <code>service_role</code> keys — only use your <code>sb_publishable_...</code> key (or legacy <code>anon</code> key)!</span>
                </div>
              </div>

              <div className="p-3.5 rounded-[12px] space-y-2" style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                  <span className="w-5 h-5 rounded-[6px] inline-flex items-center justify-center text-[11px] font-bold" style={{ backgroundColor: 'rgba(35,165,89,0.2)', color: '#4ADE80' }}>4</span>
                  <Radio size={14} style={{ color: '#4ADE80' }} />
                  <span>Add Free LiveKit Voice &amp; Deploy Functions (1 Command)</span>
                </div>
                <ClickPath steps={['cloud.livekit.io', 'Create Project', 'Settings → Keys', 'Add New Key']} />
                <div className="space-y-1.5">
                  <CopyChip label="Windows (PowerShell) — 1-Command Setup" value=".\scripts\setup-backend.ps1" />
                  <CopyChip label="macOS / Linux (Bash) — 1-Command Setup" value="bash scripts/setup-backend.sh" />
                  <CopyChip
                    label="Manual Deploy (Alternative)"
                    value="supabase functions deploy livekit-token && supabase functions deploy livekit-mod && supabase functions deploy webhook --no-verify-jwt"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-[12px] space-y-1.5" style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex items-center gap-2 text-[13px] font-semibold">
                  <span className="w-5 h-5 rounded-[6px] inline-flex items-center justify-center text-[11px] font-bold" style={{ backgroundColor: 'rgba(192,132,252,0.2)', color: '#C084FC' }}>5</span>
                  <span>Connect LiteCord, Sign Up &amp; Share Your Invite Code</span>
                </div>
                <ClickPath steps={['Your Own Supabase', 'Test Connection (green ms)', 'Save & Connect', 'Sign Up']} />
                <p className="text-[11.5px] leading-relaxed" style={{ color: '#9CA3B2' }}>
                  Then open <strong>Settings → My Account → Server Connection</strong> and click <strong>Copy 1-Click Friend Invite Code</strong> (or toggle <strong>Protect with Passphrase</strong> for a personal encrypted code).
                </p>
              </div>
            </>
          )}

          {tab === 'friend' && (
            <div className="space-y-3">
              <div className="p-4 rounded-[12px] space-y-2" style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                  <KeyRound size={15} style={{ color: '#6D93F6' }} />
                  <span>Join Your Squad in 30 Seconds — Zero Coding</span>
                </div>
                <ol className="text-[12px] leading-relaxed pl-5 list-decimal space-y-2" style={{ color: '#C2C9D6' }}>
                  <li>Download &amp; install <strong>LiteCord_1.5.0_x64-setup.exe</strong> from GitHub Releases. (If Windows SmartScreen appears, click <em>More info → Run anyway</em>.)</li>
                  <li>Stay on the <strong>Friend Invite Code</strong> tab and paste your admin’s <code className="mono-font text-[11px]">litecord-cfg:...</code> code.</li>
                  <li>If the code starts with <code className="mono-font text-[11px]">litecord-locked:...</code>, an extra <strong>Passphrase</strong> box automatically appears — type the passphrase to unlock (AES-GCM-256).</li>
                  <li>Click <strong>Connect to Server</strong> → Sign Up / Log In → join your friend’s server invite code and start chatting &amp; calling!</li>
                </ol>
              </div>
              <div className="p-3 rounded-[10px] flex items-start gap-2 text-[11.5px]" style={{ backgroundColor: 'rgba(35,165,89,0.1)', border: '1px solid rgba(35,165,89,0.28)', color: '#86EFAC' }}>
                <ShieldCheck size={14} className="shrink-0 mt-0.5" />
                <span>Every connected server is automatically remembered in your <strong>Saved Servers</strong> list for 1-click switching later.</span>
              </div>
            </div>
          )}

          {tab === 'lan' && (
            <div className="space-y-3">
              <div className="p-4 rounded-[12px] space-y-2.5" style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <div className="flex items-center gap-2 text-[13.5px] font-semibold">
                  <Wifi size={15} style={{ color: '#4ADE80' }} />
                  <span>Same Wi-Fi Router / Hotspot — Zero Internet</span>
                </div>
                <ClickPath steps={['Offline / Local LAN', 'Enable LAN', 'Allow Private Firewall', '4-digit PIN → Allow']} />
                <ol className="text-[12px] leading-relaxed pl-5 list-decimal space-y-1.5" style={{ color: '#C2C9D6' }}>
                  <li>Connect both PCs to the <strong>same Wi-Fi router or phone hotspot</strong>.</li>
                  <li>Open <strong>Offline / Local LAN Mode</strong> and click <strong>Enable LAN</strong> on both PCs.</li>
                  <li>On Windows’ first-time Firewall prompt, check <strong>Private networks</strong> and click <strong>Allow access</strong>.</li>
                  <li>Wait ~2 seconds for nearby PCs to appear — <em>or</em> click <strong>Copy Local IP</strong> (e.g. <code className="mono-font text-[11px]">192.168.1.14:47892</code>) and paste it into <strong>Direct IP</strong>.</li>
                  <li>Type the other PC’s <strong>4-digit PIN</strong> and click <strong>Pair</strong> → the other person clicks <strong>Allow</strong> (RIGHT). Now enjoy 2-way encrypted LAN chat &amp; <strong>25 MB file drops</strong>!</li>
                  <li>Click <strong>Open Saved Files Folder</strong> to view received files immediately.</li>
                </ol>
              </div>
            </div>
          )}

          {tab === 'troubleshoot' && (
            <div className="space-y-2">
              {TROUBLE_ITEMS.map((item, idx) => {
                const open = openFaq === idx;
                return (
                  <div
                    key={item.q}
                    className="rounded-[10px] overflow-hidden"
                    style={{ backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaq(open ? -1 : idx)}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-[12.5px] font-semibold cursor-pointer hover:bg-white/5"
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        size={14}
                        className="shrink-0 transition-transform"
                        style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)', color: '#8A93A6' }}
                      />
                    </button>
                    {open && (
                      <div className="px-3.5 pb-3 pt-0.5 space-y-2 text-[11.5px] leading-relaxed" style={{ color: '#A9B2C3' }}>
                        <p>{item.a}</p>
                        {item.tip && <CopyChip label="Fix Command" value={item.tip} />}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer — Close LEFT · Video + GitHub Guide RIGHT */}
        <div
          className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{ borderTop: '1px solid rgba(255,255,255,0.08)', backgroundColor: 'rgba(10,12,16,0.5)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="lc-press h-9 px-4 rounded-[9px] text-[12.5px] font-medium cursor-pointer hover:bg-white/5"
            style={{ color: 'var(--text-secondary, #9CA3B2)', border: '1px solid rgba(255,255,255,0.1)' }}
          >
            Close
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void openSafeUrl(SETUP_VIDEO_URL)}
              className="lc-press inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[9px] text-[12px] font-semibold cursor-pointer hover:bg-white/10"
              style={{
                backgroundColor: 'rgba(35,165,89,0.14)',
                color: '#4ADE80',
                border: '1px solid rgba(35,165,89,0.34)',
              }}
            >
              <PlayCircle size={14} />
              <span>Watch 60s Setup Video</span>
            </button>
            <button
              type="button"
              onClick={() => void openSafeUrl(FULL_GUIDE_URL)}
              className="lc-press inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[9px] text-[12px] font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent, #4F7DF3)', color: '#FFFFFF' }}
            >
              <span>Open Full Visual Guide on GitHub</span>
              <ExternalLink size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
