import '../../common/env.js';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import Pedido from './models/Pedido.js';
import Comprobante from './models/Comprobante.js';
import Counter from './models/Counter.js';
import CuentaCerrada from './models/CuentaCerrada.js';
import MesaActiva from '../../common/models/MesaActiva.js';
import { connectDatabase } from '../../common/database.js';
import { requireStaff } from '../../common/staff-auth.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.get('/health', (_req, res) => res.json({ ok: true, servicio: 'billing-service' }));

const formatLocalDay = date => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const formatLocalMonth = date => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const allowTableOwnerOrAdmin = async (req, res, next) => {
  if (req.get('authorization')) return requireStaff('admin')(req, res, next);
  const mesa = Number(req.body?.numeroMesa);
  const sesionMesa = String(req.body?.sesionMesa || '');
  if (!Number.isInteger(mesa) || mesa < 1 || mesa > 12 || !/^[a-zA-Z0-9-]{16,100}$/.test(sesionMesa)) {
    return res.status(401).json({ error: 'Se requiere una sesión válida del dueño de la mesa.' });
  }
  try {
    const lock = await MesaActiva.findOne({ numeroMesa: mesa }).select('sesion').lean();
    if (!lock || lock.sesion !== sesionMesa) return res.status(409).json({ error: 'Esta mesa está ocupada hasta que el administrador la libere.' });
    req.paymentSession = sesionMesa;
    return next();
  } catch (error) { return next(error); }
};

app.post('/api/pagos', allowTableOwnerOrAdmin, async (req, res, next) => {
  try {
    const { numeroMesa, metodoPago, tipoDocumento = 'boleta', documento = {}, propinaPct = 0, codigoOperacion, pedidoIds, cerrarCuenta = true } = req.body;
    const mesa = Number(numeroMesa);
    if (!Number.isInteger(mesa) || mesa < 1 || mesa > 12) return res.status(400).json({ error: 'Mesa no válida.' });
    if (!['yape', 'tarjeta', 'efectivo'].includes(metodoPago)) return res.status(400).json({ error: 'Selecciona Yape, tarjeta o efectivo.' });
    if (!['boleta', 'factura'].includes(tipoDocumento)) return res.status(400).json({ error: 'Tipo de comprobante no válido.' });
    if (tipoDocumento === 'boleta' && documento.dni && !/^\d{8}$/.test(documento.dni)) return res.status(400).json({ error: 'El DNI debe tener 8 dígitos.' });
    if (tipoDocumento === 'factura' && (!/^\d{11}$/.test(documento.ruc || '') || !documento.razonSocial?.trim() || !documento.direccionFiscal?.trim())) return res.status(400).json({ error: 'Completa un RUC de 11 dígitos, razón social y dirección fiscal.' });
    if (metodoPago === 'yape' && !String(codigoOperacion || '').trim()) return res.status(400).json({ error: 'Ingresa el código de operación de Yape.' });
    if (cerrarCuenta && await CuentaCerrada.exists({ numeroMesa: mesa })) return res.status(409).json({ error: 'La cuenta ya está cerrada y pagada.' });

    const pedidoFilter = { numeroMesa: mesa, estadoPago: { $ne: 'pagado' }, estado: { $ne: 'cancelado' } };
    if (req.paymentSession) pedidoFilter.sesionMesa = req.paymentSession;
    if (Array.isArray(pedidoIds) && pedidoIds.length) pedidoFilter._id = { $in: pedidoIds };
    const pedidos = await Pedido.find(pedidoFilter);
    if (!pedidos.length) return res.status(404).json({ error: 'No hay consumos pendientes para esta mesa.' });
    if (pedidos.some(p => p.estadoPago === 'pagado')) return res.status(409).json({ error: 'Uno o más pedidos ya fueron pagados.' });

    const subtotal = pedidos.reduce((sum, p) => sum + Number(p.total || 0), 0);
    const igv = Math.round(subtotal * 0.18 * 100) / 100;
    const propina = Math.round(subtotal * (Number([0, 5, 10].includes(Number(propinaPct)) ? propinaPct : 0) / 100) * 100) / 100;
    const total = Math.round((subtotal + igv + propina) * 100) / 100;

    const seriesPrefix = tipoDocumento === 'factura' ? 'F001' : 'B001';
    const counter = await Counter.findByIdAndUpdate(`comprobante:${seriesPrefix}`, { $inc: { sequence: 1 } }, { upsert: true, new: true, setDefaultsOnInsert: true });
    const serie = `${seriesPrefix}-${String(counter.sequence).padStart(6, '0')}`;
    const items = pedidos.flatMap(p => (p.items || []).map(i => ({ nombre: i.nombre, cantidad: i.cantidad, precio: i.precio, total: Number(i.precio || 0) * Number(i.cantidad || 0) })));

    const comprobante = await Comprobante.create({
      serie,
      numeroMesa: mesa,
      pedidoIds: pedidos.map(p => p._id),
      items,
      metodoPago,
      tipoDocumento,
      documento: tipoDocumento === 'factura'
        ? { ruc: documento.ruc, razonSocial: documento.razonSocial.trim(), direccionFiscal: documento.direccionFiscal.trim() }
        : { ...(documento.dni ? { dni: documento.dni } : {}), ...(documento.nombre?.trim() ? { nombre: documento.nombre.trim() } : {}) },
      subtotal,
      igv,
      propina,
      total,
      ...(metodoPago === 'yape' ? { codigoOperacion: String(codigoOperacion).trim() } : {})
    });

    await Pedido.updateMany(
      { _id: { $in: pedidos.map(p => p._id) }, estadoPago: { $ne: 'pagado' } },
      [{ $set: { estadoPago: 'pagado', comprobanteId: comprobante._id, estado: { $cond: [{ $eq: ['$estado', 'pendiente_pago'] }, 'en_preparacion', '$estado'] } } }]
    );

    if (cerrarCuenta) await CuentaCerrada.updateOne({ numeroMesa: mesa }, { $set: { cerradaAt: new Date(), comprobanteId: comprobante._id } }, { upsert: true });

    res.status(201).json({
      comprobante,
      pago: { metodoPago, estado: 'registrado', modo: 'demostracion' },
      pedidos: pedidos.map(p => ({ id: p._id, estado: p.estado === 'pendiente_pago' ? 'en_preparacion' : p.estado, tiempoEstimadoMinutos: p.tiempoEstimadoMinutos }))
    });
  } catch (error) { next(error); }
});

