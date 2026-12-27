import express from 'express';
import { protect } from '../middleware/auth.middleware.js';
import { syncAllForUser } from '../services/githubService.js';
import Commit from '../models/Commit.model.js';
import Repo from '../models/Repo.model.js';
import User from '../models/User.model.js';
import { catchAsync } from '../utils/catchAsync.js';

const router = express.Router();
const STALE_SYNC_MS = 15 * 60 * 1000;

router.post('/sync', protect, catchAsync(async (req, res) => {
  // One database-backed lock prevents duplicate requests from starting parallel syncs.
  void syncAllForUser(req.user).catch((error) => {
    console.error('[Sync] Background sync failed:', error.message);
  });

  res.status(202).json({
    success: true,
    message: 'Synchronization requested. Check sync status for progress.',
  });
}));

router.get('/sync-status', protect, catchAsync(async (req, res) => {
  const user = await User.findById(req.user._id)
    .select('syncStatus syncStartedAt lastSyncedAt')
    .lean();

  if (!user) {
    return res.status(404).json({ success: false, message: 'User not found.' });
  }

  const isStale = user.syncStatus === 'syncing' &&
    (!user.syncStartedAt || Date.now() - new Date(user.syncStartedAt).getTime() > STALE_SYNC_MS);

  if (isStale) {
    const cleared = await User.updateOne(
      {
        _id: req.user._id,
        syncStatus: 'syncing',
        syncStartedAt: user.syncStartedAt || null,
      },
      { $set: { syncStatus: 'error', syncStartedAt: null } },
    );
    if (cleared.modifiedCount) {
      user.syncStatus = 'error';
      user.syncStartedAt = null;
    } else {
      const latest = await User.findById(req.user._id).select('syncStatus syncStartedAt').lean();
      user.syncStatus = latest?.syncStatus || 'error';
      user.syncStartedAt = latest?.syncStartedAt || null;
    }
  }

  res.status(200).json({
    success: true,
    data: {
      syncStatus: user.syncStatus,
      syncStartedAt: user.syncStartedAt,
      lastSyncedAt: user.lastSyncedAt || null,
    },
  });
}));

