import '../../common/env.js';
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import { createProxyMiddleware } from 'http-proxy-middleware';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const gatewayDir = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(gatewayDir, '../../../client/dist');
const indexHtml = path.join(clientDist, 'index.html');

const defaultOrigins = ['https://beer-creer-restaurante.onrender.com'];
const configuredOrigins = [
  ...defaultOrigins,
  process.env.CLIENT_ORIGIN,
  process.env.RENDER_EXTERNAL_URL,
  ...(process.env.CLIENT_ORIGINS || '').split(',')
]
  .map(value => value?.trim())
  .filter(Boolean);

const isLocalNetworkOrigin = origin => {
  try {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol)) return false;
    const host = url.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^10(?:\.\d{1,3}){3}$/.test(host) ||
      /^192\.168(?:\.\d{1,3}){2}$/.test(host) ||
      /^172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}$/.test(host)
    );
  } catch {
    return false;
  }
};

const corsOptions = {
  origin(origin, callback) {
    if (!origin || configuredOrigins.includes(origin) || isLocalNetworkOrigin(origin)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  optionsSuccessStatus: 204
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

app.get('/health', (_req, res) => res.json({ ok: true, servicio: 'gateway' }));

const proxy = (target, paths) =>
  createProxyMiddleware({
    target,
    changeOrigin: true,
    pathFilter: paths,
    on: {
      error: (err, _req, res) => {
        console.error('Gateway upstream error:', err.message);
        if (!res.headersSent) {
          res.status(502).json({ error: 'El servicio solicitado no está disponible.' });
        }
      }
    }
  });

app.use(proxy(process.env.MENU_AI_URL || 'http://localhost:4001', ['/api/platos', '/api/asistente']));
app.use(proxy(process.env.ORDERS_URL || 'http://localhost:4002', ['/api/pedidos', '/api/configuracion']));
app.use(proxy(process.env.BILLING_URL || 'http://localhost:4003', ['/api/pagos', '/api/comprobantes']));

app.use(express.static(clientDist));

app.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  if (req.path.startsWith('/assets/') || req.path.startsWith('/api/')) {
    return res.status(404).end();
  }
  if (!fs.existsSync(indexHtml)) {
    return res.status(404).send('Frontend build not found');
  }
  return res.sendFile(indexHtml, err => {
    if (err && !res.headersSent) res.status(500).send('Error loading frontend');
  });
});

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`API Gateway en http://localhost:${port}`));
