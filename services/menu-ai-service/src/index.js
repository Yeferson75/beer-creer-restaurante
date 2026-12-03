import '../../common/env.js';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { randomInt, timingSafeEqual } from 'node:crypto';
import Plato from './models/Plato.js';
import { seedInitialMenu } from './seed-runner.js';
import { connectDatabase } from '../../common/database.js';
import { greetingResponse, recommend } from './recommender.js';
import { issueStaffSession, requireStaff, revokeStaffSession } from '../../common/staff-auth.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.get('/health', (_req, res) => res.json({ ok: true, servicio: 'menu-ai-service' }));
const devAdminPin = process.env.NODE_ENV === 'production' ? '' : (process.env.DEV_ADMIN_PIN?.trim() || String(randomInt(100000, 1000000)));
if (!process.env.ADMIN_PIN?.trim() && process.env.NODE_ENV !== 'production') console.warn(`[personal] PIN de desarrollo temporal para administrador: ${devAdminPin}`);
const staffPinEntries = [
  { role: 'admin', displayName: 'Administrador', pin: process.env.ADMIN_PIN?.trim() || devAdminPin },
  { role: 'manager', displayName: 'Gerencia', pin: process.env.MANAGER_PIN?.trim() },
  { role: 'waiter', displayName: 'Mozo', pin: process.env.WAITER_PIN?.trim() },
  { role: 'kitchen', displayName: 'Cocina / barra', pin: process.env.KITCHEN_PIN?.trim() },
  { role: 'cashier', displayName: 'Caja', pin: process.env.CASHIER_PIN?.trim() }
].filter(entry => entry.pin);
const matchStaffPin = pin => staffPinEntries.find(entry => {
  const received = Buffer.from(String(pin || ''));
  const expected = Buffer.from(entry.pin);
  return received.length === expected.length && timingSafeEqual(received, expected);
});
const listField = value => Array.isArray(value) ? value.map(String).map(x => x.trim()).filter(Boolean) : typeof value === 'string' ? value.split(',').map(x => x.trim()).filter(Boolean) : [];
const booleanField = value => value === true || value === 'true' || value === 1 || value === '1';
const serializeDish = dish => {
  const value = typeof dish?.toObject === 'function' ? dish.toObject() : dish;
  return { ...value, stock: Number(value?.stock ?? 0) };
};
const adminDishFields = ['nombre', 'descripcion', 'categoria', 'precio', 'imagen', 'ingredientes', 'etiquetas', 'tiempoPreparacion', 'opciones', 'esMenuDelDia', 'disponible', 'stock'];
const pickDishFields = body => {
  const dish = {};
  for (const field of adminDishFields) if (body?.[field] !== undefined) dish[field] = body[field];
  if (dish.nombre !== undefined) dish.nombre = String(dish.nombre).trim();
  if (dish.descripcion !== undefined) dish.descripcion = String(dish.descripcion).trim();
  if (dish.imagen !== undefined) dish.imagen = String(dish.imagen).trim();
  if (dish.precio !== undefined) dish.precio = Number(dish.precio);
  if (dish.tiempoPreparacion !== undefined) dish.tiempoPreparacion = Number(dish.tiempoPreparacion);
  if (dish.stock !== undefined) dish.stock = Number(dish.stock ?? 0);
  if (dish.ingredientes !== undefined) dish.ingredientes = listField(dish.ingredientes);
  if (dish.etiquetas !== undefined) dish.etiquetas = listField(dish.etiquetas);
  if (dish.esMenuDelDia !== undefined) dish.esMenuDelDia = booleanField(dish.esMenuDelDia);
  if (dish.disponible !== undefined) dish.disponible = booleanField(dish.disponible);
  return dish;
};
const adminOnlyStock = (req, res, next) => {
  if (req.staff?.role !== 'admin' && req.body?.stock !== undefined) return res.status(403).json({ error: 'Solo el administrador puede modificar el stock.' });
  return next();
};
app.post('/api/platos/admin/login', (req, res) => {
  const staff = matchStaffPin(req.body?.pin);
  if (!staff) return res.status(401).json({ error: 'PIN de personal inválido.' });
  return issueStaffSession(staff)
    .then(session => res.json({ ok: true, token: session.token, role: session.role, displayName: session.displayName, expiresAt: session.expiresAt }))
    .catch(error => res.status(500).json({ error: 'No se pudo iniciar la sesión de personal.' }));
});
app.post('/api/platos/admin/logout', requireStaff(), async (req, res) => {
  try { await revokeStaffSession(req.staff.sessionId); return res.json({ ok: true }); }
  catch { return res.status(500).json({ error: 'No se pudo cerrar la sesión.' }); }
});
app.get('/api/platos/admin', requireStaff('admin', 'manager'), async (_req, res) => {
  try { return res.json((await Plato.find({}).sort({ categoria: 1, nombre: 1 })).map(serializeDish)); }
  catch (error) { return res.status(500).json({ error: 'No se pudo cargar el menú administrativo.' }); }
});
app.get('/api/platos', async (req, res, next) => {
  try {
    const filter = { disponible: { $ne: false } };
    if (req.query.categoria && req.query.categoria !== 'Todos') filter.categoria = req.query.categoria;
    if (req.query.q) filter.$or = [{ nombre: new RegExp(req.query.q, 'i') }, { descripcion: new RegExp(req.query.q, 'i') }, { ingredientes: new RegExp(req.query.q, 'i') }];
    res.json((await Plato.find(filter).sort({ categoria: 1, nombre: 1 })).map(serializeDish));
  } catch (error) { next(error); }
});
app.post('/api/platos', requireStaff('admin', 'manager'), adminOnlyStock, async (req, res) => {
  try { return res.status(201).json(serializeDish(await Plato.create(pickDishFields(req.body)))); }
  catch (error) { return res.status(error.name === 'ValidationError' ? 400 : error.code === 11000 ? 409 : 500).json({ error: error.name === 'ValidationError' ? error.message : error.code === 11000 ? 'Ya existe un plato con ese nombre normalizado.' : 'No se pudo crear el plato.' }); }
});
app.patch('/api/platos/:id', requireStaff('admin', 'manager'), adminOnlyStock, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Identificador de plato inválido.' });
  try {
    const dish = await Plato.findByIdAndUpdate(req.params.id, { $set: pickDishFields(req.body) }, { new: true, runValidators: true });
    if (!dish) return res.status(404).json({ error: 'No se encontró el plato.' });
    return res.json(serializeDish(dish));
  } catch (error) { return res.status(error.name === 'ValidationError' ? 400 : 500).json({ error: error.name === 'ValidationError' ? error.message : 'No se pudo actualizar el plato.' }); }
});
app.delete('/api/platos/:id', requireStaff('admin', 'manager'), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Identificador de plato inválido.' });
  try {
    const dish = await Plato.findByIdAndDelete(req.params.id);
    if (!dish) return res.status(404).json({ error: 'No se encontró el plato.' });
    return res.json({ ok: true, id: String(dish._id) });
  } catch { return res.status(500).json({ error: 'No se pudo eliminar el plato.' }); }
});
app.post('/api/asistente', async (req, res) => {
  try {
    const mensajeUsuario = String(req.body?.mensaje || '').trim();
    const history = Array.isArray(req.body?.historial)
      ? req.body.historial.filter(item => item && typeof item === 'object').slice(-8).map(item => ({
        role: item.role === 'assistant' ? 'assistant' : 'user',
        text: String(item.text || '').slice(0, 500),
        recommendedIds: Array.isArray(item.recommendedIds) ? item.recommendedIds.map(String).slice(0, 8) : []
      })).filter(item => item.text)
      : [];
    const greeting = greetingResponse(mensajeUsuario);
    if (greeting) return res.status(200).json({ mensaje: greeting, platoRecomendado: null, recomendaciones: [], alternativas: [] });
    const catalog = await Plato.find({}).sort({ categoria: 1, nombre: 1 });
    const uniqueCatalog = [...new Map(catalog.filter(item => item.nombre).map(item => [
      String(item.nombre).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' '), item
    ])).values()];
    if (!mensajeUsuario) return res.status(200).json({ mensaje: 'Cuéntame qué te provoca y buscaré opciones en nuestra carta.', platoRecomendado: null, recomendaciones: [], alternativas: [] });
    const result = await recommend(uniqueCatalog, mensajeUsuario, history);
    return res.status(200).json({
      mensaje: String(result?.mensaje || 'Encontré estas opciones en nuestra carta.'),
      platoRecomendado: result?.platoRecomendado || null,
      recomendaciones: Array.isArray(result?.recomendaciones) ? result.recomendaciones : [],
      alternativas: Array.isArray(result?.recomendaciones) ? result.recomendaciones.slice(1) : []
    });
  } catch (error) {
    console.error('Asistente: se aplicará respuesta de respaldo:', error.message);
    return res.status(200).json({ mensaje: 'Ahora mismo no pude completar el análisis. Inténtalo otra vez y revisaré la carta contigo.', platoRecomendado: null, recomendaciones: [], alternativas: [] });
  }
});
app.use((error, req, res, _next) => {
  if (req.path === '/api/asistente') {
    console.error('Asistente: petición inválida, se devuelve JSON estable:', error.message);
    return res.status(200).json({ mensaje: 'No pude leer esa consulta. Vuelve a escribir qué te provoca y te recomiendo algo de la carta.', platoRecomendado: null, recomendaciones: [], alternativas: [] });
  }
  console.error(error);
  return res.status(500).json({ error: 'Ocurrió un error en el servicio de menú.' });
});

await connectDatabase();
await seedInitialMenu();
await Plato.updateMany({ stock: { $exists: false } }, { $set: { stock: 40 } });
const port = process.env.MENU_PORT || 4001;
app.listen(port, () => console.log(`Menu + AI en http://localhost:${port}`));
