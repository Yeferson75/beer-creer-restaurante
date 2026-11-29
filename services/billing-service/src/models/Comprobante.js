import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  serie: { type: String, required: true, unique: true }, numeroMesa: Number, pedidoIds: [{ type: mongoose.Schema.Types.ObjectId }],
  metodoPago: { type: String, enum: ['yape', 'tarjeta', 'efectivo'], required: true },
  tipoDocumento: { type: String, enum: ['boleta', 'factura'], required: true },
  documento: { dni: String, nombre: String, ruc: String, razonSocial: String, direccionFiscal: String },
  items: [{ nombre: String, cantidad: Number, precio: Number, total: Number }],
  subtotal: Number, igv: Number, propina: Number, total: Number, codigoOperacion: String,
  moneda: { type: String, default: 'PEN' }, estado: { type: String, default: 'emitido' }, fecha: { type: Date, default: Date.now }
}, { timestamps: true });
export default mongoose.model('Comprobante', schema);
