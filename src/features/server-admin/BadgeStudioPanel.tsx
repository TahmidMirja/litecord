// Server Settings -> Dynamic Badge Studio (Phase 4).
// - Configurable auto-grant Early Tester badge for first N members (default 10, toggle ON/OFF)
// - Built-in curated 12 clean-room SVG badge library
// - Create / Edit / Delete custom server badges (Name, Tooltip, Icon, Color/Gradient)
// - Grant / Revoke ANY badge (including removing Early Tester from self or any member)
// Global button order: Cancel / Delete / Revoke LEFT · Save / Create / Grant RIGHT.
import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  BADGE_ICON_NAMES,
  createCustomBadgeRemote,
  deleteCustomBadgeRemote,
  fetchEarlyTesterSettings,
  fetchServerBadges,
  fetchServerMemberBadges,
  grantMemberBadgeRemote,
  revokeMemberBadgeRemote,
  updateCustomBadgeRemote,
  updateEarlyTesterSettings,
  type BadgeIconName,
  type BadgeItem,
  type MemberBadgeAssignment,
} from '../../lib/badges';
import { BADGE_ICON_MAP, BadgePill } from '../../components/ui/BadgePill';
import { LcSwitch } from '../../components/ui/primitives';
import { SmoothInput } from '../../components/ui/SmoothCaret';
import type { UserProfile } from '../../types/models';

const COLOR_PRESETS = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#A855F7', '#EC4899', '#0EA5E9', '#14B8A6'];

