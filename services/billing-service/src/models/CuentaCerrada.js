import mongoose from 'mongoose';
const schema = new mongoose.Schema({ numeroMesa: { type: Number, unique: true }, cerradaAt: { type: Date, default: Date.now }, comprobanteId: mongoose.Schema.Types.ObjectId }, { collection: 'cuentas_cerradas' });
export default mongoose.model('CuentaCerradaBilling', schema);
