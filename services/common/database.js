import mongoose from 'mongoose';

export async function connectDatabase() {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/restaurante_db';
  await mongoose.connect(uri);
  console.log(`MongoDB conectado (${mongoose.connection.name})`);
}