app.get('/api/comprobantes/admin/ventas', requireStaff('admin'), async (_req, res, next) => {
  try {
    const now = new Date();
    const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const since = new Date(now.getFullYear(), now.getMonth() - 11, 1);
    const receipts = await Comprobante.find({ fecha: { $gte: since } }).select('fecha total items').lean();

    const daily = Array.from({ length: 14 }, (_, index) => {
      const day = new Date(dayStart);
      day.setDate(day.getDate() - (13 - index));
      return { fecha: formatLocalDay(day), etiqueta: day.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' }), ventas: 0, comprobantes: 0 };
    });

    const monthly = Array.from({ length: 12 }, (_, index) => {
      const month = new Date(now.getFullYear(), now.getMonth() - (11 - index), 1);
      return { fecha: formatLocalMonth(month), etiqueta: month.toLocaleDateString('es-PE', { month: 'short', year: '2-digit' }), ventas: 0, comprobantes: 0 };
    });

    const dailyMap = new Map(daily.map(row => [row.fecha, row]));
    const monthlyMap = new Map(monthly.map(row => [row.fecha, row]));
    const catalog = await mongoose.connection.collection('platos').find({}, { projection: { nombre: 1 } }).toArray();
    const products = new Map(catalog.filter(dish => dish.nombre).map(dish => [dish.nombre, { nombre: dish.nombre, unidades: 0, ventas: 0 }]));

    let totalVentas = 0;
    for (const receipt of receipts) {
      const dayKey = formatLocalDay(receipt.fecha);
      const monthKey = formatLocalMonth(receipt.fecha);
      const amount = Number(receipt.total || 0);
      totalVentas += amount;

      if (dailyMap.has(dayKey)) {
        dailyMap.get(dayKey).ventas += amount;
        dailyMap.get(dayKey).comprobantes += 1;
      }
      if (monthlyMap.has(monthKey)) {
        monthlyMap.get(monthKey).ventas += amount;
        monthlyMap.get(monthKey).comprobantes += 1;
      }

      for (const item of receipt.items || []) {
        const name = String(item.nombre || 'Producto sin nombre');
        const record = products.get(name) || { nombre: name, unidades: 0, ventas: 0 };
        record.unidades += Number(item.cantidad || 0);
        record.ventas += Number(item.total ?? (Number(item.precio || 0) * Number(item.cantidad || 0)));
        products.set(name, record);
      }
    }

    const ranking = [...products.values()].sort((a, b) => b.unidades - a.unidades || b.ventas - a.ventas);
    const soldProducts = ranking.filter(product => product.unidades > 0);
    const todayKey = formatLocalDay(dayStart);
    const monthKey = formatLocalMonth(now);
    const salesToday = dailyMap.get(todayKey) || { ventas: 0, comprobantes: 0 };
    const salesMonth = monthlyMap.get(monthKey) || { ventas: 0, comprobantes: 0 };

    return res.json({
      totalVentas,
      comprobantes: receipts.length,
      ventasHoy: salesToday.ventas,
      ventasMes: salesMonth.ventas,
      daily,
      monthly,
      ranking,
      masVendido: soldProducts.length ? soldProducts[0] : null,
      menosVendido: soldProducts.length ? soldProducts[soldProducts.length - 1] : null
    });
  } catch (error) { return next(error); }
});

app.get('/api/comprobantes/:id', requireStaff(), async (req, res, next) => {
  try {
    const comprobante = await Comprobante.findById(req.params.id);
    if (!comprobante) return res.status(404).json({ error: 'Comprobante no encontrado.' });
    res.json(comprobante);
  } catch (error) { next(error); }
});

app.get('/api/comprobantes', requireStaff(), async (req, res, next) => {
  try {
    const filter = req.query.mesa ? { numeroMesa: Number(req.query.mesa) } : {};
    res.json(await Comprobante.find(filter).sort({ fecha: -1 }).limit(100));
  } catch (error) { next(error); }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'Ocurrió un error en facturación.' });
});

await connectDatabase();
const port = process.env.BILLING_PORT || 4003;
app.listen(port, () => console.log(`Billing en http://localhost:${port}`));