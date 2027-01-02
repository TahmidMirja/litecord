// Zero-Friction Guest Invite Link manager (public.guest_invites with strict RLS)
import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Link2, Loader2, Plus, Trash2, X } from 'lucide-react';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';

interface GuestInviteRow {
  id: string;
  code: string;
  scope: 'read_only' | 'read_voice';
  max_uses: number | null;
  uses: number;
  expires_at: string;
  revoked_at: string | null;
}

function randomGuestCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint8Array(10);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => alphabet[b % alphabet.length]).join('');
}

export default function GuestInviteModal({
  serverId,
  channelId,
  channelName,
  onClose,
}: {
  serverId: string;
  channelId: string;
  channelName: string;
  onClose: () => void;
}) {
  const authUserId = useAppStore((s) => s.authUserId);
  const addToast = useAppStore((s) => s.addToast);
  const [rows, setRows] = useState<GuestInviteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [scope, setScope] = useState<'read_only' | 'read_voice'>('read_voice');
  const [expiryHours, setExpiryHours] = useState(24);
  const [maxUses, setMaxUses] = useState(10);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(serverId)) { setLoading(false); return; }
    setLoading(true);
    try {
      const { data } = await sb
        .from('guest_invites')
        .select('id,code,scope,max_uses,uses,expires_at,revoked_at')
        .eq('server_id', serverId)
        .eq('channel_id', channelId)
        .is('revoked_at', null)
        .order('created_at', { ascending: false });
      setRows((data ?? []) as GuestInviteRow[]);
    } finally {
      setLoading(false);
    }
  }, [serverId, channelId]);

  useEffect(() => { void load(); }, [load]);

  const handleCreate = async () => {
    const sb = getSupabase();
    if (!sb || !authUserId || creating) return;
    setCreating(true);
    setError(null);
    try {
      const code = randomGuestCode();
      const expiresAt = new Date(Date.now() + expiryHours * 3600_000).toISOString();
      const { data, error: insErr } = await sb
        .from('guest_invites')
        .insert({
          code,
          server_id: serverId,
          channel_id: channelId,
          created_by: authUserId,
          scope,
          max_uses: maxUses > 0 ? maxUses : null,
          expires_at: expiresAt,
        })
        .select('id,code,scope,max_uses,uses,expires_at,revoked_at')
        .single();
      if (insErr) throw insErr;
      setRows((p) => [data as GuestInviteRow, ...p]);
      addToast('Guest invite link created!');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create guest invite.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    const sb = getSupabase();
    if (!sb) return;
    const { error: updErr } = await sb.from('guest_invites').update({ revoked_at: new Date().toISOString() }).eq('id', id);
    if (!updErr) {
      setRows((p) => p.filter((r) => r.id !== id));
      addToast('Guest link revoked.');
    }
  };

  return (
    <div className="fixed inset-0 z-[94] flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(10,12,16,0.72)' }}>
      <div
        role="dialog"
        aria-label="Guest Invite Link"
        className="lc-pop-in w-full max-w-[460px] rounded-[14px] p-5 space-y-4"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-popover)' }}
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[15.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>Guest Browser Invite</h2>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>Temporary scoped join link for #{channelName}</p>
          </div>
          <button type="button" onClick={onClose} className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"><X size={15} /></button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-[12px]">
          <select value={scope} onChange={(e) => setScope(e.target.value as 'read_only' | 'read_voice')} className="h-9 px-2 rounded-[8px]" style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>
            <option value="read_voice">Read + Voice</option>
            <option value="read_only">Read Only</option>
          </select>
          <select value={expiryHours} onChange={(e) => setExpiryHours(Number(e.target.value))} className="h-9 px-2 rounded-[8px]" style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}>
            <option value={1}>1 hour</option>
            <option value={6}>6 hours</option>
            <option value={24}>24 hours</option>
            <option value={168}>7 days</option>
          </select>
          <input type="number" min={1} max={500} value={maxUses} onChange={(e) => setMaxUses(Number(e.target.value) || 10)} className="h-9 px-2 rounded-[8px] tabular-nums" style={{ backgroundColor: 'var(--surface-0)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }} title="Max uses" />
        </div>

        {error && <div className="text-[12px] px-3 py-1.5 rounded-[7px]" style={{ backgroundColor: 'rgba(218,55,60,0.12)', color: '#F59B9B' }}>{error}</div>}

        <button
          type="button"
          disabled={creating}
          onClick={() => void handleCreate()}
          className="lc-press w-full h-9 rounded-[8px] inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold cursor-pointer disabled:opacity-60"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
          <span>Generate Guest Link</span>
        </button>

        <div className="space-y-2 max-h-[220px] overflow-y-auto lc-scroll">
          {loading ? (
            <div className="py-6 flex justify-center"><Loader2 size={16} className="animate-spin" style={{ color: 'var(--text-muted)' }} /></div>
          ) : rows.length === 0 ? (
            <p className="text-[12px] text-center py-4" style={{ color: 'var(--text-muted)' }}>No active guest links.</p>
          ) : (
            rows.map((r) => {
              const url = `litecord://guest/${r.code}`;
              return (
                <div key={r.id} className="p-2.5 rounded-[9px] flex items-center justify-between gap-2" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
                  <div className="min-w-0 flex items-center gap-2">
                    <Link2 size={13} style={{ color: 'var(--accent)' }} className="shrink-0" />
                    <div className="min-w-0">
                      <div className="mono-font text-[12px] truncate" style={{ color: 'var(--text-primary)' }}>{url}</div>
                      <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>{r.scope === 'read_voice' ? 'Read+Voice' : 'Read'} · {r.uses}/{r.max_uses ?? '∞'} uses</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(url);
                        setCopiedId(r.id);
                        addToast('Guest link copied!');
                        window.setTimeout(() => setCopiedId(null), 1500);
                      }}
                      className="w-7 h-7 rounded flex items-center justify-center hover:bg-[var(--surface-3)] cursor-pointer"
                    >
                      {copiedId === r.id ? <Check size={13} style={{ color: 'var(--status-online)' }} /> : <Copy size={13} />}
                    </button>
                    <button type="button" onClick={() => void handleRevoke(r.id)} className="w-7 h-7 rounded flex items-center justify-center hover:bg-[rgba(218,55,60,0.16)] cursor-pointer" style={{ color: 'var(--status-dnd)' }}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
