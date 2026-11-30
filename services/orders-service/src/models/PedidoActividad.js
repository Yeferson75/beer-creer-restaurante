import mongoose from 'mongoose';

const actividadSchema = new mongoose.Schema({
  pedidoId: { type: String, required: true, index: true },
  numeroMesa: { type: Number, required: true, index: true },
  accion: { type: String, required: true },
  actor: { type: String, required: true },
  rol: String,
  items: [{ nombre: String, cantidad: Number }],
  total: Number,
  estado: String,
  estadoPago: String,
  fecha: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

export default mongoose.model('PedidoActividad', actividadSchema);