router.get('/stats', protect, catchAsync(async (req, res) => {
  const userId = req.user._id;
  const globalCount = await Commit.countDocuments({ userId });

  const advancedStats = await Commit.aggregate([
    { $match: { userId } },
    { $sort: { timestamp: -1 } },
    { $limit: 100 },
    {
      $group: {
        _id: null,
        avgSentiment: { $avg: '$sentimentScore' },
        avgBurnout: { $avg: '$burnoutIndex' },
        sampleSize: { $sum: 1 },
        avgAdditions: { $avg: '$additions' },
        avgDeletions: { $avg: '$deletions' },
        avgFilesChanged: { $avg: '$filesChanged' },
        moodTags: { $push: '$moodTag' },
        sentimentStdDev: { $stdDevPop: '$sentimentScore' },
        messages: { $push: '$message' },
      },
    },
  ]);

  const stats = advancedStats[0] || {
    avgSentiment: 50,
    avgBurnout: 0,
    sampleSize: 0,
    avgAdditions: 0,
    avgDeletions: 0,
    avgFilesChanged: 0,
    moodTags: [],
    sentimentStdDev: 0,
    messages: [],
  };

  const totalWords = stats.messages.reduce(
    (total, message) => total + (message?.trim() ? message.trim().split(/\s+/).length : 0),
    0,
  );
  const linguisticPrecision = stats.sampleSize ? Math.round(totalWords / stats.sampleSize) : 0;
  const rawLoad = ((stats.avgAdditions || 0) + (stats.avgDeletions || 0)) / 10 +
    ((stats.avgFilesChanged || 0) * 5);
  const cognitiveLoad = Math.min(Math.round(rawLoad), 100);
  const signalStability = Math.max(Math.round(100 - (stats.sentimentStdDev || 0)), 0);

  const [chartData, heatmapData, starRepo, peakDayAgg, lateNight, repoList, recentCommits] = await Promise.all([
    Commit.aggregate([
      { $match: { userId } },
      {
        $group: {
          _id: { $dayOfWeek: '$timestamp' },
          score: { $avg: '$sentimentScore' },
          load: { $avg: { $add: ['$additions', '$deletions'] } },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Commit.aggregate([
      { $match: { userId, timestamp: { $gte: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$timestamp' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Commit.aggregate([
      { $match: { userId } },
      { $group: { _id: '$repoId', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 1 },
      { $lookup: { from: 'repos', localField: '_id', foreignField: '_id', as: 'repo' } },
      { $unwind: { path: '$repo', preserveNullAndEmptyArrays: true } },
    ]),
    Commit.aggregate([
      { $match: { userId } },
      { $group: { _id: { $dayOfWeek: '$timestamp' }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 1 },
    ]),
    Commit.countDocuments({ userId, $expr: { $gte: [{ $hour: '$timestamp' }, 22] } }),
    Repo.aggregate([
      { $match: { userId } },
      {
        $lookup: {
          from: 'commits',
          let: { currentRepoId: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$repoId', '$$currentRepoId'] } } },
            { $group: { _id: null, count: { $sum: 1 }, lastActivity: { $max: '$timestamp' } } },
          ],
          as: 'activity',
        },
      },
      {
        $addFields: {
          commitCount: { $ifNull: [{ $arrayElemAt: ['$activity.count', 0] }, 0] },
          lastActivity: { $ifNull: [{ $arrayElemAt: ['$activity.lastActivity', 0] }, '$updatedAt'] },
        },
      },
      { $project: { activity: 0 } },
      { $sort: { name: 1 } },
    ]),
    Commit.find({ userId })
      .sort({ timestamp: -1 })
      .limit(5)
      .populate('repoId', 'name')
      .lean(),
  ]);

  const days = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const formattedChart = chartData.map((day) => ({
    name: days[day._id - 1],
    score: Math.round(day.score || 0),
    load: Math.round((day.load || 0) / 10),
  }));

  const moodCounts = stats.moodTags.reduce((counts, mood) => {
    if (mood) counts[mood] = (counts[mood] || 0) + 1;
    return counts;
  }, {});
  const topMood = Object.keys(moodCounts).sort((a, b) => moodCounts[b] - moodCounts[a])[0] || 'Unknown';
  const resonance = stats.sampleSize
    ? Math.round(((moodCounts[topMood] || 0) / stats.sampleSize) * 100)
    : 0;
  const fullDays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  res.status(200).json({
    success: true,
    data: {
      metrics: {
        totalCommits: globalCount,
        repoCount: repoList.length,
        emotionalResonance: `${resonance}%`,
        avgSentiment: Math.round(stats.avgSentiment || 0),
        avgBurnout: Math.round(stats.avgBurnout || 0),
        topMood,
        starRepo: starRepo[0]?.repo?.name || 'Silent_System',
        peakDay: peakDayAgg[0] ? fullDays[peakDayAgg[0]._id - 1] : 'N/A',
        lateNightCommits: lateNight,
        cognitiveLoad: `${cognitiveLoad}%`,
        signalStability: `${signalStability}%`,
        linguisticPrecision: `${linguisticPrecision} wpc`,
        executiveDirective: req.user.executiveDirective || 'Maintain a sustainable engineering pace.',
      },
      repoList,
      recentCommits: recentCommits.map((commit) => ({
        ...commit,
        aiSummary: commit.aiSummary || 'Signal parsed.',
        aiRecommendation: commit.aiRecommendation || 'Maintain tempo.',
      })),
      heatmapData,
      chartData: formattedChart.length ? formattedChart : [
        { name: 'M', score: 50, load: 20 },
        { name: 'T', score: 50, load: 20 },
        { name: 'W', score: 50, load: 20 },
      ],
      syncStatus: req.user.syncStatus,
      lastSyncedAt: req.user.lastSyncedAt || null,
    },
  });
}));

router.post('/reset', protect, catchAsync(async (req, res) => {
  const userId = req.user._id;
  const resetLock = await User.findOneAndUpdate(
    { _id: userId, syncStatus: { $ne: 'syncing' } },
    { $set: { syncStatus: 'syncing', syncStartedAt: new Date() } },
    { new: true },
  );

  if (!resetLock) {
    return res.status(409).json({
      success: false,
      message: 'Cannot reset telemetry while synchronization is running.',
    });
  }

  try {
    await Promise.all([
      Commit.deleteMany({ userId }),
      Repo.deleteMany({ userId }),
    ]);
    await User.findByIdAndUpdate(userId, {
      $set: { syncStatus: 'idle', syncStartedAt: null, lastSyncedAt: null },
    });
  } catch (error) {
    await User.findByIdAndUpdate(userId, {
      $set: { syncStatus: 'error', syncStartedAt: null },
    });
    throw error;
  }

  res.status(200).json({
    success: true,
    message: 'Telemetry data has been reset.',
  });
}));

export default router;
