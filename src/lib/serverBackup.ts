// Strictly sanitized Server Backup & Clone Blueprint JSON schema validator & diff calculator.
// NEVER exports user messages, private DMs, emails, tokens, or secrets.

export const SERVER_BACKUP_VERSION = 1;

export type BackupChannelKind = 'text' | 'voice' | 'announcement' | 'forum' | 'stage' | 'wiki';

export interface BackupCategory {
  name: string;
  position: number;
}

export interface BackupChannel {
  name: string;
  kind: BackupChannelKind;
  topic: string;
  category: string | null;
  position: number;
}

export interface BackupRole {
  name: string;
  color: string;
  hoist: boolean;
  permissions: string;
  position: number;
}

export interface BackupWikiStub {
  channelName: string;
  title: string;
  position: number;
}

export interface ServerBlueprint {
  schemaVersion: typeof SERVER_BACKUP_VERSION;
  exportedAt: string;
  serverName: string;
  description: string;
  categories: BackupCategory[];
  channels: BackupChannel[];
  roles: BackupRole[];
  wikiPages: BackupWikiStub[];
}

export interface BlueprintDiff {
  addCategories: string[];
  addChannels: string[];
  addRoles: string[];
  wikiCount: number;
}

const VALID_KINDS = new Set<string>(['text', 'voice', 'announcement', 'forum', 'stage', 'wiki']);

function clampStr(v: unknown, max: number, fallback = ''): string {
  if (typeof v !== 'string') return fallback;
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}

function safeHex(v: unknown, fallback = '#6B7280'): string {
  if (typeof v !== 'string') return fallback;
  return /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim() : fallback;
}

export function buildServerBlueprint(input: {
  serverName: string;
  description?: string;
  categories: Array<{ name: string; position?: number }>;
  channels: Array<{ name: string; kind: string; topic?: string; category?: string | null; position?: number }>;
  roles: Array<{ name: string; color?: string; hoist?: boolean; permissions?: string | bigint | number; position?: number }>;
  wikiPages?: Array<{ channelName: string; title: string; position?: number }>;
}): ServerBlueprint {
  return {
    schemaVersion: SERVER_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    serverName: clampStr(input.serverName, 80, 'Server'),
    description: clampStr(input.description, 300),
    categories: input.categories.slice(0, 50).map((c, idx) => ({
      name: clampStr(c.name, 60, 'Category'),
      position: typeof c.position === 'number' && Number.isFinite(c.position) ? Math.floor(c.position) : idx,
    })),
    channels: input.channels
      .filter((c) => VALID_KINDS.has(c.kind))
      .slice(0, 200)
      .map((c, idx) => ({
        name: clampStr(c.name, 80, 'channel'),
        kind: c.kind as BackupChannelKind,
        topic: clampStr(c.topic, 300),
        category: c.category ? clampStr(c.category, 60) : null,
        position: typeof c.position === 'number' && Number.isFinite(c.position) ? Math.floor(c.position) : idx,
      })),
    roles: input.roles.slice(0, 60).map((r, idx) => ({
      name: clampStr(r.name, 60, 'Role'),
      color: safeHex(r.color, '#6B7280'),
      hoist: Boolean(r.hoist),
      permissions: String(r.permissions ?? '0').replace(/[^0-9]/g, '').slice(0, 24) || '0',
      position: typeof r.position === 'number' && Number.isFinite(r.position) ? Math.floor(r.position) : idx,
    })),
    wikiPages: (input.wikiPages ?? []).slice(0, 100).map((w, idx) => ({
      channelName: clampStr(w.channelName, 80, 'wiki'),
      title: clampStr(w.title, 120, 'Untitled Page'),
      position: typeof w.position === 'number' && Number.isFinite(w.position) ? Math.floor(w.position) : idx,
    })),
  };
}

export function parseAndValidateServerBlueprint(rawJson: string): { ok: true; blueprint: ServerBlueprint } | { ok: false; error: string } {
  if (rawJson.length > 512_000) {
    return { ok: false, error: 'Backup file exceeds 500 KB safety limit.' };
  }
  let data: unknown;
  try {
    data = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax.' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Backup root must be a JSON object.' };
  }
  const obj = data as Record<string, unknown>;
  if (obj.schemaVersion !== SERVER_BACKUP_VERSION) {
    return { ok: false, error: `Unsupported schema version (expected ${SERVER_BACKUP_VERSION}).` };
  }
  // Reject accidentally pasted message dumps / sensitive keys
  for (const forbidden of ['messages', 'emails', 'tokens', 'password', 'privateKey', 'secrets']) {
    if (forbidden in obj) {
      return { ok: false, error: `Backup contains disallowed key "${forbidden}".` };
    }
  }
  if (!Array.isArray(obj.channels) || !Array.isArray(obj.roles)) {
    return { ok: false, error: 'Backup must include channels[] and roles[] arrays.' };
  }
  const serverName = clampStr(obj.serverName, 80);
  if (!serverName) return { ok: false, error: 'Missing valid serverName.' };

  const blueprint = buildServerBlueprint({
    serverName,
    description: typeof obj.description === 'string' ? obj.description : '',
    categories: Array.isArray(obj.categories) ? obj.categories as Array<{ name: string; position?: number }> : [],
    channels: obj.channels as Array<{ name: string; kind: string; topic?: string; category?: string | null; position?: number }>,
    roles: obj.roles as Array<{ name: string; color?: string; hoist?: boolean; permissions?: string; position?: number }>,
    wikiPages: Array.isArray(obj.wikiPages) ? obj.wikiPages as Array<{ channelName: string; title: string; position?: number }> : [],
  });
  return { ok: true, blueprint };
}

export function computeBlueprintDiff(
  blueprint: ServerBlueprint,
  existing: { categories: string[]; channels: string[]; roles: string[] },
): BlueprintDiff {
  const catSet = new Set(existing.categories.map((n) => n.toLowerCase()));
  const chSet = new Set(existing.channels.map((n) => n.toLowerCase()));
  const roleSet = new Set(existing.roles.map((n) => n.toLowerCase()));
  return {
    addCategories: blueprint.categories.map((c) => c.name).filter((n) => !catSet.has(n.toLowerCase())),
    addChannels: blueprint.channels.map((c) => c.name).filter((n) => !chSet.has(n.toLowerCase())),
    addRoles: blueprint.roles.map((r) => r.name).filter((n) => !roleSet.has(n.toLowerCase())),
    wikiCount: blueprint.wikiPages.length,
  };
}
