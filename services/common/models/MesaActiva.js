import mongoose from 'mongoose';

const mesaActivaSchema = new mongoose.Schema({
  numeroMesa: { type: Number, required: true, unique: true, index: true },
  sesion: { type: String, required: true },
  ocupadaDesde: { type: Date, default: Date.now }
}, { timestamps: true, collection: 'mesas_activas' });

export default mongoose.models.MesaActiva || mongoose.model('MesaActiva', mesaActivaSchema);
