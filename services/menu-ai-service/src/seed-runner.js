import Plato from './models/Plato.js';
import { dishes, normalizeDishName } from './seed-data.js';

export async function seedInitialMenu() {
  for (const dish of dishes) {
    const nombreNormalizado = normalizeDishName(dish.nombre);
    const { categoria, imagen, ...insertFields } = dish;
    await Plato.updateOne(
      { nombreNormalizado },
      { $setOnInsert: { ...insertFields, nombreNormalizado, stock: 40 }, $set: { categoria, imagen } },
      { upsert: true }
    );
  }
  // Los platos creados antes del control de stock no tienen este campo todavía.
  await Plato.updateMany({ stock: { $exists: false } }, { $set: { stock: 10 } });
  console.log(`Seed Beer & Creer verificado: ${dishes.length} platos base.`);
}
