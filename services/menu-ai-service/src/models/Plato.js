import mongoose from 'mongoose';

const platoSchema = new mongoose.Schema({
  nombre: { type: String, required: true },
  nombreNormalizado: { type: String, select: false },
  categoria: { type: String, enum: ['Cervezas', 'Piqueos', 'Entradas', 'Fondos', 'Bebidas', 'Postres', 'Combos'], required: true },
  descripcion: String,
  ingredientes: [String],
  precio: { type: Number, required: true },
  imagen: String,
  etiquetas: [String],
  tiempoPreparacion: { type: Number, default: 15 },
  stock: { type: Number, default: 10, min: 0, validate: { validator: Number.isInteger, message: 'El stock debe ser un entero.' } },
  opciones: [{ nombre: String, valores: [String] }],
  esMenuDelDia: { type: Boolean, default: false },
  disponible: { type: Boolean, default: true },
  stock: { type: Number, min: 0, default: 0, validate: { validator: Number.isInteger, message: 'El stock debe ser un número entero.' } }
}, { timestamps: true, autoIndex: false });

platoSchema.index(
  { nombreNormalizado: 1 },
  { unique: true, partialFilterExpression: { nombreNormalizado: { $type: 'string' } }, name: 'nombre_normalizado_unique' }
);

export default mongoose.model('Plato', platoSchema);
