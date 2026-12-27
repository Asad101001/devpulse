import test from 'node:test';
import assert from 'node:assert/strict';
import { SYNC_POLICY, createSyncLockFilter } from '../utils/syncPolicy.js';

test('sync policy keeps free-tier work bounded', () => {
  assert.equal(SYNC_POLICY.maxRepos, 5);
  assert.equal(SYNC_POLICY.maxCommitsPerRepo, 10);
  assert.equal(SYNC_POLICY.lookbackDays, 30);
  assert.equal(SYNC_POLICY.staleLockMs, 15 * 60 * 1000);
});

test('sync lock permits idle, failed, and stale runs but not a fresh active run', () => {
  const now = new Date('2026-12-27T10:00:00.000Z');
  const filter = createSyncLockFilter('user-1', now);

  assert.equal(filter._id, 'user-1');
  assert.equal(filter.$or.length, 3);
  assert.deepEqual(filter.$or[0], { syncStatus: { $ne: 'syncing' } });
  assert.deepEqual(filter.$or[1], {
    syncStartedAt: { $lt: new Date('2026-12-27T09:45:00.000Z') },
  });
  assert.deepEqual(filter.$or[2], { syncStartedAt: null });
});
