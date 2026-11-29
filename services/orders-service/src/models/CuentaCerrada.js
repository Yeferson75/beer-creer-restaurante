import mongoose from 'mongoose';
const schema = new mongoose.Schema({ numeroMesa: { type: Number, unique: true }, cerradaAt: { type: Date, default: Date.now } }, { collection: 'cuentas_cerradas' });
export default mongoose.model('CuentaCerrada', schema);
