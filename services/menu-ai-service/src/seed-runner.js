import Plato from './models/Plato.js';
import { dishes, normalizeDishName } from './seed-data.js';

export async function seedInitialMenu() {
  for (const dish of dishes) {
    const nombreNormalizado = normalizeDishName(dish.nombre);
    const { categoria, imagen, ...insertFields } = dish;
    await Plato.updateOne(
      { nombreNormalizado },
      { $setOnInsert: { ...insertFields, nombreNormalizado }, $set: { categoria, imagen } },
      { upsert: true }
    );
  }
  console.log(`Seed Beer & Creer verificado: ${dishes.length} platos base.`);
}
