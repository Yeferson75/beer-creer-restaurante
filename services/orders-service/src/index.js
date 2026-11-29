import '../../common/env.js';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import Pedido from './models/Pedido.js';
import Plato from './models/Plato.js';
import CuentaCerrada from './models/CuentaCerrada.js';
import { connectDatabase } from '../../common/database.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.get('/health', (_req, res) => res.json({ ok: true, servicio: 'orders-service' }));
const cobroAlEnviar = () => process.env.COBRO_AL_ENVIAR !== 'false';
app.get('/api/configuracion', (_req, res) => res.json({ cobroAlEnviar: cobroAlEnviar() }));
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
    if (await CuentaCerrada.exists({ numeroMesa: mesa })) return res.status(409).json({ error: 'La cuenta de esta mesa ya fue cerrada. Solicita al personal que abra una nueva cuenta.' });
    const { cooked, total, estimated } = await priceAndPrepare(items);
    const pendingPayment = cobroAlEnviar();
    const pedido = await Pedido.create({ numeroMesa: mesa, items: cooked, tiempoEstimadoMinutos: estimated, estado: pendingPayment ? 'pendiente_pago' : 'en_preparacion', estadoPago: 'pendiente', total });
    res.status(201).json(pedido);
  } catch (error) { next(error); }
});
app.patch('/api/pedidos/:id', async (req, res, next) => {
  try {
    const pedido = await Pedido.findById(req.params.id);
    if (!pedido) return res.status(404).json({ error: 'Pedido no encontrado.' });
    if (pedido.estadoPago === 'pagado' || pedido.estado !== 'pendiente_pago') return res.status(409).json({ error: 'Solo puedes editar un pedido pendiente de pago y aún no enviado a cocina.' });
    const { cooked, total, estimated } = await priceAndPrepare(req.body.items);
    pedido.items = cooked; pedido.total = total; pedido.tiempoEstimadoMinutos = estimated;
    await pedido.save(); res.json(pedido);
  } catch (error) { next(error); }
});
app.delete('/api/pedidos/:id', async (req, res, next) => {
  try {
    const pedido = await Pedido.findById(req.params.id);
    if (!pedido) return res.status(404).json({ error: 'Pedido no encontrado.' });
    if (pedido.estadoPago === 'pagado' || pedido.estado !== 'pendiente_pago') return res.status(409).json({ error: 'Solo puedes cancelar un pedido pendiente de pago y aún no enviado a cocina.' });
    await pedido.deleteOne(); res.json({ ok: true, id: req.params.id });
  } catch (error) { next(error); }
});
app.get('/api/pedidos', async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.mesa) filter.numeroMesa = Number(req.query.mesa);
    if (req.query.estadoPago === 'pendiente') filter.estadoPago = { $ne: 'pagado' };
    res.json(await Pedido.find(filter).sort({ fecha: -1 }).limit(200));
  } catch (error) { next(error); }
});
app.patch('/api/pedidos/:id/estado', async (req, res, next) => {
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
    res.json(pedido);
  } catch (error) { next(error); }
});
app.use((error, _req, res, _next) => { console.error(error); res.status(error.status || 500).json({ error: error.status ? error.message : 'Ocurrió un error en pedidos.' }); });

await connectDatabase();
const port = process.env.PORT || process.env.ORDERS_PORT || 4002;
app.listen(port, () => console.log(`Orders en http://localhost:${port}`));
