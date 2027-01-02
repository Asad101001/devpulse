import mongoose from 'mongoose';

const { Schema } = mongoose;

const CommitSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  repoId: { type: Schema.Types.ObjectId, ref: 'Repo', required: true },
  sha: { type: String, required: true },
  message: { type: String, required: true },
  timestamp: { type: Date, required: true },
  additions: { type: Number, default: 0 },
  deletions: { type: Number, default: 0 },
  filesChanged: { type: Number, default: 0 },
  isAfterHours: { type: Boolean, default: false },
  sentimentScore: { type: Number, min: 0, max: 100, default: 50 },
  burnoutIndex: { type: Number, min: 0, max: 100, default: 0 },
  moodTag: String,
  aiSummary: String,
  aiRecommendation: String,
  analysisStatus: { type: String, enum: ['complete', 'degraded'], default: 'complete' },
}, { timestamps: true });

CommitSchema.index({ userId: 1, sha: 1 }, { unique: true });
CommitSchema.index({ userId: 1, timestamp: -1 });
CommitSchema.index({ repoId: 1 });

export default mongoose.model('Commit', CommitSchema);
