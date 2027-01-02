// Calm, non-intrusive Offline Mode top status pill with quick chips to Notes, LAN & Mini-Games.
import { useEffect } from 'react';
import { Gamepad2, NotebookPen, Wifi, WifiOff } from 'lucide-react';
import { flushOfflineOutbox, listOfflineOutbox } from '../../lib/offlineOutbox';
import {
  listOfflineVoiceDrafts,
  readOfflineVoiceDraftBlob,
  removeOfflineVoiceDraft,
} from '../../lib/offlineMedia';
import { getSupabase } from '../../lib/supabase';
import { insertRemoteMessage, isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';
import { useOfflineStore } from '../../stores/useOfflineStore';

export function OfflineBanner() {
  const isOffline = useOfflineStore((s) => s.isOffline);
  const outboxCount = useOfflineStore((s) => s.outboxCount);
  const setIsOffline = useOfflineStore((s) => s.setIsOffline);
  const setOutboxCount = useOfflineStore((s) => s.setOutboxCount);
  const setScratchpadOpen = useOfflineStore((s) => s.setScratchpadOpen);
  const setLanModalOpen = useOfflineStore((s) => s.setLanModalOpen);
  const setGamesModalOpen = useOfflineStore((s) => s.setGamesModalOpen);
  const authUserId = useAppStore((s) => s.authUserId ?? '');

  useEffect(() => {
    const flushVoiceDrafts = async (uid: string) => {
      const sb = getSupabase();
      if (!sb || !isUuid(uid)) return 0;
      const drafts = listOfflineVoiceDrafts(undefined, uid);
      let uploaded = 0;
      for (const d of drafts) {
        if (!isUuid(d.channelId)) {
          await removeOfflineVoiceDraft(d.id);
          continue;
        }
        const blob = await readOfflineVoiceDraftBlob(d);
        if (!blob) {
          await removeOfflineVoiceDraft(d.id);
          continue;
        }
        const safeFile = d.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const storagePath = `${d.channelId}/${uid}/${Date.now()}_${safeFile}`;
        const { error: upErr } = await sb.storage
          .from('voice-messages')
          .upload(storagePath, blob, { contentType: d.mimeType, upsert: false });
        if (upErr) break;
        const { data: row, error: msgErr } = await sb
          .from('messages')
          .insert({
            channel_id: d.channelId,
            author_id: uid,
            content: '',
            attachments: [{
              bucket: 'voice-messages',
              kind: 'voice',
              path: storagePath,
              name: safeFile,
              mime: d.mimeType,
              durationSec: d.durationSec,
              sizeBytes: d.sizeBytes,
            }],
          })
          .select('id,channel_id,author_id,content,attachments,is_pinned,edited_at,created_at')
          .single();
        if (msgErr || !row) {
          void sb.storage.from('voice-messages').remove([storagePath]);
          break;
        }
        await removeOfflineVoiceDraft(d.id);
        const dt = new Date(row.created_at as string);
        const hh = String(dt.getHours()).padStart(2, '0');
        const mm = String(dt.getMinutes()).padStart(2, '0');
        useAppStore.getState().appendRemoteMessage({
          id: row.id as string,
          channelId: row.channel_id as string,
          authorId: row.author_id as string,
          content: '',
          timestamp: dt.getTime(),
          timeLabel: `${hh}:${mm}`,
          dateLabel: dt.toLocaleDateString(),
          isPinned: Boolean(row.is_pinned),
          isEdited: Boolean(row.edited_at),
          hasAttachment: true,
          attachmentName: safeFile,
        });
        uploaded++;
      }
      return uploaded;
    };

    const sync = () => {
      const offline = !navigator.onLine;
      setIsOffline(offline);
      const uid = authUserId;
      void listOfflineOutbox(uid).then((q) => setOutboxCount(q.length + listOfflineVoiceDrafts(undefined, uid).length));
      if (!offline && uid && isUuid(uid)) {
        void flushOfflineOutbox(async (entry) => {
          if (!isUuid(entry.channel_id)) return true;
          const saved = await insertRemoteMessage(entry.channel_id, entry.content);
          if (saved) {
            const st = useAppStore.getState();
            if (entry.idempotency_key.startsWith('m-tmp-')) {
              useAppStore.setState((prev) => ({
                messagesByChannel: {
                  ...prev.messagesByChannel,
                  [entry.channel_id]: (prev.messagesByChannel[entry.channel_id] ?? []).filter(
                    (m) => m.id !== entry.idempotency_key,
                  ),
                },
              }));
            }
            st.appendRemoteMessage(saved);
          }
          return Boolean(saved);
        }, uid).then(async ({ sent, remaining }) => {
          const voiceSent = await flushVoiceDrafts(uid);
          const voiceLeft = listOfflineVoiceDrafts(undefined, uid).length;
          setOutboxCount(remaining + voiceLeft);
          if (sent > 0 || voiceSent > 0) {
            const total = sent + voiceSent;
            useAppStore.getState().addToast(`Sent ${total} queued offline item${total === 1 ? '' : 's'}!`);
          }
        });
      }
    };
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, [authUserId, setIsOffline, setOutboxCount]);

  if (!isOffline && outboxCount === 0) return null;

  return (
    <div
      role="status"
      data-testid="offline-banner"
      className="fixed top-[32px] left-1/2 -translate-x-1/2 z-[9000] max-w-[calc(100vw-28px)] px-3 py-1.5 rounded-full flex flex-wrap items-center justify-center gap-2 text-[11.5px] font-medium"
      style={{
        backgroundColor: 'var(--surface-3)',
        border: '1px solid rgba(229, 160, 48, 0.38)',
        color: 'var(--text-primary)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      <WifiOff size={13} style={{ color: 'var(--status-idle)' }} className="shrink-0" />
      <span className="truncate">
        {isOffline
          ? 'Offline Mode — Messages will auto-send on reconnect'
          : `Syncing ${outboxCount} queued message${outboxCount === 1 ? '' : 's'}…`}
      </span>
      {outboxCount > 0 && isOffline && (
        <span
          className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums"
          style={{ backgroundColor: 'rgba(229,160,48,0.18)', color: 'var(--status-idle)' }}
        >
          {outboxCount} queued
        </span>
      )}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setScratchpadOpen(true)}
          className="lc-press inline-flex items-center gap-1 px-2 h-5 rounded-full text-[10.5px] cursor-pointer hover:bg-white/10"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
        >
          <NotebookPen size={10} />
          <span>Notes</span>
        </button>
        <button
          type="button"
          onClick={() => setLanModalOpen(true)}
          className="lc-press inline-flex items-center gap-1 px-2 h-5 rounded-full text-[10.5px] cursor-pointer hover:bg-white/10"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
        >
          <Wifi size={10} />
          <span>LAN</span>
        </button>
        <button
          type="button"
          onClick={() => setGamesModalOpen(true)}
          className="lc-press inline-flex items-center gap-1 px-2 h-5 rounded-full text-[10.5px] cursor-pointer hover:bg-white/10"
          style={{ backgroundColor: 'var(--surface-2)', color: 'var(--text-secondary)' }}
        >
          <Gamepad2 size={10} />
          <span>Games</span>
        </button>
      </div>
    </div>
  );
}
