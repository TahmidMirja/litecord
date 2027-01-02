// Feature 10: Smart Notification Digest ("While You Were Away")
import { useEffect, useState } from 'react';
import { Bell, Calendar, Gamepad2, MessageSquare, Sparkles, X } from 'lucide-react';
import { formatAwayDuration, readLastActiveAt, shouldShowAwayDigest, touchLastActiveAt } from '../../lib/digest';
import { getSupabase } from '../../lib/supabase';
import { useAppStore } from '../../stores/useAppStore';

export function WelcomeBackDigestCard() {
  const authUserId = useAppStore((s) => s.authUserId);
  const dms = useAppStore((s) => s.dms);
  const channels = useAppStore((s) => s.channels);
  const selectDm = useAppStore((s) => s.selectDm);
  const [awayMs, setAwayMs] = useState<number>(0);
  const [open, setOpen] = useState(false);
  const [eventCount, setEventCount] = useState(0);
  const [lfgCount, setLfgCount] = useState(0);

  useEffect(() => {
    const prev = readLastActiveAt();
    const now = Date.now();
    if (shouldShowAwayDigest(prev, now)) {
      setAwayMs(now - prev);
      setOpen(true);
    }
    touchLastActiveAt(now);
    const onHidden = () => touchLastActiveAt(Date.now());
    document.addEventListener('visibilitychange', onHidden);
    return () => document.removeEventListener('visibilitychange', onHidden);
  }, []);

  useEffect(() => {
    if (!open || !authUserId) return;
    const sb = getSupabase();
    if (!sb) return;
    void sb.from('scheduled_events').select('id', { count: 'exact', head: true }).eq('status', 'scheduled').then(({ count }) => {
      if (typeof count === 'number') setEventCount(count);
    });
    void sb.from('lfg_lobbies').select('id', { count: 'exact', head: true }).eq('status', 'open').then(({ count }) => {
      if (typeof count === 'number') setLfgCount(count);
    });
  }, [open, authUserId]);

  if (!open) return null;

  const unreadDms = dms.filter((d) => d.unread > 0);
  const unreadMentions = channels.reduce((sum, c) => sum + (c.mentions ?? 0), 0);

  return (
    <div
      className="fixed bottom-16 right-4 z-[82] w-[320px] rounded-[12px] p-3.5 shadow-2xl space-y-2.5"
      style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles size={15} style={{ color: 'var(--accent)' }} />
          <div>
            <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>While you were away</div>
            <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Away for {formatAwayDuration(awayMs)}</div>
          </div>
        </div>
        <button type="button" onClick={() => setOpen(false)} aria-label="Dismiss digest" className="w-6 h-6 rounded flex items-center justify-center cursor-pointer" style={{ color: 'var(--text-muted)' }}>
          <X size={13} />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1.5 text-[11.5px]">
        <div className="px-2.5 py-1.5 rounded-[7px] flex items-center gap-1.5" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-secondary)' }}>
          <Bell size={12} style={{ color: 'var(--accent)' }} /> {unreadMentions} Mentions
        </div>
        <button
          type="button"
          onClick={() => { if (unreadDms[0]) selectDm(unreadDms[0].id); setOpen(false); }}
          className="px-2.5 py-1.5 rounded-[7px] flex items-center gap-1.5 cursor-pointer text-left"
          style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-secondary)' }}
        >
          <MessageSquare size={12} style={{ color: '#23A559' }} /> {unreadDms.length} Active DMs
        </button>
        <div className="px-2.5 py-1.5 rounded-[7px] flex items-center gap-1.5" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-secondary)' }}>
          <Calendar size={12} style={{ color: '#F0B232' }} /> {eventCount} Events
        </div>
        <div className="px-2.5 py-1.5 rounded-[7px] flex items-center gap-1.5" style={{ backgroundColor: 'var(--surface-1)', color: 'var(--text-secondary)' }}>
          <Gamepad2 size={12} style={{ color: '#60A5FA' }} /> {lfgCount} LFG Squads
        </div>
      </div>
    </div>
  );
}
