# Beer & Creer

Carta de cervezas y cocina para pedir desde la mesa, construida con React/Vite y cuatro servicios Node/Express independientes. La interfaz incluye recomendador conectado a la carta, pedido por mesa, tablero de cocina/barra, QR individuales descargables y cobro con emisión de boleta o factura.

## Requisitos y arranque local

- Node.js 20 o superior y npm
- MongoDB local activo, o una URI de MongoDB Atlas

En PowerShell, desde la raíz del proyecto:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm install
npm run dev
```

El primer comando es opcional si ya tienes `.env`. `npm run dev` arranca a la vez el gateway, los tres microservicios y Vite:

- Web: `http://localhost:5173/?mesa=4`
- Gateway: `http://localhost:4000`
- Menu + IA: `http://localhost:4001`
- Pedidos: `http://localhost:4002`
- Facturación: `http://localhost:4003`

El servicio de menú comprueba e inserta los platos iniciales por nombre al iniciar, de modo que agrega la carta Beer & Creer sin borrar otros platos existentes.

## Variables de entorno

Edita `.env` en la raíz. El backend lee `MONGODB_URI`; si no está definida, usa `mongodb://localhost:27017/restaurante_db`. Para Atlas, configura la URI del clúster en `MONGODB_URI` y conserva el nombre `restaurante_db`. Mantén las credenciales fuera del repositorio.

El cobro previo al envío está activo por defecto (`COBRO_AL_ENVIAR=true`). Para acumular consumos en cuenta y cobrarlos al final, usa `COBRO_AL_ENVIAR=false` en el entorno del servicio de pedidos.

El acceso interno es solo para personal: `ADMIN_PIN` (administración), y opcionalmente `MANAGER_PIN`, `WAITER_PIN`, `KITCHEN_PIN` y `CASHIER_PIN`, se configuran únicamente en el entorno backend de `menu-ai-service`. En desarrollo local, si `ADMIN_PIN` está vacío y `NODE_ENV` no es `production`, el servicio genera un PIN aleatorio temporal y lo muestra en su propia consola; puedes fijarlo localmente con `DEV_ADMIN_PIN`. En producción no hay PIN por defecto: configura `ADMIN_PIN` y los roles que necesites antes de iniciar el servicio. No reutilices ni publiques estos códigos.

El panel abre dentro de la misma pantalla. Las sesiones usan tokens aleatorios revocables, se almacenan con hash en MongoDB, expiran a las 12 horas y se guardan en `localStorage` del navegador hasta cerrar sesión o expirar. Administración y gerencia pueden gestionar platos; los roles de cocina/mozo pueden supervisar pedidos y actualizar su atención según las transiciones permitidas; caja puede consultar pedidos y comprobantes.

El recomendador siempre consulta los platos disponibles de MongoDB y admite peticiones combinadas. Si `GEMINI_API_KEY` está configurada, usa Gemini (modelo configurable con `GEMINI_MODEL`, por defecto `gemini-3.8-flash`). Sin esa clave conserva Ollama local (`OLLAMA_URL`, `OLLAMA_MODEL`) y el evaluador local cuando Ollama no está disponible. Las recomendaciones del modelo se validan contra los documentos reales antes de mostrarse.

Para configurar los cobros Yape, copia `client/.env.example` a `client/.env` y coloca los datos oficiales de tu negocio:

```env
VITE_API_URL=http://localhost:4000/api
VITE_PUBLIC_URL=http://localhost:5173
VITE_YAPE_PHONE=TU_NUMERO_OFICIAL
VITE_YAPE_QR_VALUE=CONTENIDO_O_ENLACE_DEL_QR_OFICIAL
```

Reinicia Vite luego de cambiar estas variables. No se inventa un número ni un QR de cobranza: si falta esa configuración, la pantalla lo indica. En Render/Vercel utiliza variables de entorno, nunca subas datos privados.

## Servicios y rutas

El gateway publica la API bajo `/api` y enruta las solicitudes:

- `/api/platos`, `/api/asistente` → `menu-ai-service`
- `/api/pedidos` y `/api/pedidos/:id/estado` → `orders-service`
- `/api/pagos`, `/api/comprobantes` → `billing-service`

Cada servicio tiene su propio `package.json`, entrada y Dockerfile dentro de `services/`. Los tres servicios de dominio comparten `MONGODB_URI` y sus colecciones (`platos`, `pedidos`, `comprobantes`).

## QR de mesas

En la pestaña **Mesas y QR**, define de 1 a 12 mesas y una URL accesible desde los teléfonos (para una red local, usa la IP LAN de la computadora, no `localhost`). Cada tarjeta genera su propia ruta `?mesa=N`, permite descargar ese QR como PNG e incluye el logo. `VITE_PUBLIC_URL` puede fijar el origen público; vacío usa `window.location.origin`.

## Pagos y comprobantes

La cuenta muestra subtotal, IGV al 18% y propina opcional; emite numeración `B001-XXXXXX` para boleta y `F001-XXXXXX` para factura. Boleta admite DNI opcional de 8 dígitos; factura solicita RUC de 11 dígitos, razón social y dirección fiscal. El comprobante queda en MongoDB y se puede imprimir o guardar en PDF.

La pantalla admite Yape, tarjeta y efectivo, pero esta versión es un modo de demostración: registra el método elegido y confirma localmente. No conecta a Yape ni a una pasarela; no se envían ni almacenan PAN, vencimiento o CVV. En Yape debes revisar el abono y código de operación en tu aplicación. Para cobros de tarjeta reales, integra un PSP con tokenización alojada y validación de webhook; no aceptes ni persistas CVV en tu backend. Para usar la emisión como comprobante tributario oficial en Perú se requiere integrar un proveedor autorizado de facturación electrónica y su flujo fiscal.

## Docker opcional

```powershell
docker compose up --build
```

Esto levanta MongoDB local, los servicios y la web. La web queda en `http://localhost:5173`; el volumen `beer-creer-mongo` conserva la base. Docker Compose usa MongoDB local en contenedor (`mongodb://mongo:27017/restaurante_db`); las ejecuciones Node locales usan el fallback `mongodb://localhost:27017/restaurante_db`.

## Despliegue nube: Atlas + Render + Vercel

1. Crea una base en MongoDB Atlas, un usuario de base con permisos mínimos y una URI TLS. Permite el egreso/IP de tu proveedor; `0.0.0.0/0` facilita una prueba pero no es la opción recomendada para producción.
2. En Render crea cuatro **Web Services** desde este repositorio, usando la raíz del monorepo como directorio. Para todos usa build `npm install`; sus start commands son `npm run start --workspace services/gateway`, `npm run start --workspace services/menu-ai-service`, `npm run start --workspace services/orders-service` y `npm run start --workspace services/billing-service` respectivamente.
3. Define `MONGODB_URI` con la URI Atlas en menu-ai, orders y billing services. En menu-ai configura `GEMINI_API_KEY` y, opcionalmente, `GEMINI_MODEL`. En Gateway configura `MENU_AI_URL`, `ORDERS_URL`, `BILLING_URL` con las URLs HTTPS de Render y `CLIENT_ORIGIN` o `CLIENT_ORIGINS` con el dominio de Vercel (separados por coma).
4. En Vercel importa el repositorio, usa la raíz como Root Directory, build `npm install` seguido por `npm run build --workspace client`, y output `client/dist`. Define `VITE_API_URL=https://TU-GATEWAY.onrender.com/api`, opcionalmente `VITE_PUBLIC_URL=https://TU-WEB.vercel.app`, y `VITE_YAPE_PHONE`/`VITE_YAPE_QR_VALUE` si mostrarás tus datos oficiales.
5. Despliega. Prueba `https://TU-GATEWAY/health` y `/api/platos`; en Vercel abre una mesa con `?mesa=4`. Configura CORS solo para el dominio web publicado.

Cada servicio escucha primero en `PORT` cuando la plataforma lo define y usa sus puertos 4000–4003 como valor local por omisión.
