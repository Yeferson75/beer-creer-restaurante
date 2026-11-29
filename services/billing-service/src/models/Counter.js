import mongoose from 'mongoose';
const schema = new mongoose.Schema({ _id: String, sequence: { type: Number, default: 0 } }, { collection: 'billing_counters' });
export default mongoose.model('BillingCounter', schema);
