import '../../common/env.js';
import mongoose from 'mongoose';
import { seedInitialMenu } from './seed-runner.js';
await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/restaurante_db');
await seedInitialMenu();
await mongoose.disconnect();
