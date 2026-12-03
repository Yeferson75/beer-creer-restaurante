import mongoose from 'mongoose';
const schema = new mongoose.Schema({ nombre: String, precio: Number, tiempoPreparacion: Number, disponible: Boolean, stock: { type: Number, default: 0, min: 0 } }, { collection: 'platos' });
export default mongoose.model('OrderMenuItem', schema);
