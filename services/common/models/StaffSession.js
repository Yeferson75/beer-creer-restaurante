import mongoose from 'mongoose';

const staffSessionSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true, select: false },
  role: { type: String, required: true },
  displayName: { type: String, required: true },
  expiresAt: { type: Date, required: true }
}, { timestamps: true });

staffSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.StaffSession || mongoose.model('StaffSession', staffSessionSchema);
