import mongoose from 'mongoose';

const { Schema } = mongoose;

const RepoSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  githubRepoId: { type: Number, required: true },
  name: { type: String, required: true },
  fullName: { type: String, required: true },
  description: String,
  language: String,
  isPrivate: { type: Boolean, default: false },
  lastCommitAt: Date,
}, { timestamps: true });

RepoSchema.index({ userId: 1 });
RepoSchema.index({ userId: 1, githubRepoId: 1 }, { unique: true });

export default mongoose.model('Repo', RepoSchema);
