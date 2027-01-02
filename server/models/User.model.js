import mongoose from 'mongoose';

const { Schema } = mongoose;

const UserSchema = new Schema({
  githubId: { type: String, required: true, unique: true },
  username: { type: String, required: true },
  displayName: String,
  avatarUrl: String,
  email: String,
  githubAccessToken: { type: String, select: false },
  lastSyncedAt: Date,
  syncStartedAt: { type: Date, default: null },
  executiveDirective: { type: String, default: 'Maintain a sustainable engineering pace.' },
  syncStatus: { type: String, enum: ['idle', 'syncing', 'error'], default: 'idle' },
  lastReportAt: Date,
}, { timestamps: true });

export default mongoose.model('User', UserSchema);
