import '../../common/env.js';
import express from 'express';
import cors from 'cors';
import Plato from './models/Plato.js';
import { seedInitialMenu } from './seed-runner.js';
import { connectDatabase } from '../../common/database.js';
import { recommend } from './recommender.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.get('/health', (_req, res) => res.json({ ok: true, servicio: 'menu-ai-service' }));
app.get('/api/platos', async (req, res, next) => {
  try {
    const filter = { disponible: true };
    if (req.query.categoria && req.query.categoria !== 'Todos') filter.categoria = req.query.categoria;
    if (req.query.q) filter.$or = [{ nombre: new RegExp(req.query.q, 'i') }, { descripcion: new RegExp(req.query.q, 'i') }, { ingredientes: new RegExp(req.query.q, 'i') }];
    res.json(await Plato.find(filter).sort({ categoria: 1, nombre: 1 }));
  } catch (error) { next(error); }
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
    const catalog = await Plato.find({ disponible: { $ne: false } }).sort({ categoria: 1, nombre: 1 });
    const uniqueCatalog = [...new Map(catalog.filter(item => item.nombre).map(item => [
      String(item.nombre).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' '), item
    ])).values()];
    if (!mensajeUsuario) return res.status(200).json({ mensaje: 'Cuéntame qué te provoca y buscaré opciones en nuestra carta.', platoRecomendado: null, recomendaciones: [], alternativas: [] });
    if (!uniqueCatalog.length) return res.status(200).json({ mensaje: 'No hay productos disponibles en la carta por ahora.', platoRecomendado: null, recomendaciones: [], alternativas: [] });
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
const port = process.env.PORT || process.env.MENU_AI_PORT || 4001;
app.listen(port, () => console.log(`Menu + AI en http://localhost:${port}`));
