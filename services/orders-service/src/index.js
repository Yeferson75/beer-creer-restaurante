import '../../common/env.js';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import Pedido from './models/Pedido.js';
import PedidoActividad from './models/PedidoActividad.js';
import Plato from './models/Plato.js';
import { connectDatabase } from '../../common/database.js';
import { requireStaff } from '../../common/staff-auth.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.get('/health', (_req, res) => res.json({ ok: true, servicio: 'orders-service' }));
const cobroAlEnviar = () => process.env.COBRO_AL_ENVIAR !== 'false';
const totalMesas = () => Math.max(1, Math.min(100, Number(process.env.TOTAL_MESAS || 12)));
const mesaOcupadaFilter = mesa => ({ numeroMesa: mesa, mesaLiberada: { $ne: true }, estadoPago: { $ne: 'pagado' }, estado: { $ne: 'entregado' } });
app.get('/api/configuracion', (_req, res) => res.json({ cobroAlEnviar: cobroAlEnviar() }));
app.get('/api/pedidos/mesas/status', async (_req, res, next) => {
  try {
    const occupied = new Set((await Pedido.distinct('numeroMesa', { mesaLiberada: { $ne: true }, estadoPago: { $ne: 'pagado' }, estado: { $ne: 'entregado' } })).map(Number));
    const mesas = Array.from({ length: totalMesas() }, (_, index) => {
      const numeroMesa = index + 1;
      return { numeroMesa, ocupada: occupied.has(numeroMesa) };
    });
    return res.json({ mesas, ocupadas: mesas.filter(mesa => mesa.ocupada).map(mesa => mesa.numeroMesa), libres: mesas.filter(mesa => !mesa.ocupada).map(mesa => mesa.numeroMesa) });
  } catch (error) { return next(error); }
});
const recordActivity = activity => PedidoActividad.create(activity).catch(error => console.error('No se pudo registrar actividad del pedido:', error.message));
const activitySnapshot = pedido => ({ pedidoId: String(pedido._id), numeroMesa: pedido.numeroMesa, items: (pedido.items || []).map(item => ({ nombre: item.nombre, cantidad: item.cantidad })), total: pedido.total, estado: pedido.estado, estadoPago: pedido.estadoPago });
const quantityMap = items => {
  const quantities = new Map();
  for (const item of items || []) {
    const id = String(item.platoId);
    quantities.set(id, (quantities.get(id) || 0) + Number(item.cantidad || 0));
  }
  return quantities;
};
const stockError = (dish, requested) => {
  if (!dish || dish.disponible === false) return Object.assign(new Error('El plato solicitado ya no está disponible.'), { status: 400 });
  return Object.assign(new Error(`Stock insuficiente para "${dish.nombre}". Quedan ${Math.max(0, Number(dish.stock || 0))} unidad(es) y solicitaste ${requested}.`), { status: 409 });
};
async function adjustStock(previousItems, nextItems) {
  const previous = quantityMap(previousItems);
  const next = quantityMap(nextItems);
  const ids = new Set([...previous.keys(), ...next.keys()]);
  const changes = [];
  try {
    for (const id of ids) {
      const delta = (previous.get(id) || 0) - (next.get(id) || 0);
      if (!delta) continue;
      let dish;
      if (delta > 0) {
        dish = await Plato.findOneAndUpdate({ _id: id }, { $inc: { stock: delta } }, { new: true });
      } else {
        const requested = -delta;
        dish = await Plato.findOneAndUpdate({ _id: id, disponible: true, stock: { $gte: requested } }, { $inc: { stock: -requested } }, { new: true });
        if (!dish) dish = await Plato.findById(id).select('nombre stock disponible');
        if (!dish || dish.disponible === false || Number(dish.stock || 0) < requested) throw stockError(dish, requested);
      }
      changes.push({ id, delta });
    }
  } catch (error) {
    await Promise.all(changes.map(change => Plato.updateOne({ _id: change.id }, { $inc: { stock: -change.delta } })));
    throw error;
  }
}
async function priceAndPrepare(items) {
  if (!Array.isArray(items) || !items.length || items.length > 30) throw Object.assign(new Error('El pedido debe incluir entre 1 y 30 platos.'), { status: 400 });
  const normalized = items.map(i => {
    if (!mongoose.isValidObjectId(i.platoId) || !Number.isInteger(Number(i.cantidad)) || Number(i.cantidad) < 1 || Number(i.cantidad) > 20) throw Object.assign(new Error('Hay un plato o cantidad inválida.'), { status: 400 });
    return { ...i, cantidad: Number(i.cantidad) };
  });
  const dishes = await Plato.find({ _id: { $in: normalized.map(i => i.platoId) }, disponible: true });
  const dishById = new Map(dishes.map(p => [String(p._id), p]));
  if (dishes.length !== new Set(normalized.map(i => String(i.platoId))).size) throw Object.assign(new Error('Uno o más platos ya no están disponibles.'), { status: 400 });
  const cooked = normalized.map(i => { const p = dishById.get(String(i.platoId)); return { platoId: p._id, nombre: p.nombre, precio: p.precio, cantidad: i.cantidad, extras: Array.isArray(i.extras) ? i.extras.map(String).slice(0, 12) : [], nota: String(i.nota || '').slice(0, 300) }; });
  const total = cooked.reduce((s, i) => s + i.precio * i.cantidad, 0);
  const estimated = Math.max(5, Math.min(120, Math.ceil(cooked.reduce((sum, i) => sum + Number(dishById.get(String(i.platoId)).tiempoPreparacion || 15) * i.cantidad, 0) / cooked.length)));
  return { cooked, total, estimated };
}
app.post('/api/pedidos', async (req, res, next) => {
  try {
    const { numeroMesa, items } = req.body;
    const mesa = Number(numeroMesa);
    if (!Number.isInteger(mesa) || mesa < 1 || mesa > 100 || !Array.isArray(items) || !items.length || items.length > 30) return res.status(400).json({ error: 'Indica una mesa entre 1 y 100 y hasta 30 platos.' });
    if (await Pedido.exists(mesaOcupadaFilter(mesa))) return res.status(409).json({ error: 'Esta mesa se encuentra ocupada hasta que finalice su consumo actual.' });
    const { cooked, total, estimated } = await priceAndPrepare(items);
    const pendingPayment = cobroAlEnviar();
    await adjustStock([], cooked);
    let pedido;
    try {
      pedido = await Pedido.create({ numeroMesa: mesa, items: cooked, stockReservado: true, tiempoEstimadoMinutos: estimated, estado: pendingPayment ? 'pendiente_pago' : 'en_preparacion', estadoPago: 'pendiente', total });
    } catch (error) {
      await adjustStock(cooked, []);
      throw error;
    }
    void recordActivity({ ...activitySnapshot(pedido), accion: 'pedido_creado', actor: 'cliente' });
    res.status(201).json(pedido);
  } catch (error) { next(error); }
});
app.patch('/api/pedidos/:id', async (req, res, next) => {
  try {
    const pedido = await Pedido.findById(req.params.id);
    if (!pedido) return res.status(404).json({ error: 'Pedido no encontrado.' });
    if (pedido.estadoPago === 'pagado' || pedido.estado !== 'pendiente_pago') return res.status(409).json({ error: 'Solo puedes editar un pedido pendiente de pago y aún no enviado a cocina.' });
    const { cooked, total, estimated } = await priceAndPrepare(req.body.items);
    const previousItems = pedido.stockReservado ? pedido.items.map(item => item.toObject ? item.toObject() : item) : [];
    await adjustStock(previousItems, cooked);
    pedido.items = cooked; pedido.stockReservado = true; pedido.total = total; pedido.tiempoEstimadoMinutos = estimated;
    try {
      await pedido.save();
    } catch (error) {
      await adjustStock(cooked, previousItems);
      throw error;
    }
    void recordActivity({ ...activitySnapshot(pedido), accion: 'pedido_modificado', actor: 'cliente' }); res.json(pedido);
  } catch (error) { next(error); }
});
app.delete('/api/pedidos/:id', async (req, res, next) => {
  try {
    const pedido = await Pedido.findById(req.params.id);
    if (!pedido) return res.status(404).json({ error: 'Pedido no encontrado.' });
    if (pedido.estadoPago === 'pagado' || pedido.estado !== 'pendiente_pago') return res.status(409).json({ error: 'Solo puedes cancelar un pedido pendiente de pago y aún no enviado a cocina.' });
    const previousItems = pedido.stockReservado ? pedido.items.map(item => item.toObject ? item.toObject() : item) : [];
    await pedido.deleteOne();
    await adjustStock(previousItems, []);
    void recordActivity({ ...activitySnapshot(pedido), accion: 'pedido_cancelado', actor: 'cliente' }); res.json({ ok: true, id: req.params.id });
  } catch (error) { next(error); }
});
const listOrders = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.mesa) filter.numeroMesa = Number(req.query.mesa);
    if (req.query.estadoPago === 'pendiente') filter.estadoPago = { $ne: 'pagado' };
    res.json(await Pedido.find(filter).sort({ fecha: -1 }).limit(200));
  } catch (error) { next(error); }
};
app.get('/api/pedidos', (req, res, next) => {
  if (req.query.estadoPago === 'todos') return requireStaff()(req, res, () => listOrders(req, res, next));
  return listOrders(req, res, next);
});
app.get('/api/pedidos/admin', requireStaff(), async (_req, res, next) => {
  try { return res.json(await Pedido.find({}).sort({ fecha: -1 }).limit(300)); }
  catch (error) { return next(error); }
});
app.get('/api/pedidos/admin/actividad', requireStaff(), async (_req, res, next) => {
  try { return res.json(await PedidoActividad.find({}).sort({ fecha: -1 }).limit(300).lean()); }
  catch (error) { return next(error); }
});
app.post('/api/pedidos/mesas/:mesa/liberar', requireStaff('admin', 'manager'), async (req, res, next) => {
  try {
    const mesa = Number(req.params.mesa);
    if (!Number.isInteger(mesa) || mesa < 1 || mesa > totalMesas()) return res.status(400).json({ error: 'Mesa no válida.' });
    const result = await Pedido.updateMany(mesaOcupadaFilter(mesa), { $set: { mesaLiberada: true, estado: 'entregado' } });
    return res.json({ ok: true, numeroMesa: mesa, liberada: true, pedidosLiberados: result.modifiedCount });
  } catch (error) { return next(error); }
});
app.patch('/api/pedidos/:id/estado', requireStaff('admin', 'manager', 'waiter', 'kitchen'), async (req, res, next) => {
  try {
    const estados = ['en_preparacion', 'listo', 'entregado'];
    if (!estados.includes(req.body.estado)) return res.status(400).json({ error: 'Estado no válido.' });
    const pedido = await Pedido.findById(req.params.id);
    if (!pedido) return res.status(404).json({ error: 'Pedido no encontrado.' });
    const transitions = { recibido: ['en_preparacion'], en_preparacion: ['listo'], listo: ['entregado'] };
    if (!transitions[pedido.estado]?.includes(req.body.estado)) return res.status(409).json({ error: `No se puede cambiar de ${pedido.estado} a ${req.body.estado}.` });
    if (req.body.estado === 'en_preparacion' && cobroAlEnviar() && pedido.estadoPago !== 'pagado') return res.status(409).json({ error: 'El pedido requiere pago confirmado antes de entrar a preparación.' });
    pedido.estado = req.body.estado;
    await pedido.save();
    void recordActivity({ ...activitySnapshot(pedido), accion: `estado_${req.body.estado}`, actor: 'personal', rol: req.staff.role });
    res.json(pedido);
  } catch (error) { next(error); }
});
app.use((error, _req, res, _next) => { console.error(error); res.status(error.status || 500).json({ error: error.status ? error.message : 'Ocurrió un error en pedidos.' }); });

await connectDatabase();
await Plato.updateMany({ stock: { $exists: false } }, { $set: { stock: 10 } });
const port = process.env.ORDERS_PORT || 4002;
app.listen(port, () => console.log(`Orders en http://localhost:${port}`));
