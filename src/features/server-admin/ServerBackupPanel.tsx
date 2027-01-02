// Feature 5: One-Click Server Backup & Clone (Sanitized Blueprint JSON + Schema Validation + Diff Preview)
import { useRef, useState } from 'react';
import { Download, Loader2, ShieldCheck, Upload } from 'lucide-react';
import {
  buildServerBlueprint,
  computeBlueprintDiff,
  parseAndValidateServerBlueprint,
  type BlueprintDiff,
  type ServerBlueprint,
} from '../../lib/serverBackup';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';

export function ServerBackupPanel({ serverId, serverName }: { serverId: string; serverName: string }) {
  const authUserId = useAppStore((s) => s.authUserId);
  const addToast = useAppStore((s) => s.addToast);
  const refreshWorkspace = useAppStore((s) => s.refreshWorkspace);
  const fileRef = useRef<HTMLInputElement>(null);

  const [busy, setBusy] = useState(false);
  const [pendingBp, setPendingBp] = useState<ServerBlueprint | null>(null);
  const [pendingDiff, setPendingDiff] = useState<BlueprintDiff | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const handleExport = async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(serverId)) return;
    setBusy(true); setErr(null);
    try {
      const [catRes, chRes, roleRes, wikiRes] = await Promise.all([
        sb.from('server_categories').select('name,position').eq('server_id', serverId),
        sb.from('channels').select('id,name,kind,topic,position,category_id').eq('server_id', serverId),
        sb.from('roles').select('name,color,hoist,permissions,position').eq('server_id', serverId),
        sb.from('wiki_pages').select('title,position,channel_id').eq('server_id', serverId),
      ]);
      const chMap = new Map<string, string>();
      for (const c of (chRes.data ?? [])) chMap.set(String(c.id ?? ''), String(c.name ?? 'wiki'));

      const bp = buildServerBlueprint({
        serverName,
        categories: (catRes.data ?? []).map((c) => ({ name: String(c.name), position: Number(c.position ?? 0) })),
        channels: (chRes.data ?? []).map((c) => ({
          name: String(c.name),
          kind: String(c.kind),
          topic: String(c.topic ?? ''),
          position: Number(c.position ?? 0),
        })),
        roles: (roleRes.data ?? []).map((r) => ({
          name: String(r.name),
          color: String(r.color ?? '#6B7280'),
          hoist: Boolean(r.hoist),
          permissions: String(r.permissions ?? '0'),
          position: Number(r.position ?? 0),
        })),
        wikiPages: (wikiRes.data ?? []).map((w) => ({
          channelName: chMap.get(String(w.channel_id)) ?? 'wiki',
          title: String(w.title),
          position: Number(w.position ?? 0),
        })),
      });

      // Save cloud snapshot best-effort
      if (authUserId) {
        await sb.from('server_backups').insert({
          server_id: serverId,
          created_by: authUserId,
          label: `${serverName} Blueprint`,
          blueprint: bp,
        });
      }

      const blob = new Blob([JSON.stringify(bp, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${serverName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'server'}-blueprint.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      addToast('Sanitized server blueprint exported (no messages or secrets).');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (file: File) => {
    setErr(null);
    const text = await file.text();
    const res = parseAndValidateServerBlueprint(text);
    if (!res.ok) {
      setErr(res.error);
      return;
    }
    const sb = getSupabase();
    if (!sb || !isUuid(serverId)) return;
    const [catRes, chRes, roleRes] = await Promise.all([
      sb.from('server_categories').select('name').eq('server_id', serverId),
      sb.from('channels').select('name').eq('server_id', serverId),
      sb.from('roles').select('name').eq('server_id', serverId),
    ]);
    const diff = computeBlueprintDiff(res.blueprint, {
      categories: (catRes.data ?? []).map((c) => String(c.name)),
      channels: (chRes.data ?? []).map((c) => String(c.name)),
      roles: (roleRes.data ?? []).map((r) => String(r.name)),
    });
    setPendingBp(res.blueprint);
    setPendingDiff(diff);
  };

  const handleRestore = async () => {
    if (!pendingBp || !pendingDiff) return;
    const sb = getSupabase();
    if (!sb || !isUuid(serverId)) return;
    setBusy(true); setErr(null);
    try {
      for (const name of pendingDiff.addCategories) {
        await sb.from('server_categories').insert({ server_id: serverId, name, position: 0 });
      }
      for (const ch of pendingBp.channels.filter((c) => pendingDiff.addChannels.includes(c.name))) {
        await sb.from('channels').insert({ server_id: serverId, name: ch.name, kind: ch.kind, topic: ch.topic });
      }
      for (const r of pendingBp.roles.filter((x) => pendingDiff.addRoles.includes(x.name))) {
        await sb.from('roles').insert({ server_id: serverId, name: r.name, color: r.color, hoist: r.hoist, permissions: r.permissions });
      }
      setPendingBp(null);
      setPendingDiff(null);
      addToast('Blueprint restored into server!');
      void refreshWorkspace();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Restore failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 rounded-[12px] space-y-3" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <ShieldCheck size={16} style={{ color: 'var(--accent)' }} />
          <div>
            <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Server Backup & Clone (JSON)</h3>
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Exports categories, channels, roles, permissions & wiki titles only — never messages, emails, or secrets.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleImportFile(f); e.target.value = ''; }} />
          <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-medium cursor-pointer" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)' }}>
            <Upload size={13} /> Import / Clone
          </button>
          <button type="button" disabled={busy} onClick={() => void handleExport()} className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
            {busy ? <Loader2 size={12} className="animate-spin" /> : <Download size={13} />} Export Blueprint
          </button>
        </div>
      </div>

      {err && <div className="text-[12px] px-3 py-2 rounded-[8px]" style={{ backgroundColor: 'rgba(218,55,60,0.14)', color: '#F28B8B' }}>{err}</div>}

      {pendingBp && pendingDiff && (
        <div className="p-3.5 rounded-[10px] space-y-2.5" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)' }}>
          <div className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>Preview Diff: {pendingBp.serverName}</div>
          <div className="grid grid-cols-3 gap-2 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            <div>+{pendingDiff.addCategories.length} categories</div>
            <div>+{pendingDiff.addChannels.length} channels</div>
            <div>+{pendingDiff.addRoles.length} roles</div>
          </div>
          <div className="flex items-center justify-between pt-1">
            {/* Cancel LEFT / Restore Blueprint RIGHT */}
            <button type="button" onClick={() => { setPendingBp(null); setPendingDiff(null); }} className="h-8 px-3 rounded-[7px] text-[12px] cursor-pointer" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}>
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={() => void handleRestore()} className="h-8 px-3.5 rounded-[7px] text-[12px] font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
              Restore Blueprint
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
