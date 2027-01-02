import type { AvatarFrame, BannerStyle } from '../config/brand';

export type UserStatus = 'online' | 'idle' | 'dnd' | 'offline';

export interface VoiceStatus {
  roomName: string;
  muted?: boolean;
  deafened?: boolean;
  streaming?: boolean;
  camera?: boolean;
  speaking?: boolean;
}

export interface UserProfile {
  id: string;
  username: string;
  friendCode: string;
  displayName: string;
  initials: string;
  avatarUrl?: string | null;
  avatarColor: string;
  bannerUrl?: string | null;
  bannerColor: string;
  bannerStyle?: BannerStyle;
  avatarFrame?: AvatarFrame;
  status: UserStatus;
  customStatus?: string;
  customStatusEmoji?: string | null;
  customStatusExpiresAt?: string | null;
  pronouns?: string;
  roleColor?: string;
  roleLabel?: string;
  roleId?: string;
  hoistRole?: boolean;
  bio: string;
  serverNickname?: string;
  voiceStatus?: VoiceStatus;
}

export type FriendRelation = 'online' | 'all' | 'pending_in' | 'pending_out' | 'blocked';

export interface FriendItem {
  user: UserProfile;
  relation: FriendRelation;
  mutualServers: number;
}

export interface DmItem {
  id: string;
  name: string;
  isGroup: boolean;
  ownerId?: string;
  otherUserId?: string;
  memberCount: number;
  memberIds?: string[];
  status: UserStatus;
  avatarUrl?: string | null;
  avatarColor: string;
  initials: string;
  unread: number;
  lastSnippet: string;
}

export type ChannelKind = 'text' | 'voice' | 'announcement' | 'forum' | 'stage' | 'wiki';

export interface ChannelItem {
  id: string;
  serverId: string;
  categoryId?: string | null;
  category: string;
  position?: number;
  name: string;
  kind: ChannelKind;
  topic?: string;
  unread?: number;
  mentions?: number;
  voiceUsers?: string[];
}

export interface ServerCategoryItem {
  id: string;
  serverId: string;
  name: string;
  position: number;
}

export interface ServerItem {
  id: string;
  name: string;
  short: string;
  color: string;
  iconUrl?: string | null;
  bannerUrl?: string | null;
  bannerColor: string;
  bannerStyle?: BannerStyle;
  categories?: ServerCategoryItem[];
  memberCount: number;
  description: string;
  isPublic?: boolean;
  category?: string;
  afkChannelId?: string | null;
  afkTimeoutSeconds?: number;
  systemChannelId?: string | null;
}

export interface MessageReaction {
  emoji: string;
  count: number;
  reacted: boolean;
}

export interface PollOption {
  id: string;
  label: string;
  votes: number;
  voted: boolean;
}

export interface PollData {
  id: string;
  question: string;
  allowMultiple?: boolean;
  isAnonymous?: boolean;
  endsIn?: string;
  options: PollOption[];
}

export interface ChatMessage {
  id: string;
  channelId: string;
  authorId: string;
  content: string;
  timestamp: number;
  timeLabel: string;
  dateLabel: string;
  replyTo?: { messageId?: string; authorName: string; snippet: string };
  reactions?: MessageReaction[];
  isPinned?: boolean;
  isEdited?: boolean;
  hasMention?: boolean;
  hasAttachment?: boolean;
  attachmentName?: string;
  threadParentId?: string | null;
  attachmentsJson?: unknown[];
  codeBlock?: { lang: string; code: string };
  poll?: PollData;
}

export interface ThreadSummary {
  id: string;
  title: string;
  parentChannelId: string;
  replyCount: number;
  lastActive: string;
  starter: string;
}

export interface BookmarkItem {
  id: string;
  messageId?: string;
  channelId?: string;
  noteText: string;
  snippet: string;
  createdAt: number;
}

export type DrawerTab = 'members' | 'threads' | 'pins' | 'notes' | 'search';
export type ViewMode = 'servers' | 'dms' | 'discover';
export type FriendsTab = 'online' | 'all' | 'pending' | 'blocked';
export type DensityMode = 'cozy' | 'compact';
export type SettingsSection =
  | 'account'
  | 'profile'
  | 'privacy'
  | 'connections'
  | 'appearance'
  | 'performance'
  | 'voice'
  | 'notifications'
  | 'keybinds'
  | 'activity'
  | 'diagnostics'
  | 'about';