export function BadgeStudioPanel({
  serverId,
  members,
  onNotify,
}: {
  serverId: string;
  members: UserProfile[];
  onNotify: (msg: string) => void;
}) {
  const [badges, setBadges] = useState<BadgeItem[]>([]);
  const [assignments, setAssignments] = useState<MemberBadgeAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Early Tester auto-grant config
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [autoLimit, setAutoLimit] = useState('10');

  // Create / Edit custom badge form
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [iconName, setIconName] = useState<BadgeIconName>('award');
  const [colorHex, setColorHex] = useState('#3B82F6');
  const [gradientTo, setGradientTo] = useState('#6366F1');
  const [selectedMemberId, setSelectedMemberId] = useState<string>(members[0]?.id ?? '');

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [b, a, cfg] = await Promise.all([
      fetchServerBadges(serverId),
      fetchServerMemberBadges(serverId),
      fetchEarlyTesterSettings(serverId),
    ]);
    setBadges(b);
    setAssignments(a);
    setAutoEnabled(cfg.enabled);
    setAutoLimit(String(cfg.limit));
    setLoading(false);
  }, [serverId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!selectedMemberId && members.length > 0) setSelectedMemberId(members[0].id);
  }, [members, selectedMemberId]);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    setIconName('award');
    setColorHex('#3B82F6');
    setGradientTo('#6366F1');
  };

  const handleSaveEarlyTester = async () => {
    setBusy(true);
    const parsedLimit = Number.parseInt(autoLimit, 10);
    const safeLimit = Number.isFinite(parsedLimit) ? Math.max(0, Math.min(10000, parsedLimit)) : 10;
    const res = await updateEarlyTesterSettings(serverId, autoEnabled, safeLimit);
    setBusy(false);
    if (res.ok) {
      setAutoLimit(String(safeLimit));
      onNotify('Saved Early Tester auto-grant settings!');
    } else {
      onNotify(res.error || 'Could not update settings.');
    }
  };

  const handleSubmitBadge = async () => {
    if (!name.trim()) return;
    setBusy(true);
    const payload = { name, description, iconName, colorHex, gradientTo: gradientTo || null };
    const res = editingId
      ? await updateCustomBadgeRemote(editingId, payload)
      : await createCustomBadgeRemote(serverId, payload);
    setBusy(false);
    if (res.error) {
      onNotify(res.error);
      return;
    }
    onNotify(editingId ? 'Updated custom badge!' : 'Created custom badge!');
    resetForm();
    void loadAll();
  };

  const handleDeleteBadge = async (badgeId: string) => {
    setBusy(true);
    const res = await deleteCustomBadgeRemote(badgeId);
    setBusy(false);
    if (res.ok) {
      onNotify('Deleted custom badge');
      if (editingId === badgeId) resetForm();
      void loadAll();
    } else {
      onNotify(res.error || 'Could not delete badge.');
    }
  };

  const handleToggleMemberBadge = async (userId: string, badgeId: string, hasIt: boolean) => {
    setBusy(true);
    const res = hasIt
      ? await revokeMemberBadgeRemote(serverId, userId, badgeId)
      : await grantMemberBadgeRemote(serverId, userId, badgeId);
    setBusy(false);
    if (!res.ok) {
      onNotify(res.error || 'Could not update member badge.');
      return;
    }
    onNotify(hasIt ? 'Revoked badge' : 'Granted badge');
    void loadAll();
  };

  const builtinBadges = badges.filter((b) => b.isBuiltin);
  const customBadges = badges.filter((b) => !b.isBuiltin);
  const previewBadge: BadgeItem = {
    id: 'preview',
    serverId,
    slug: 'preview',
    name: name.trim() || 'Preview Badge',
    description: description.trim() || 'Tooltip preview',
    iconName,
    colorHex,
    gradientTo,
    isBuiltin: false,
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 justify-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
        <Loader2 size={16} className="animate-spin" /> Loading Badge Studio…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 1. Auto-Grant Early Tester Control */}
      <section
        className="p-4 rounded-[12px] space-y-3"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              Auto-Grant &ldquo;Early Tester&rdquo; Badge
            </h3>
            <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              Server creators automatically receive the <strong>Developer</strong> badge. Early members up to N receive <strong>Early Tester</strong> — you can revoke either badge from anyone (including yourself) below.
            </p>
          </div>
          <LcSwitch
            checked={autoEnabled}
            onCheckedChange={setAutoEnabled}
            ariaLabel="Auto-grant Early Tester badge to first N members"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>
            <span>First</span>
            <SmoothInput
              type="number"
              wrapperClassName="w-20"
              min={0}
              max={10000}
              value={autoLimit}
              onChange={(e) => setAutoLimit(e.target.value)}
              className="h-8 px-2 rounded-[7px] text-[12.5px] tabular-nums"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            />
            <span>members receive Early Tester</span>
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAutoEnabled(true);
                setAutoLimit('10');
              }}
              className="lc-press h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer hover:bg-[var(--surface-3)]"
              style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-default)' }}
            >
              Reset
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveEarlyTester()}
              className="lc-press h-8 px-3.5 rounded-[8px] text-[12px] font-semibold cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              Save
            </button>
          </div>
        </div>
      </section>

      {/* 2. Create / Edit Custom Badge */}
      <section
        className="p-4 rounded-[12px] space-y-3"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            {editingId ? 'Edit Custom Badge' : 'Create Custom Badge'}
          </h3>
          <BadgePill badge={previewBadge} />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="space-y-1 text-[11.5px]">
            <span style={{ color: 'var(--text-secondary)' }}>Badge Name</span>
            <SmoothInput
              type="text"
              wrapperClassName="w-full"
              maxLength={32}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Tournament MVP"
              className="h-9 px-2.5 rounded-[8px] text-[12.5px]"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            />
          </label>
          <label className="space-y-1 text-[11.5px]">
            <span style={{ color: 'var(--text-secondary)' }}>Tooltip Description</span>
            <SmoothInput
              type="text"
              wrapperClassName="w-full"
              maxLength={160}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Shown when hovering the badge"
              className="h-9 px-2.5 rounded-[8px] text-[12.5px]"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>Clean-Room SVG Icon</div>
          <div className="flex flex-wrap gap-1.5">
            {BADGE_ICON_NAMES.map((ic) => {
              const Icon = BADGE_ICON_MAP[ic];
              const active = iconName === ic;
              return (
                <button
                  key={ic}
                  type="button"
                  onClick={() => setIconName(ic)}
                  aria-label={`Select icon ${ic}`}
                  className="w-8 h-8 rounded-[7px] flex items-center justify-center cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-1)',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <Icon size={14} />
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>Accent:</span>
            {COLOR_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColorHex(c)}
                aria-label={`Accent ${c}`}
                className="w-5 h-5 rounded-full cursor-pointer"
                style={{
                  backgroundColor: c,
                  outline: colorHex === c ? '2px solid #FFFFFF' : 'none',
                  outlineOffset: 1,
                }}
              />
            ))}
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
            <span>Gradient To:</span>
            <input
              type="color"
              value={gradientTo}
              onChange={(e) => setGradientTo(e.target.value)}
              className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
            />
          </label>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={resetForm}
            className="lc-press inline-flex items-center gap-1 h-8 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer hover:bg-[var(--surface-3)]"
            style={{ color: 'var(--text-secondary)', border: '1px solid var(--border-default)' }}
          >
            <X size={13} /> Cancel
          </button>
          <button
            type="button"
            disabled={busy || !name.trim()}
            onClick={() => void handleSubmitBadge()}
            className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[8px] text-[12px] font-semibold cursor-pointer disabled:opacity-45"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {editingId ? <Check size={13} /> : <Plus size={13} />}
            <span>{editingId ? 'Save Changes' : 'Create Badge'}</span>
          </button>
        </div>
      </section>

      {/* 3. Built-in Library & Custom Badges List */}
      <section
        className="p-4 rounded-[12px] space-y-3"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
      >
        <h3 className="text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }}>
          Built-In SVG Library ({builtinBadges.length})
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {builtinBadges.map((b) => (
            <BadgePill key={b.id} badge={b} />
          ))}
        </div>

        <div className="pt-2 space-y-2" style={{ borderTop: '1px solid var(--border-subtle)' }}>
          <h4 className="text-[12.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Server Custom Badges ({customBadges.length})
          </h4>
          {customBadges.length === 0 ? (
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              No custom badges yet — create one above for your squad.
            </p>
          ) : (
            <div className="space-y-1.5">
              {customBadges.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-[8px]"
                  style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <BadgePill badge={b} />
                    <span className="text-[11.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {b.description}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleDeleteBadge(b.id)}
                      className="h-7 px-2 rounded-[6px] inline-flex items-center gap-1 text-[11px] cursor-pointer hover:bg-white/10"
                      style={{ color: '#F87171' }}
                    >
                      <Trash2 size={12} /> Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(b.id);
                        setName(b.name);
                        setDescription(b.description);
                        setIconName(b.iconName);
                        setColorHex(b.colorHex);
                        setGradientTo(b.gradientTo || '#6366F1');
                      }}
                      className="h-7 px-2 rounded-[6px] inline-flex items-center gap-1 text-[11px] cursor-pointer hover:bg-white/10"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <Pencil size={12} /> Edit
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 4. Grant / Revoke Badges per Member (including self-revoke Early Tester!) */}
      <section
        className="p-4 rounded-[12px] space-y-3"
        style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            Grant / Revoke Member Badges
          </h3>
          <select
            value={selectedMemberId}
            onChange={(e) => setSelectedMemberId(e.target.value)}
            aria-label="Choose member for badge assignment"
            className="h-8 px-2.5 rounded-[7px] text-[12px]"
            style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.displayName} (@{m.username})
              </option>
            ))}
          </select>
        </div>

        {selectedMemberId ? (
          <div className="flex flex-wrap gap-2">
            {badges.map((b) => {
              const hasIt = assignments.some(
                (a) => a.userId === selectedMemberId && a.badgeId === b.id,
              );
              return (
                <button
                  key={b.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleMemberBadge(selectedMemberId, b.id, hasIt)}
                  className="lc-press inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: hasIt ? `${b.colorHex}2A` : 'var(--surface-1)',
                    border: `1px solid ${hasIt ? b.colorHex : 'var(--border-subtle)'}`,
                    color: hasIt ? '#FFFFFF' : 'var(--text-secondary)',
                  }}
                >
                  <BadgePill badge={b} compact />
                  <span>{b.name}</span>
                  <span className="text-[10px] opacity-80">{hasIt ? '× Revoke' : '+ Grant'}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>No members loaded yet.</p>
        )}
      </section>
    </div>
  );
}
