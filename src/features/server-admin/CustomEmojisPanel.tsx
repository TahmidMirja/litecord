// Custom Server Emojis & Stickers Management Panel (100% Free Forever, cross-server usable!)
// Backed by public.custom_emojis + public `custom-assets` storage bucket (max 2 MB PNG/WebP/GIF).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, Smile, Sticker, Trash2, Upload } from 'lucide-react';
import { EmptyState, ErrorRetryCard } from '../../components/ui/primitives';
import { getSupabase } from '../../lib/supabase';
import { getActiveAuthUserId, isUuid } from '../../lib/supabaseData';

interface CustomEmojiRow {
  id: string;
  server_id: string;
  name: string;
  storage_path: string;
  kind: 'emoji' | 'sticker';
  is_animated: boolean;
  created_at: string;
}

const MAX_BYTES = 2 * 1024 * 1024;
const NAME_RE = /^[a-zA-Z0-9_]{2,32}$/;

function resolvePublicUrl(storagePath: string): string | null {
  if (/^https?:\/\//i.test(storagePath)) return storagePath;
  const sb = getSupabase();
  if (!sb) return null;
  if (storagePath.startsWith('custom-assets/')) {
    return sb.storage.from('custom-assets').getPublicUrl(storagePath.slice('custom-assets/'.length)).data.publicUrl;
  }
  return sb.storage.from('custom-assets').getPublicUrl(storagePath).data.publicUrl;
}

export default function CustomEmojisPanel({
  serverId,
  canManage,
}: {
  serverId: string;
  canManage: boolean;
}) {
  const [rows, setRows] = useState<CustomEmojiRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [kind, setKind] = useState<'emoji' | 'sticker'>('emoji');
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const loadRows = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(serverId)) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: dbErr } = await sb
        .from('custom_emojis')
        .select('id,server_id,name,storage_path,kind,is_animated,created_at')
        .eq('server_id', serverId)
        .order('created_at', { ascending: false });
      if (dbErr) throw new Error(dbErr.message);
      setRows((data ?? []) as CustomEmojiRow[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load emojis.');
    } finally {
      setLoading(false);
    }
  }, [serverId]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const handleUpload = async (file: File) => {
    const sb = getSupabase();
    const uid = await getActiveAuthUserId();
    if (!sb || !uid || !isUuid(serverId)) {
      setFormError('Sign in to upload custom emojis or stickers.');
      return;
    }
    const cleanName = (nameInput.trim() || file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_')).slice(0, 32);
    if (!NAME_RE.test(cleanName)) {
      setFormError('Name must be 2–32 letters, numbers, or underscores.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setFormError('File must be 2 MB or smaller.');
      return;
    }
    const okMime = ['image/png', 'image/webp', 'image/gif'].includes(file.type);
    if (!okMime) {
      setFormError('Only PNG, WebP, or GIF files are supported.');
      return;
    }

    setUploading(true);
    setFormError(null);
    try {
      const safeFile = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const objPath = `${serverId}/${kind}_${Date.now()}_${safeFile}`;
      const { error: upErr } = await sb.storage.from('custom-assets').upload(objPath, file, {
        contentType: file.type,
        upsert: false,
      });
      if (upErr) throw new Error(upErr.message);

      const { data: inserted, error: dbErr } = await sb
        .from('custom_emojis')
        .insert({
          server_id: serverId,
          name: cleanName,
          storage_path: `custom-assets/${objPath}`,
          kind,
          is_animated: file.type === 'image/gif',
          uploaded_by: uid,
        })
        .select('id,server_id,name,storage_path,kind,is_animated,created_at')
        .single();
      if (dbErr) throw new Error(dbErr.message);

      setRows((prev) => [inserted as CustomEmojiRow, ...prev]);
      setNameInput('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (row: CustomEmojiRow) => {
    const sb = getSupabase();
    if (!sb) return;
    setDeletingId(row.id);
    setFormError(null);
    try {
      const { error: delErr } = await sb.from('custom_emojis').delete().eq('id', row.id);
      if (delErr) throw new Error(delErr.message);
      if (row.storage_path.startsWith('custom-assets/')) {
        void sb.storage.from('custom-assets').remove([row.storage_path.slice('custom-assets/'.length)]);
      }
      setRows((prev) => prev.filter((r) => r.id !== row.id));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-[16px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Server Emojis &amp; Stickers
          </h3>
          <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
            Upload PNG, WebP, or animated GIF (max 2 MB). 100% Free Forever &amp; usable across servers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadRows()}
          disabled={loading}
          aria-label="Refresh emojis"
          className="lc-press w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
          style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)' }}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
        </button>
      </div>

      {canManage && (
        <div
          className="p-4 rounded-[12px] space-y-3"
          style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as 'emoji' | 'sticker')}
              aria-label="Asset type"
              className="h-9 px-3 rounded-[8px] text-[13px]"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            >
              <option value="emoji">Emoji</option>
              <option value="sticker">Sticker</option>
            </select>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
              maxLength={32}
              placeholder="shortcode_name"
              aria-label="Emoji or sticker name"
              className="flex-1 min-w-[160px] h-9 px-3 rounded-[8px] text-[13px] mono-font"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            />
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void handleUpload(f);
              }}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              <span>Upload {kind === 'sticker' ? 'Sticker' : 'Emoji'}</span>
            </button>
          </div>
          {formError && (
            <div role="alert" className="text-[12px]" style={{ color: 'var(--status-dnd)' }}>
              {formError}
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="py-10 flex justify-center">
          <Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-muted)' }} />
        </div>
      ) : error ? (
        <ErrorRetryCard title="Could not load emojis" message={error} onRetry={() => void loadRows()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Smile size={18} />}
          title="No custom emojis or stickers yet"
          description="Upload PNG, WebP, or GIF assets above to share them with your server."
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {rows.map((row) => {
            const url = resolvePublicUrl(row.storage_path);
            return (
              <div
                key={row.id}
                className="p-3 rounded-[10px] flex flex-col items-center gap-2 relative"
                style={{ backgroundColor: 'var(--surface-3)', border: '1px solid var(--border-subtle)' }}
              >
                {url ? (
                  <img src={url} alt={`:${row.name}:`} loading="lazy" className="w-12 h-12 object-contain" />
                ) : (
                  <div className="w-12 h-12 rounded-[8px] flex items-center justify-center" style={{ backgroundColor: 'var(--surface-2)' }}>
                    {row.kind === 'sticker' ? <Sticker size={18} /> : <Smile size={18} />}
                  </div>
                )}
                <div className="text-center min-w-0 w-full">
                  <div className="mono-font text-[11.5px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                    :{row.name}:
                  </div>
                  <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    {row.kind}{row.is_animated ? ' · GIF' : ''}
                  </div>
                </div>
                {canManage && (
                  <button
                    type="button"
                    disabled={deletingId === row.id}
                    onClick={() => void handleDelete(row)}
                    aria-label={`Delete ${row.name}`}
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer disabled:opacity-40"
                    style={{ color: 'var(--status-dnd)' }}
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
