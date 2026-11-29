import mongoose from 'mongoose';
const schema = new mongoose.Schema({ nombre: String, precio: Number, tiempoPreparacion: Number, disponible: Boolean }, { collection: 'platos' });
export default mongoose.model('OrderMenuItem', schema);
