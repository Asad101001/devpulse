export const SYNC_POLICY = Object.freeze({
  maxRepos: 5,
  maxCommitsPerRepo: 10,
  lookbackDays: 30,
  staleLockMs: 15 * 60 * 1000,
});

export function createSyncLockFilter(userId, now = new Date()) {
  const staleBefore = new Date(now.getTime() - SYNC_POLICY.staleLockMs);
  return {
    _id: userId,
    $or: [
      { syncStatus: { $ne: 'syncing' } },
      { syncStartedAt: { $lt: staleBefore } },
      { syncStartedAt: null },
    ],
  };
}
