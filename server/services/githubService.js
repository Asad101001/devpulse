import { Octokit } from 'octokit';
import Repo from '../models/Repo.model.js';
import Commit from '../models/Commit.model.js';
import User from '../models/User.model.js';
import { analyzeCommitSentiment, generateExecutiveDirective } from './aiService.js';
import { SYNC_POLICY, createSyncLockFilter } from '../utils/syncPolicy.js';
import { decryptToken } from '../utils/tokenCrypto.js';

export const getOctokit = (token) => {
  if (typeof token !== 'string' || !token.trim()) {
    throw new Error('GitHub access token is missing. Reconnect GitHub and try again.');
  }
  return new Octokit({ auth: decryptToken(token.trim()) });
};

export async function syncUserRepos(user) {
  const octokit = getOctokit(user.githubAccessToken);
  const { data: repositories } = await octokit.rest.repos.listForAuthenticatedUser({
    visibility: 'all',
    per_page: SYNC_POLICY.maxRepos,
    sort: 'pushed',
  });

  const synced = [];
  for (const item of repositories) {
    const repo = await Repo.findOneAndUpdate(
      { userId: user._id, githubRepoId: item.id },
      {
        $set: {
          userId: user._id,
          githubRepoId: item.id,
          name: item.name,
          fullName: item.full_name,
          description: item.description || '',
          language: item.language || '',
          isPrivate: Boolean(item.private),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    synced.push(repo);
  }
  return synced;
}

export async function syncRepoCommits(user, repo, octokit = getOctokit(user.githubAccessToken)) {
  const [owner, repoName, extra] = String(repo.fullName || '').split('/');
  if (!owner || !repoName || extra) {
    throw new Error(`Invalid GitHub repository name: ${repo.fullName}`);
  }

  const since = new Date(Date.now() - SYNC_POLICY.lookbackDays * 24 * 60 * 60 * 1000);
  const { data: commits } = await octokit.rest.repos.listCommits({
    owner,
    repo: repoName,
    since: since.toISOString(),
    per_page: SYNC_POLICY.maxCommitsPerRepo,
  });

  let processed = 0;
  for (const item of commits) {
    const existing = await Commit.findOne({ userId: user._id, sha: item.sha }).lean();
    if (existing && (existing.analysisStatus === 'complete' || (!process.env.GROQ_API_KEY && existing.analysisStatus === 'degraded') || (!existing.analysisStatus && existing.aiRecommendation))) {
      continue;
    }

    const timestamp = new Date(item.commit?.author?.date || item.commit?.committer?.date || Date.now());
    if (Number.isNaN(timestamp.getTime())) continue;

    const analysis = await analyzeCommitSentiment(item.commit?.message || '');
    let detailStats = { additions: 0, deletions: 0, filesChanged: 0 };
    try {
      const { data: detail } = await octokit.rest.repos.getCommit({ owner, repo: repoName, ref: item.sha });
      detailStats = {
        additions: Number(detail.stats?.additions) || 0,
        deletions: Number(detail.stats?.deletions) || 0,
        filesChanged: Array.isArray(detail.files) ? detail.files.length : 0,
      };
    } catch (error) {
      console.warn(`[Sync] Commit detail unavailable for ${item.sha}: ${error.message}`);
    }

    await Commit.findOneAndUpdate(
      { userId: user._id, sha: item.sha },
      {
        $set: {
          userId: user._id,
          repoId: repo._id,
          sha: item.sha,
          message: String(item.commit?.message || '').slice(0, 5000),
          timestamp,
          isAfterHours: timestamp.getUTCHours() >= 22 || timestamp.getUTCHours() < 6,
          sentimentScore: analysis.score,
          burnoutIndex: analysis.burnout,
          moodTag: analysis.vibe,
          aiSummary: analysis.briefing,
          aiRecommendation: analysis.recommendation,
          analysisStatus: analysis.degraded ? 'degraded' : 'complete',
          ...detailStats,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    processed += 1;
  }

  const latest = commits[0]?.commit?.author?.date;
  if (latest) await Repo.findByIdAndUpdate(repo._id, { lastCommitAt: new Date(latest) });
  return processed;
}

export async function syncAllForUser(userInput) {
  const userId = userInput?._id;
  if (!userId) throw new Error('A valid user is required to start synchronization.');

  const now = new Date();
  const user = await User.findOneAndUpdate(
    createSyncLockFilter(userId, now),
    { $set: { syncStatus: 'syncing', syncStartedAt: now } },
    { new: true },
  ).select('+githubAccessToken');

  if (!user) return { success: false, alreadyRunning: true };

  try {
    if (!user.githubAccessToken) {
      throw new Error('GitHub access token is missing. Reconnect GitHub and try again.');
    }

    const repos = await syncUserRepos(user);
    let processedCommits = 0;

    // Deliberately sequential: keep the free 512 MB instance and GitHub API usage bounded.
    for (const repo of repos) {
      processedCommits += await syncRepoCommits(user, repo);
    }

    const directive = await generateExecutiveDirective(
      `Sync completed. Repositories checked: ${repos.length}. New or retried commit analyses: ${processedCommits}.`,
    );

    await User.updateOne(
      { _id: userId },
      {
        $set: {
          syncStatus: 'idle',
          syncStartedAt: null,
          lastSyncedAt: new Date(),
          executiveDirective: directive,
        },
      },
    );

    return { success: true, repositories: repos.length, processedCommits };
  } catch (error) {
    await User.updateOne(
      { _id: userId },
      { $set: { syncStatus: 'error', syncStartedAt: null } },
    );
    console.error(`[Sync] User ${userId} failed:`, error.message);
    throw error;
  }
}
