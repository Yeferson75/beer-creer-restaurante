import '../../common/env.js';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import Pedido from './models/Pedido.js';
import PedidoActividad from './models/PedidoActividad.js';
import Plato from './models/Plato.js';
import CuentaCerrada from './models/CuentaCerrada.js';
import MesaActiva from '../../common/models/MesaActiva.js';
import { connectDatabase } from '../../common/database.js';
import { requireStaff } from '../../common/staff-auth.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.get('/health', (_req, res) => res.json({ ok: true, servicio: 'orders-service' }));
const cobroAlEnviar = () => process.env.COBRO_AL_ENVIAR !== 'false';
app.get('/api/configuracion', (_req, res) => res.json({ cobroAlEnviar: cobroAlEnviar() }));
app.get('/api/pedidos/mesas/estado', async (req, res, next) => {
  try {
    const sesionMesa = String(req.query.sesionMesa || '');
    const [activeOrders, tableLocks] = await Promise.all([
      Pedido.find(activeOrderFilter).select('numeroMesa sesionMesa estado estadoPago').lean(),
      MesaActiva.find({}).select('numeroMesa sesion').lean()
    ]);
    const occupied = new Set();
    const ownerByTable = new Map();
    for (const lock of tableLocks) {
      occupied.add(lock.numeroMesa);
      ownerByTable.set(lock.numeroMesa, lock.sesion);
    }
    for (const order of activeOrders) {
      occupied.add(order.numeroMesa);
      const owner = order.sesionMesa || null;
      if (!ownerByTable.has(order.numeroMesa)) ownerByTable.set(order.numeroMesa, owner);
      else if (ownerByTable.get(order.numeroMesa) !== owner) ownerByTable.set(order.numeroMesa, null);
    }
    const mesas = Array.from({ length: 12 }, (_, index) => {
      const numeroMesa = index + 1;
      const ocupada = occupied.has(numeroMesa);
      return { numeroMesa, ocupada, puedePedirMas: ocupada && Boolean(sesionMesa && ownerByTable.get(numeroMesa) === sesionMesa) };
    });
    return res.json({ mesas });
  } catch (error) { return next(error); }
});
const recordActivity = activity => PedidoActividad.create(activity).catch(error => console.error('No se pudo registrar actividad del pedido:', error.message));
const activitySnapshot = pedido => ({ pedidoId: String(pedido._id), numeroMesa: pedido.numeroMesa, items: (pedido.items || []).map(item => ({ nombre: item.nombre, cantidad: item.cantidad })), total: pedido.total, estado: pedido.estado, estadoPago: pedido.estadoPago });
const quantitiesByDish = items => (items || []).reduce((map, item) => {
  const id = String(item.platoId);
  map.set(id, (map.get(id) || 0) + Number(item.cantidad || 0));
  return map;
}, new Map());
const isValidMesaSession = value => /^[a-zA-Z0-9-]{16,100}$/.test(String(value || ''));
async function priceAndPrepare(items, previouslyReserved = []) {
  if (!Array.isArray(items) || !items.length || items.length > 30) throw Object.assign(new Error('El pedido debe incluir entre 1 y 30 platos.'), { status: 400 });
  const normalized = items.map(i => {
    if (!mongoose.isValidObjectId(i.platoId) || !Number.isInteger(Number(i.cantidad)) || Number(i.cantidad) < 1 || Number(i.cantidad) > 20) throw Object.assign(new Error('Hay un plato o cantidad inválida.'), { status: 400 });
    return { ...i, cantidad: Number(i.cantidad) };
  });
  const reserved = quantitiesByDish(previouslyReserved);
  const requested = quantitiesByDish(normalized);
  const dishes = await Plato.find({ _id: { $in: normalized.map(i => i.platoId) }, disponible: { $ne: false } });
  const dishById = new Map(dishes.map(p => [String(p._id), p]));
  if (dishes.length !== new Set(normalized.map(i => String(i.platoId))).size) throw Object.assign(new Error('Uno o más platos ya no están disponibles.'), { status: 400 });
  for (const [id, quantity] of requested) {
    const dish = dishById.get(id);
    if (Number(dish.stock ?? 0) + (reserved.get(id) || 0) < quantity) throw Object.assign(new Error(`Stock insuficiente para ${dish.nombre}. Disponible: ${Number(dish.stock ?? 0) + (reserved.get(id) || 0)}.`), { status: 409 });
  }
  const cooked = normalized.map(i => { const p = dishById.get(String(i.platoId)); return { platoId: p._id, nombre: p.nombre, precio: p.precio, cantidad: i.cantidad, extras: Array.isArray(i.extras) ? i.extras.map(String).slice(0, 12) : [], nota: String(i.nota || '').slice(0, 300) }; });
  const total = cooked.reduce((s, i) => s + i.precio * i.cantidad, 0);
  const estimated = Math.max(5, Math.min(120, Math.ceil(cooked.reduce((sum, i) => sum + Number(dishById.get(String(i.platoId)).tiempoPreparacion || 15) * i.cantidad, 0) / cooked.length)));
  return { cooked, total, estimated };
}
async function changeReservedStock(oldItems, newItems) {
  const before = quantitiesByDish(oldItems);
  const after = quantitiesByDish(newItems);
  const changed = [...new Set([...before.keys(), ...after.keys()])].map(id => ({ id, delta: (after.get(id) || 0) - (before.get(id) || 0) })).filter(item => item.delta);
  const decremented = [];
  for (const item of changed.filter(row => row.delta > 0)) {
    const result = await Plato.updateOne({ _id: item.id, disponible: { $ne: false }, stock: { $gte: item.delta } }, { $inc: { stock: -item.delta } });
    if (!result.modifiedCount) {
      if (decremented.length) await Plato.bulkWrite(decremented.map(row => ({ updateOne: { filter: { _id: row.id }, update: { $inc: { stock: row.delta } } } })));
      const dish = await Plato.findById(item.id).select('nombre stock');
      throw Object.assign(new Error(`Stock insuficiente para ${dish?.nombre || 'un plato'}. Disponible: ${Number(dish?.stock ?? 0)}.`), { status: 409 });
    }
    decremented.push(item);
  }
  const increased = changed.filter(row => row.delta < 0).map(row => ({ updateOne: { filter: { _id: row.id }, update: { $inc: { stock: -row.delta } } } }));
  if (increased.length) await Plato.bulkWrite(increased);
}
async function restoreReservedStock(items) {
  const quantities = quantitiesByDish(items);
  const writes = [...quantities].map(([id, quantity]) => ({ updateOne: { filter: { _id: id }, update: { $inc: { stock: quantity } } } }));
  if (writes.length) await Plato.bulkWrite(writes);
}
const activeOrderFilter = { estadoPago: { $ne: 'pagado' }, estado: { $nin: ['entregado', 'cancelado'] } };
async function lockTable(mesa, sesionMesa, activeOrders) {
  if (activeOrders.length && activeOrders.some(order => order.sesionMesa !== sesionMesa)) {
    throw Object.assign(new Error('Esta mesa está ocupada hasta que el administrador la libere.'), { status: 409 });
  }
  let lock = await MesaActiva.findOne({ numeroMesa: mesa });
  if (lock && lock.sesion !== sesionMesa) throw Object.assign(new Error('Esta mesa se encuentra ocupada hasta que el administrador la libere.'), { status: 409 });
  if (!activeOrders.length) await CuentaCerrada.deleteOne({ numeroMesa: mesa });
  let created = false;
  if (!lock) {
    try { lock = await MesaActiva.create({ numeroMesa: mesa, sesion: sesionMesa }); created = true; }
    catch (error) {
      if (error.code !== 11000) throw error;
      lock = await MesaActiva.findOne({ numeroMesa: mesa });
    }
  }
  if (!lock || lock.sesion !== sesionMesa) throw Object.assign(new Error('Esta mesa se encuentra ocupada hasta que el administrador la libere.'), { status: 409 });
  return { lock, created };
}
async function assertMesaOwner(pedido, rawSession) {
  const sesionMesa = String(rawSession || '');
  const [lock, otherActiveOrder] = isValidMesaSession(sesionMesa)
    ? await Promise.all([
      MesaActiva.findOne({ numeroMesa: pedido.numeroMesa }).select('sesion').lean(),
      Pedido.exists({ numeroMesa: pedido.numeroMesa, ...activeOrderFilter, sesionMesa: { $ne: sesionMesa } })
    ])
    : [null, true];
  if (!lock || lock.sesion !== sesionMesa || pedido.sesionMesa !== sesionMesa || otherActiveOrder) {
    throw Object.assign(new Error('No puedes operar en esta mesa: está ocupada hasta que el administrador la libere.'), { status: 409 });
  }
}
app.post('/api/pedidos', async (req, res, next) => {
  let reservedItems = [];
  let reservedTableSession = null;
  try {
    const { numeroMesa, items } = req.body;
    const mesa = Number(numeroMesa);
    if (!Number.isInteger(mesa) || mesa < 1 || mesa > 12 || !Array.isArray(items) || !items.length || items.length > 30) return res.status(400).json({ error: 'Indica una mesa entre 1 y 12 y hasta 30 platos.' });
    const sesionMesa = isValidMesaSession(req.body.sesionMesa) ? String(req.body.sesionMesa) : randomUUID();
    const activeOrders = await Pedido.find({ numeroMesa: mesa, ...activeOrderFilter });
    const hadActiveOrders = activeOrders.length > 0;
    const tableLock = await lockTable(mesa, sesionMesa, activeOrders);
    reservedTableSession = { mesa, sesionMesa, hadActiveOrders, createdLock: tableLock.created };
    const { cooked, total, estimated } = await priceAndPrepare(items);
    await changeReservedStock([], cooked);
    reservedItems = cooked;
    const pendingPayment = cobroAlEnviar();
    const pedido = await Pedido.create({ numeroMesa: mesa, sesionMesa, stockReservado: true, items: cooked, tiempoEstimadoMinutos: estimated, estado: pendingPayment ? 'pendiente_pago' : 'en_preparacion', estadoPago: 'pendiente', total });
    reservedItems = [];
    void recordActivity({ ...activitySnapshot(pedido), accion: 'pedido_creado', actor: 'cliente' });
    res.status(201).json(pedido);
  } catch (error) {
    if (reservedItems.length) await restoreReservedStock(reservedItems).catch(() => {});
    if (reservedTableSession?.createdLock && !reservedTableSession.hadActiveOrders) {
      const existing = await Pedido.exists({ numeroMesa: reservedTableSession.mesa, sesionMesa: reservedTableSession.sesionMesa, ...activeOrderFilter }).catch(() => true);
      if (!existing) await MesaActiva.deleteOne({ numeroMesa: reservedTableSession.mesa, sesion: reservedTableSession.sesionMesa }).catch(() => {});
    }
    next(error);
  }
});
app.patch('/api/pedidos/:id', async (req, res, next) => {
  try {
    const pedido = await Pedido.findById(req.params.id);
    if (!pedido) return res.status(404).json({ error: 'Pedido no encontrado.' });
    await assertMesaOwner(pedido, req.body?.sesionMesa);
    if (pedido.estadoPago === 'pagado' || pedido.estado !== 'pendiente_pago') return res.status(409).json({ error: 'Solo puedes editar un pedido pendiente de pago y aún no enviado a cocina.' });
    const { cooked, total, estimated } = await priceAndPrepare(req.body.items, pedido.stockReservado ? pedido.items : []);
    if (pedido.stockReservado) await changeReservedStock(pedido.items, cooked);
    else { await changeReservedStock([], cooked); pedido.stockReservado = true; }
    pedido.items = cooked; pedido.total = total; pedido.tiempoEstimadoMinutos = estimated;
    await pedido.save(); void recordActivity({ ...activitySnapshot(pedido), accion: 'pedido_modificado', actor: 'cliente' }); res.json(pedido);
  } catch (error) { next(error); }
});
app.delete('/api/pedidos/:id', async (req, res, next) => {
  try {
    const pedido = await Pedido.findById(req.params.id);
    if (!pedido) return res.status(404).json({ error: 'Pedido no encontrado.' });
    await assertMesaOwner(pedido, req.body?.sesionMesa);
    if (pedido.estadoPago === 'pagado' || pedido.estado !== 'pendiente_pago') return res.status(409).json({ error: 'Solo puedes cancelar un pedido pendiente de pago y aún no enviado a cocina.' });
    await pedido.deleteOne();
    if (pedido.stockReservado) await restoreReservedStock(pedido.items);
    void recordActivity({ ...activitySnapshot(pedido), accion: 'pedido_cancelado', actor: 'cliente' }); res.json({ ok: true, id: req.params.id });
  } catch (error) { next(error); }
});
const listOrders = async (req, res, next) => {
  try {
    const filter = {};
    if (!req.staff) {
      const mesa = Number(req.query.mesa);
      const sesionMesa = String(req.query.sesionMesa || '');
      if (!Number.isInteger(mesa) || mesa < 1 || mesa > 12 || !isValidMesaSession(sesionMesa)) {
        return res.status(400).json({ error: 'Indica una mesa y una sesión válidas para consultar sus pedidos.' });
      }
      const [lock, otherActiveOrder] = await Promise.all([
        MesaActiva.findOne({ numeroMesa: mesa }).select('sesion').lean(),
        Pedido.exists({ numeroMesa: mesa, ...activeOrderFilter, sesionMesa: { $ne: sesionMesa } })
      ]);
      if ((lock && lock.sesion !== sesionMesa) || otherActiveOrder) {
        return res.status(409).json({ error: 'Esta mesa está ocupada hasta que el administrador la libere.' });
      }
      filter.numeroMesa = mesa;
      filter.sesionMesa = sesionMesa;
    } else if (req.query.mesa) filter.numeroMesa = Number(req.query.mesa);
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
app.post('/api/pedidos/mesas/:mesa/liberar', requireStaff('admin'), async (req, res, next) => {
  try {
    const mesa = Number(req.params.mesa);
    if (!Number.isInteger(mesa) || mesa < 1 || mesa > 12) return res.status(400).json({ error: 'Número de mesa inválido.' });
    const orders = await Pedido.find({ numeroMesa: mesa, ...activeOrderFilter });
    for (const order of orders) {
      if (order.stockReservado) await restoreReservedStock(order.items);
      order.estado = 'cancelado';
      await order.save();
      void recordActivity({ ...activitySnapshot(order), accion: 'mesa_liberada', actor: 'personal', rol: req.staff.role });
    }
    await MesaActiva.deleteOne({ numeroMesa: mesa });
    await CuentaCerrada.deleteOne({ numeroMesa: mesa });
    return res.json({ ok: true, numeroMesa: mesa, pedidosCancelados: orders.length, estado: 'libre' });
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
await MesaActiva.init();
const port = process.env.ORDERS_PORT || 4002;
app.listen(port, () => console.log(`Orders en http://localhost:${port}`));
