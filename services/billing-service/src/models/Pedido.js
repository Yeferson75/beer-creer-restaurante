import mongoose from 'mongoose';
const schema = new mongoose.Schema({ numeroMesa: Number, sesionMesa: String, items: [{ nombre: String, precio: Number, cantidad: Number }], total: Number, estado: String, estadoPago: String, tiempoEstimadoMinutos: Number, propina: Number, comprobanteId: mongoose.Schema.Types.ObjectId }, { collection: 'pedidos' });
export default mongoose.model('PedidoBilling', schema);
