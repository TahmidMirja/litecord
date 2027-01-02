import { beforeEach, describe, expect, it } from 'vitest';
import {
  editOfflineOutbox,
  enqueueOfflineMessage,
  flushOfflineOutbox,
  listOfflineOutbox,
  removeOfflineOutbox,
} from './offlineOutbox';

describe('offlineOutbox FIFO & idempotency', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('queues FIFO, deduplicates idempotency keys, edits, and flushes once', async () => {
    await enqueueOfflineMessage('ch1', 'first', 'u1', 'idem-1');
    await enqueueOfflineMessage('ch1', 'dup-ignored', 'u1', 'idem-1');
    await enqueueOfflineMessage('ch1', 'second', 'u1', 'idem-2');

    let q = await listOfflineOutbox('u1');
    expect(q.map((x) => x.content)).toEqual(['first', 'second']);

    await editOfflineOutbox('idem-1', 'first edited', 'u1');
    q = await listOfflineOutbox('u1');
    expect(q[0].content).toBe('first edited');

    const sentOrder: string[] = [];
    const res = await flushOfflineOutbox(async (item) => {
      sentOrder.push(item.content);
      return true;
    }, 'u1');
    expect(res).toEqual({ sent: 2, remaining: 0 });
    expect(sentOrder).toEqual(['first edited', 'second']);

    await enqueueOfflineMessage('ch1', 'cancel-me', 'u1', 'idem-3');
    await removeOfflineOutbox('idem-3', 'u1');
    expect((await listOfflineOutbox('u1')).length).toBe(0);
  });
});
