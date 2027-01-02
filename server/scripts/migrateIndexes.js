import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import Commit from '../models/Commit.model.js';
import Repo from '../models/Repo.model.js';
import User from '../models/User.model.js';
import { encryptToken } from '../utils/tokenCrypto.js';

dotenv.config({ path: join(dirname(fileURLToPath(import.meta.url)), '../.env') });

async function dropLegacyUniqueIndex(collection, field) {
  const indexes = await collection.indexes();
  const legacy = indexes.find((index) =>
    index.unique &&
    Object.keys(index.key || {}).length === 1 &&
    index.key[field] === 1
  );
  if (legacy) {
    await collection.dropIndex(legacy.name);
    console.log(`Dropped legacy global unique index: ${legacy.name}`);
  }
}

async function migrate() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required.');
  await mongoose.connect(process.env.MONGO_URI);

  // The old schema used globally unique GitHub IDs/SHAs. Scope uniqueness to each account.
  await dropLegacyUniqueIndex(Commit.collection, 'sha');
  await dropLegacyUniqueIndex(Repo.collection, 'githubRepoId');

  await Commit.collection.createIndex({ userId: 1, sha: 1 }, { unique: true });
  await Repo.collection.createIndex({ userId: 1, githubRepoId: 1 }, { unique: true });

  const users = await User.find({ githubAccessToken: { $type: 'string' } })
    .select('+githubAccessToken');
  let encryptedTokens = 0;
  for (const user of users) {
    if (!user.githubAccessToken.startsWith('enc:v1:')) {
      await User.updateOne(
        { _id: user._id },
        { $set: { githubAccessToken: encryptToken(user.githubAccessToken) } },
      );
      encryptedTokens += 1;
    }
  }

  console.log(`DevPulse indexes are ready; encrypted ${encryptedTokens} legacy GitHub token(s).`);
}

migrate()
  .catch((error) => {
    console.error('[Migration] Failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
