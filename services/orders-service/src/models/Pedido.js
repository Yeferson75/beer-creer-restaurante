import mongoose from 'mongoose';

const pedidoSchema = new mongoose.Schema({
  numeroMesa: { type: Number, required: true, index: true },
  sesionMesa: { type: String, index: true },
  stockReservado: { type: Boolean, default: false },
  items: [{ platoId: { type: mongoose.Schema.Types.ObjectId, ref: 'Plato' }, nombre: String, precio: Number, cantidad: { type: Number, default: 1 }, extras: [String], nota: String }],
  total: { type: Number, required: true },
  tiempoEstimadoMinutos: { type: Number, default: 15 },
  estado: { type: String, enum: ['pendiente_pago', 'recibido', 'en_preparacion', 'listo', 'entregado', 'cancelado'], default: 'recibido' },
  estadoPago: { type: String, enum: ['pendiente', 'pagado'], default: 'pendiente' },
  stockReservado: { type: Boolean, default: false },
  mesaLiberada: { type: Boolean, default: false },
  comprobanteId: mongoose.Schema.Types.ObjectId,
  fecha: { type: Date, default: Date.now }
}, { timestamps: true });

export default mongoose.model('Pedido', pedidoSchema);
