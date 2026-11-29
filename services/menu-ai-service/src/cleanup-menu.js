import '../../common/env.js';
import mongoose from 'mongoose';
import { connectDatabase } from '../../common/database.js';
import Plato from './models/Plato.js';
import { dishes, normalizeDishName } from './seed-data.js';

const validCategories = ['Cervezas', 'Piqueos', 'Fondos', 'Bebidas', 'Postres', 'Combos'];
const knownByName = new Map(dishes.map(dish => [normalizeDishName(dish.nombre), dish]));

function categoryFor(item) {
  const known = knownByName.get(normalizeDishName(item.nombre));
  if (known) return known.categoria;
  const name = normalizeDishName(item.nombre);
  if (name === 'hamburguesa criolla' || name.includes('hamburguesa')) return 'Fondos';
  if (name === 'causa limeña' || name === 'causa limena' || name.startsWith('ceviche')) return 'Piqueos';
  const category = String(item.categoria || '').trim().toLowerCase();
  if (category === 'entradas' || category === 'entrada' || category === 'snacks') return 'Piqueos';
  const byCategory = validCategories.find(value => value.toLowerCase() === category);
  if (byCategory) return byCategory;
  const text = `${item.nombre || ''} ${item.descripcion || ''} ${(item.ingredientes || []).join(' ')}`.toLowerCase();
  if (/cerveza|ipa|lager|ale|stout|pilsen|birra|malta/.test(text)) return 'Cervezas';
  if (/postre|brownie|helado|torta|suspiro|cheesecake|dulce|pie |pastel/.test(text)) return 'Postres';
  if (/agua|limonada|jugo|gaseosa|chicha|refresco|bebida|café|cafe|infusión|infusion/.test(text)) return 'Bebidas';
  if (/combo|promoción|promocion|para compartir|tabla/.test(text)) return 'Combos';
  if (/entrada|piqueo|alita|tequeño|tequeno|causa|ceviche|papas|snack|empanada/.test(text)) return 'Piqueos';
  return 'Fondos';
}

function completeness(doc) {
  return ['descripcion', 'ingredientes', 'precio', 'imagen', 'etiquetas', 'tiempoPreparacion', 'opciones'].reduce((score, key) => score + (doc[key] !== undefined && doc[key] !== null && doc[key] !== '' ? 1 : 0), 0);
}

await connectDatabase();
const collection = Plato.collection;
const documents = await collection.find({}).toArray();
const groups = new Map();
for (const doc of documents) {
  const key = normalizeDishName(doc.nombre);
  if (!key) continue;
  const group = groups.get(key) || [];
  group.push(doc);
  groups.set(key, group);
}

let removed = 0;
for (const [key, group] of groups) {
  group.sort((a, b) => completeness(b) - completeness(a) || new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
  const canonical = group[0];
  const duplicateIds = group.slice(1).map(doc => doc._id);
  if (duplicateIds.length) {
    const result = await collection.deleteMany({ _id: { $in: duplicateIds } });
    removed += result.deletedCount;
  }

  const seeded = knownByName.get(key) || {};
  const nombre = canonical.nombre || seeded.nombre;
  const categoria = categoryFor({ ...canonical, ...seeded, nombre });
  const imagen = seeded.imagen || (String(canonical.imagen || '').startsWith('http') ? canonical.imagen : '');
  if (!imagen) throw new Error(`Falta una fotografía real asignada para: ${nombre}`);
  const merged = { ...seeded, ...canonical, nombre, nombreNormalizado: key, categoria, imagen };
  if (!Number.isFinite(Number(merged.precio))) merged.precio = 0;
  if (!merged.descripcion) merged.descripcion = `${nombre}, preparado al estilo de Beer & Creer.`;
  if (!Number.isFinite(Number(merged.tiempoPreparacion))) merged.tiempoPreparacion = 15;
  if (!Array.isArray(merged.ingredientes)) merged.ingredientes = [];
  if (!Array.isArray(merged.etiquetas)) merged.etiquetas = [];
  if (!Array.isArray(merged.opciones)) merged.opciones = [];
  const { _id, __v, createdAt, updatedAt, ...fields } = merged;
  await collection.updateOne({ _id: canonical._id }, { $set: fields });
}

await collection.createIndex({ nombreNormalizado: 1 }, {
  unique: true,
  partialFilterExpression: { nombreNormalizado: { $type: 'string' } },
  name: 'nombre_normalizado_unique'
});

const finalDocs = await collection.find({}).toArray();
const counts = Object.fromEntries(validCategories.map(category => [category, 0]));
for (const doc of finalDocs) counts[doc.categoria] = (counts[doc.categoria] || 0) + 1;
const missingImages = finalDocs.filter(doc => !doc.imagen || !String(doc.imagen).trim());
const duplicateNames = await collection.aggregate([
  { $group: { _id: '$nombreNormalizado', count: { $sum: 1 } } },
  { $match: { count: { $gt: 1 } } },
  { $count: 'duplicates' }
]).toArray();
console.log(JSON.stringify({
  base: mongoose.connection.name,
  total: finalDocs.length,
  eliminadosDuplicados: removed,
  categorias: counts,
  categoriasAdicionales: finalDocs.filter(doc => !validCategories.includes(doc.categoria)).map(doc => ({ nombre: doc.nombre, categoria: doc.categoria })),
  sinImagen: missingImages.length,
  imagenesFotograficas: finalDocs.filter(doc => /^https?:\/\//i.test(doc.imagen || '')).length,
  duplicadosRestantes: duplicateNames[0]?.duplicates || 0
}, null, 2));
await mongoose.disconnect();
