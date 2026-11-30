import mongoose from 'mongoose';
const schema = new mongoose.Schema({ nombre: String, precio: Number, tiempoPreparacion: Number, stock: { type: Number, default: 10, min: 0 }, disponible: Boolean }, { collection: 'platos' });
export default mongoose.model('OrderMenuItem', schema);
