// Feature 2: Team Lobby / LFG (Looking For Group) Cards — Supabase Realtime + atomic RPCs
import { useCallback, useEffect, useState } from 'react';
import { Gamepad2, Loader2, LogOut, Plus, Trash2, Users, Volume2, X } from 'lucide-react';
import { computeEffectiveLfgStatus, type LfgStatus } from '../../lib/lfgLogic';
import { getSupabase } from '../../lib/supabase';
import { isUuid } from '../../lib/supabaseData';
import { useAppStore } from '../../stores/useAppStore';

interface LfgLobbyRow {
  id: string;
  server_id: string;
  channel_id: string;
  voice_channel_id: string | null;
  creator_id: string;
  game: string;
  mode_rank: string;
  region: string;
  note: string;
  slots_total: number;
  member_ids: string[];
  status: LfgStatus;
  expires_at: string;
  created_at: string;
}

export default function LfgModal({
  serverId,
  channelId,
  initialGame = '',
  initialRank = '',
  initialSlots = 5,
  initialNote = '',
  onClose,
}: {
  serverId: string;
  channelId: string;
  initialGame?: string;
  initialRank?: string;
  initialSlots?: number;
  initialNote?: string;
  onClose: () => void;
}) {
  const authUserId = useAppStore((s) => s.authUserId);
  const channels = useAppStore((s) => s.channels);
  const usersById = useAppStore((s) => s.usersById);
  const joinVoiceChannel = useAppStore((s) => s.joinVoiceChannel);
  const addToast = useAppStore((s) => s.addToast);

  const [lobbies, setLobbies] = useState<LfgLobbyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(Boolean(initialGame));
  const [busyId, setBusyId] = useState<string | null>(null);

  const [game, setGame] = useState(initialGame);
  const [modeRank, setModeRank] = useState(initialRank);
  const [region, setRegion] = useState('AP-South');
  const [slotsTotal, setSlotsTotal] = useState(initialSlots);
  const [voiceChannelId, setVoiceChannelId] = useState<string>('');
  const [note, setNote] = useState(initialNote);

  const voiceChannels = channels.filter((c) => c.serverId === serverId && (c.kind === 'voice' || c.kind === 'stage'));

  const loadLobbies = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !isUuid(channelId)) { setLoading(false); return; }
    const { data } = await sb
      .from('lfg_lobbies')
      .select('*')
      .eq('channel_id', channelId)
      .order('created_at', { ascending: false })
      .limit(30);
    setLobbies((data ?? []) as LfgLobbyRow[]);
    setLoading(false);
  }, [channelId]);

  useEffect(() => {
    void loadLobbies();
    const sb = getSupabase();
    if (!sb || !isUuid(channelId)) return;
    const ch = sb
      .channel(`lfg:${channelId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lfg_lobbies', filter: `channel_id=eq.${channelId}` }, () => {
        void loadLobbies();
      })
      .subscribe();
    return () => { void sb.removeChannel(ch); };
  }, [channelId, loadLobbies]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = getSupabase();
    if (!sb || !authUserId || !game.trim() || !isUuid(serverId) || !isUuid(channelId)) return;
    setBusyId('create');
    const { error } = await sb.from('lfg_lobbies').insert({
      server_id: serverId,
      channel_id: channelId,
      voice_channel_id: voiceChannelId && isUuid(voiceChannelId) ? voiceChannelId : null,
      creator_id: authUserId,
      game: game.trim().slice(0, 80),
      mode_rank: modeRank.trim().slice(0, 60),
      region: region.trim().slice(0, 40) || 'AP-South',
      note: note.trim().slice(0, 280),
      slots_total: Math.max(2, Math.min(32, slotsTotal)),
      member_ids: [authUserId],
      status: 'open',
      expires_at: new Date(Date.now() + 4 * 3600_000).toISOString(),
    });
    setBusyId(null);
    if (error) {
      addToast(error.message);
      return;
    }
    setGame(''); setModeRank(''); setNote(''); setCreating(false);
    addToast('LFG squad card posted!');
    void loadLobbies();
  };

  const handleJoin = async (lobby: LfgLobbyRow) => {
    const sb = getSupabase();
    if (!sb) return;
    setBusyId(lobby.id);
    const { error } = await sb.rpc('join_lfg_lobby', { p_lobby_id: lobby.id });
    setBusyId(null);
    if (error) { addToast(error.message); return; }
    addToast(`Joined ${lobby.game} squad!`);
    if (lobby.voice_channel_id) {
      const vcName = voiceChannels.find((vc) => vc.id === lobby.voice_channel_id)?.name ?? lobby.game;
      void joinVoiceChannel(lobby.voice_channel_id, vcName);
    }
    void loadLobbies();
  };

  const handleLeave = async (lobbyId: string) => {
    const sb = getSupabase();
    if (!sb) return;
    setBusyId(lobbyId);
    const { error } = await sb.rpc('leave_lfg_lobby', { p_lobby_id: lobbyId });
    setBusyId(null);
    if (error) addToast(error.message);
    void loadLobbies();
  };

  const handleDelete = async (lobbyId: string) => {
    const sb = getSupabase();
    if (!sb) return;
    setBusyId(lobbyId);
    await sb.from('lfg_lobbies').delete().eq('id', lobbyId);
    setBusyId(null);
    void loadLobbies();
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4" style={{ backgroundColor: 'var(--backdrop-modal)' }} onClick={onClose}>
      <div
        className="w-full max-w-[560px] max-h-[84vh] flex flex-col rounded-[14px] overflow-hidden shadow-2xl"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[8px] flex items-center justify-center" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <Gamepad2 size={16} />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Squad Lobbies (LFG)</h2>
              <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>Realtime team finder · auto-fills & links straight to Voice</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setCreating((v) => !v)} className="lc-press inline-flex items-center gap-1 h-8 px-3 rounded-[7px] text-[12px] font-semibold cursor-pointer" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
              <Plus size={13} /> {creating ? 'Cancel' : 'Create LFG'}
            </button>
            <button type="button" onClick={onClose} aria-label="Close LFG" className="w-7 h-7 rounded-[6px] flex items-center justify-center cursor-pointer" style={{ color: 'var(--text-muted)' }}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {creating && (
            <form onSubmit={(e) => void handleCreate(e)} className="p-3.5 rounded-[10px] space-y-2.5" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)' }}>
              <div className="grid grid-cols-2 gap-2.5">
                <input required value={game} onChange={(e) => setGame(e.target.value)} maxLength={80} placeholder="Game / Activity (e.g. Valorant)" className="h-9 px-3 rounded-[7px] text-[12.5px]" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }} />
                <input value={modeRank} onChange={(e) => setModeRank(e.target.value)} maxLength={60} placeholder="Mode / Rank (e.g. Gold 5-stack)" className="h-9 px-3 rounded-[7px] text-[12.5px]" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }} />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <label className="text-[11px] flex flex-col gap-1" style={{ color: 'var(--text-muted)' }}>
                  Slots Needed
                  <input type="number" min={2} max={32} value={slotsTotal} onChange={(e) => setSlotsTotal(Number(e.target.value) || 5)} className="h-8 px-2.5 rounded-[7px] text-[12.5px]" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }} />
                </label>
                <label className="text-[11px] flex flex-col gap-1" style={{ color: 'var(--text-muted)' }}>
                  Region
                  <input value={region} onChange={(e) => setRegion(e.target.value)} maxLength={40} className="h-8 px-2.5 rounded-[7px] text-[12.5px]" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }} />
                </label>
                <label className="text-[11px] flex flex-col gap-1" style={{ color: 'var(--text-muted)' }}>
                  Voice Room
                  <select value={voiceChannelId} onChange={(e) => setVoiceChannelId(e.target.value)} className="h-8 px-2 rounded-[7px] text-[12px]" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}>
                    <option value="">None</option>
                    {voiceChannels.map((vc) => <option key={vc.id} value={vc.id}>{vc.name}</option>)}
                  </select>
                </label>
              </div>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} placeholder="Short note (e.g. Need smokes, mic on)…" className="w-full h-8 px-3 rounded-[7px] text-[12.5px]" style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }} />
              <div className="flex items-center justify-between pt-1">
                <button type="button" onClick={() => setCreating(false)} className="h-8 px-3 rounded-[7px] text-[12px] cursor-pointer" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}>Cancel</button>
                <button type="submit" disabled={busyId === 'create'} className="h-8 px-4 rounded-[7px] text-[12px] font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
                  {busyId === 'create' ? 'Posting…' : 'Post Squad Card'}
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <div className="py-10 flex justify-center"><Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-muted)' }} /></div>
          ) : lobbies.length === 0 ? (
            <div className="py-10 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>No active squads here yet. Click <strong>Create LFG</strong> or type <code>/lfg</code> in chat.</div>
          ) : (
            lobbies.map((l) => {
              const effStatus = computeEffectiveLfgStatus({ slotsTotal: l.slots_total, memberIds: l.member_ids, status: l.status, expiresAtIso: l.expires_at });
              const joined = Boolean(authUserId && l.member_ids.includes(authUserId));
              const isCreator = Boolean(authUserId && l.creator_id === authUserId);
              const badgeColor = effStatus === 'open' ? '#23A559' : effStatus === 'full' ? '#F0B232' : '#949BA4';
              return (
                <div key={l.id} className="p-3.5 rounded-[10px] space-y-2" style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>{l.game}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase" style={{ backgroundColor: `${badgeColor}24`, color: badgeColor }}>{effStatus}</span>
                      </div>
                      <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        {l.mode_rank || 'Open lobby'} · {l.region}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      <Users size={13} /> {l.member_ids.length} / {l.slots_total}
                    </div>
                  </div>
                  {l.note && <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>{l.note}</p>}
                  <div className="flex flex-wrap gap-1.5">
                    {l.member_ids.map((uid) => (
                      <span key={uid} className="px-2 py-0.5 rounded-full text-[11px]" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}>
                        {usersById[uid]?.displayName ?? 'Member'}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5">
                      {isCreator && (
                        <button type="button" onClick={() => void handleDelete(l.id)} aria-label="Delete lobby" className="h-7 px-2 rounded-[6px] text-[11px] cursor-pointer" style={{ backgroundColor: 'rgba(218,55,60,0.14)', color: '#F28B8B' }}>
                          <Trash2 size={12} />
                        </button>
                      )}
                      {joined && (
                        <button type="button" disabled={busyId === l.id} onClick={() => void handleLeave(l.id)} className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}>
                          <LogOut size={11} /> Leave
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {l.voice_channel_id && (
                        <button type="button" onClick={() => void joinVoiceChannel(l.voice_channel_id!, voiceChannels.find((vc) => vc.id === l.voice_channel_id)?.name ?? l.game)} className="lc-press inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] cursor-pointer" style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-primary)' }}>
                          <Volume2 size={12} /> VC
                        </button>
                      )}
                      {!joined && effStatus === 'open' && (
                        <button type="button" disabled={busyId === l.id} onClick={() => void handleJoin(l)} className="lc-press h-7 px-3 rounded-[6px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
                          Join Squad
                        </button>
                      )}
                    </div>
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
