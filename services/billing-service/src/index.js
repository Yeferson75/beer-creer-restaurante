import '../../common/env.js';
import express from 'express';
import cors from 'cors';
import Pedido from './models/Pedido.js';
import Comprobante from './models/Comprobante.js';
import Counter from './models/Counter.js';
import CuentaCerrada from './models/CuentaCerrada.js';
import { connectDatabase } from '../../common/database.js';
import { requireStaff } from '../../common/staff-auth.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.get('/health', (_req, res) => res.json({ ok: true, servicio: 'billing-service' }));
app.post('/api/pagos', async (req, res, next) => {
  try {
    const { numeroMesa, metodoPago, tipoDocumento = 'boleta', documento = {}, propinaPct = 0, codigoOperacion, pedidoIds, cerrarCuenta = true } = req.body;
    const mesa = Number(numeroMesa);
    if (!Number.isInteger(mesa) || mesa < 1) return res.status(400).json({ error: 'Mesa no válida.' });
    if (!['yape', 'tarjeta', 'efectivo'].includes(metodoPago)) return res.status(400).json({ error: 'Selecciona Yape, tarjeta o efectivo.' });
    if (!['boleta', 'factura'].includes(tipoDocumento)) return res.status(400).json({ error: 'Tipo de comprobante no válido.' });
    if (tipoDocumento === 'boleta' && documento.dni && !/^\d{8}$/.test(documento.dni)) return res.status(400).json({ error: 'El DNI debe tener 8 dígitos.' });
    if (tipoDocumento === 'factura' && (!/^\d{11}$/.test(documento.ruc || '') || !documento.razonSocial?.trim() || !documento.direccionFiscal?.trim())) return res.status(400).json({ error: 'Completa un RUC de 11 dígitos, razón social y dirección fiscal.' });
    if (metodoPago === 'yape' && !String(codigoOperacion || '').trim()) return res.status(400).json({ error: 'Ingresa el código de operación de Yape.' });
    if (cerrarCuenta && await CuentaCerrada.exists({ numeroMesa: mesa })) return res.status(409).json({ error: 'La cuenta ya está cerrada y pagada.' });
    const pedidoFilter = { numeroMesa: mesa, estadoPago: { $ne: 'pagado' } };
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
    const comprobante = await Comprobante.create({ serie, numeroMesa: mesa, pedidoIds: pedidos.map(p => p._id), items, metodoPago, tipoDocumento, documento: tipoDocumento === 'factura' ? { ruc: documento.ruc, razonSocial: documento.razonSocial.trim(), direccionFiscal: documento.direccionFiscal.trim() } : { ...(documento.dni ? { dni: documento.dni } : {}), ...(documento.nombre?.trim() ? { nombre: documento.nombre.trim() } : {}) }, subtotal, igv, propina, total, ...(metodoPago === 'yape' ? { codigoOperacion: String(codigoOperacion).trim() } : {}) });
    await Pedido.updateMany({ _id: { $in: pedidos.map(p => p._id) }, estadoPago: { $ne: 'pagado' } }, [{ $set: { estadoPago: 'pagado', comprobanteId: comprobante._id, estado: { $cond: [{ $eq: ['$estado', 'pendiente_pago'] }, 'en_preparacion', '$estado'] } } }]);
    if (cerrarCuenta) await CuentaCerrada.updateOne({ numeroMesa: mesa }, { $set: { cerradaAt: new Date(), comprobanteId: comprobante._id } }, { upsert: true });
    res.status(201).json({ comprobante, pago: { metodoPago, estado: 'registrado', modo: 'demostracion' }, pedidos: pedidos.map(p => ({ id: p._id, estado: p.estado === 'pendiente_pago' ? 'en_preparacion' : p.estado, tiempoEstimadoMinutos: p.tiempoEstimadoMinutos })) });
  } catch (error) { next(error); }
});
app.get('/api/comprobantes/:id', requireStaff(), async (req, res, next) => {
  try { const comprobante = await Comprobante.findById(req.params.id); if (!comprobante) return res.status(404).json({ error: 'Comprobante no encontrado.' }); res.json(comprobante); }
  catch (error) { next(error); }
});
app.get('/api/comprobantes', requireStaff(), async (req, res, next) => {
  try { const filter = req.query.mesa ? { numeroMesa: Number(req.query.mesa) } : {}; res.json(await Comprobante.find(filter).sort({ fecha: -1 }).limit(100)); }
  catch (error) { next(error); }
});
app.use((error, _req, res, _next) => { console.error(error); res.status(500).json({ error: 'Ocurrió un error en facturación.' }); });

await connectDatabase();
const port = process.env.BILLING_PORT || 4003;
app.listen(port, () => console.log(`Billing en http://localhost:${port}`));
