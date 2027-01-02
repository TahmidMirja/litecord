import { beforeEach, describe, expect, it } from 'vitest';
import {
  isMessageUnreadForReadState,
  loadLocalReadStates,
  mergeReadStateMaps,
  persistChannelReadLocal,
  persistChannelUnreadLocal,
  resolveChannelUnread,
} from './readStates';

const SERVER_A = 'https://alpha-example.supabase.co';
const SERVER_B = 'https://beta-example.supabase.co';
const USER_1 = 'user-1111';

describe('readStates monotonic persistence (Phase 2)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('keeps seen channels & DMs at 0 unread across simulated app reopen even with stale remote state', () => {
    const tSeen = 1_700_000_010_000;
    const tOlderMsg = 1_700_000_005_000;
    const tStaleRemote = 1_700_000_001_000;

    // Mark both channel and DM as seen
    persistChannelReadLocal(SERVER_A, USER_1, 'ch-general', 'msg-10', tSeen);
    persistChannelReadLocal(SERVER_A, USER_1, 'dm-friend', 'msg-20', tSeen);

    // Simulate full app reopen: re-read from localStorage & merge with stale remote snapshot
    const localAfterReopen = loadLocalReadStates(SERVER_A, USER_1);
    const staleRemote = {
      'ch-general': { lastReadMessageId: 'msg-01', lastReadAt: tStaleRemote },
      'dm-friend': { lastReadMessageId: 'msg-02', lastReadAt: tStaleRemote },
    };
    const merged = mergeReadStateMaps(localAfterReopen, staleRemote);

    expect(
      resolveChannelUnread({
        remoteUnread: 3,
        lastMessageAtMs: tOlderMsg,
        lastMessageId: 'msg-10',
        readState: merged['ch-general'],
      }),
    ).toBe(0);
    expect(
      resolveChannelUnread({
        remoteUnread: 2,
        lastMessageAtMs: tOlderMsg,
        lastMessageId: 'msg-20',
        readState: merged['dm-friend'],
      }),
    ).toBe(0);
    expect(isMessageUnreadForReadState({ lastMessageAtMs: tOlderMsg, readState: merged['ch-general'] })).toBe(false);
  });

  it('increments unread accurately when a genuinely newer message arrives after lastReadAt', () => {
    const tSeen = 1_700_000_010_000;
    const tNewMsg = 1_700_000_025_000;

    persistChannelReadLocal(SERVER_A, USER_1, 'ch-general', 'msg-10', tSeen);
    const state = loadLocalReadStates(SERVER_A, USER_1)['ch-general'];

    expect(isMessageUnreadForReadState({ lastMessageAtMs: tNewMsg, lastMessageId: 'msg-11', readState: state })).toBe(
      true,
    );
    expect(
      resolveChannelUnread({
        remoteUnread: 1,
        lastMessageAtMs: tNewMsg,
        lastMessageId: 'msg-11',
        readState: state,
      }),
    ).toBe(1);
  });

  it('isolates read states by serverUrl and userId and supports explicit Mark Unread', () => {
    persistChannelReadLocal(SERVER_A, USER_1, 'ch-1', 'm1', 1000);
    expect(loadLocalReadStates(SERVER_B, USER_1)['ch-1']).toBeUndefined();
    expect(loadLocalReadStates(SERVER_A, 'user-2222')['ch-1']).toBeUndefined();

    persistChannelUnreadLocal(SERVER_A, USER_1, 'ch-1');
    const st = loadLocalReadStates(SERVER_A, USER_1)['ch-1'];
    expect(resolveChannelUnread({ remoteUnread: 0, lastMessageAtMs: 500, readState: st })).toBe(1);
  });
});
