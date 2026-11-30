import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { ArrowDown, ArrowLeft, ArrowRight, BadgeCheck, Beer, ChefHat, Clock3, CreditCard, Download, FileText, Flame, Leaf, Minus, Plus, Printer, Search, Send, ShoppingBag, Sparkles, Star, Utensils, X } from 'lucide-react';
import Logo from './Logo.jsx';
import { API_BASE_URL } from './config.js';

const categories = ['Todos', 'Cervezas', 'Piqueos', 'Fondos', 'Bebidas', 'Postres', 'Combos'];
const adminCategories = ['Cervezas', 'Piqueos', 'Entradas', 'Fondos', 'Bebidas', 'Postres', 'Combos'];
const currency = n => `S/ ${Number(n || 0).toFixed(2)}`;
const imgFallback = 'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=80';
const dishStock = dish => Math.max(0, Math.floor(Number(dish?.stock ?? 0)));
const loadStaffSession = () => {
  localStorage.removeItem('beer-creer-admin-pin');
  try {
    const session = JSON.parse(localStorage.getItem('beer-creer-staff-session') || 'null');
    if (session?.token && session?.expiresAt && new Date(session.expiresAt).getTime() > Date.now()) return session;
  } catch {}
  localStorage.removeItem('beer-creer-staff-session');
  return null;
};
const initialMesa = () => { const raw = new URLSearchParams(location.search).get('mesa'); if (raw !== null) { const q = Number(raw); return Number.isInteger(q) && q >= 1 && q <= 12 ? q : 1; } const stored = Number(localStorage.getItem('mesa')); return Number.isInteger(stored) && stored >= 1 && stored <= 12 ? stored : 4; };

function App() {
  const [mesa, setMesa] = useState(initialMesa);
  const [mesasEstado, setMesasEstado] = useState({});
  const [platos, setPlatos] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [categoria, setCategoria] = useState('Todos'); const [busqueda, setBusqueda] = useState(''); const [seleccionado, setSeleccionado] = useState(null);
  const [carrito, setCarrito] = useState(() => JSON.parse(localStorage.getItem(`carrito-${initialMesa()}`) || '[]'));
  const [cobroAlEnviar, setCobroAlEnviar] = useState(true); const [prepayPedidoIds, setPrepayPedidoIds] = useState(null);
  const [tab, setTab] = useState('carta'); const [chatOpen, setChatOpen] = useState(false); const [chat, setChat] = useState([]); const [pregunta, setPregunta] = useState(''); const [pensando, setPensando] = useState(false);
  const [nota, setNota] = useState(''); const [extras, setExtras] = useState([]); const [pedidos, setPedidos] = useState([]); const [comprobantes, setComprobantes] = useState([]);
  const [pagoOpen, setPagoOpen] = useState(false); const [metodoPago, setMetodoPago] = useState('yape'); const [tipoDocumento, setTipoDocumento] = useState('boleta'); const [propinaPct, setPropinaPct] = useState(0);
  const [docForm, setDocForm] = useState({ dni: '', nombre: '', ruc: '', razonSocial: '', direccionFiscal: '' }); const [codigoOperacion, setCodigoOperacion] = useState('');
  const [cardForm, setCardForm] = useState({ numero: '', vencimiento: '', cvv: '', titular: '' });
  const [comprobanteActual, setComprobanteActual] = useState(null); const [toast, setToast] = useState('');
  const [orderConfirmation, setOrderConfirmation] = useState(null);
  const [aiRecommendations, setAiRecommendations] = useState(null);
  const [aiRecommendationMessage, setAiRecommendationMessage] = useState('');
  const [numeroMesas, setNumeroMesas] = useState(12); const [baseUrl, setBaseUrl] = useState(import.meta.env.VITE_PUBLIC_URL?.trim() || window.location.origin); const qrRefs = useRef({});
  const [staffSession, setStaffSession] = useState(loadStaffSession);
  const [adminPinDraft, setAdminPinDraft] = useState(''); const [adminLoginOpen, setAdminLoginOpen] = useState(false); const [adminError, setAdminError] = useState('');
  const [adminPlatos, setAdminPlatos] = useState([]); const [adminLoading, setAdminLoading] = useState(false);
  const [staffOrders, setStaffOrders] = useState([]); const [staffActivity, setStaffActivity] = useState([]); const [staffReceipts, setStaffReceipts] = useState([]); const [staffActivityLoading, setStaffActivityLoading] = useState(false);
  const previousStates = useRef({});
  const yapePhone = import.meta.env.VITE_YAPE_PHONE || '';
  const yapeQR = import.meta.env.VITE_YAPE_QR_VALUE || '';

  const api = async (path, options = {}) => {
    const response = await fetch(`${API_BASE_URL}${path}`, { headers: { 'Content-Type': 'application/json' }, ...options });
    const data = await response.json();
    if (!response.ok) { const error = new Error(data.error || 'No se pudo completar la solicitud.'); error.status = response.status; throw error; }
    return data;
  };
  const staffApi = async (path, options = {}, session = staffSession) => {
    if (!session?.token) throw new Error('Inicia sesión como personal autorizado para continuar.');
    try { return await api(path, {
    ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers, Authorization: `Bearer ${session.token}` }
    }); } catch (error) {
      if (error.status === 401) { localStorage.removeItem('beer-creer-staff-session'); setStaffSession(null); setAdminPlatos([]); setTab('carta'); notify('La sesión de personal expiró. Vuelve a ingresar.'); }
      throw error;
    }
  };
  const loadAdminMenu = async (session = staffSession) => {
    setAdminLoading(true);
    try { setAdminPlatos(await staffApi('/platos/admin', {}, session)); }
    catch (e) { notify(e.message); }
    finally { setAdminLoading(false); }
  };
  const loadStaffActivity = async (session = staffSession) => {
    setStaffActivityLoading(true);
    try {
      const [orders, activity, receipts] = await Promise.all([
        staffApi('/pedidos/admin', {}, session),
        staffApi('/pedidos/admin/actividad', {}, session),
        staffApi('/comprobantes', {}, session)
      ]);
      setStaffOrders(Array.isArray(orders) ? orders : []); setStaffActivity(Array.isArray(activity) ? activity : []); setStaffReceipts(Array.isArray(receipts) ? receipts : []);
    } catch (e) { notify(e.message); }
    finally { setStaffActivityLoading(false); }
  };
  const loginAdmin = async e => {
    e.preventDefault();
    const pin = adminPinDraft.trim();
    try {
      const result = await api('/platos/admin/login', { method: 'POST', body: JSON.stringify({ pin }) });
      const session = { token: result.token, role: result.role, displayName: result.displayName, expiresAt: result.expiresAt };
      localStorage.setItem('beer-creer-staff-session', JSON.stringify(session)); setStaffSession(session); setAdminPinDraft(''); setAdminError(''); setAdminLoginOpen(false);
      await loadStaffActivity(session); if (['admin', 'manager'].includes(session.role)) await loadAdminMenu(session); setTab('admin');
    } catch (error) { setAdminError(error.message); }
  };
  const logoutStaff = async () => {
    try { await staffApi('/platos/admin/logout', { method: 'POST' }); } catch {}
    localStorage.removeItem('beer-creer-staff-session'); setStaffSession(null); setAdminPlatos([]); setStaffOrders([]); setStaffActivity([]); setStaffReceipts([]); setTab('carta'); notify('Sesión de personal cerrada');
  };
  const saveAdminDish = async (dish, id) => {
    await staffApi(id ? `/platos/${id}` : '/platos', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(dish) });
    await Promise.all([loadAdminMenu(), loadMenu()]); notify(id ? 'Plato actualizado' : 'Plato agregado');
  };
  const deleteAdminDish = async id => {
    await staffApi(`/platos/${id}`, { method: 'DELETE' });
    await Promise.all([loadAdminMenu(), loadMenu()]); notify('Plato eliminado');
  };
  const toggleAdminDish = async (dish, field) => {
    await staffApi(`/platos/${dish._id}`, { method: 'PATCH', body: JSON.stringify({ [field]: !dish[field] }) });
    await Promise.all([loadAdminMenu(), loadMenu()]);
  };
  const updateAdminStock = async (dish, stock) => {
    const nextStock = Math.max(0, Math.floor(Number(stock)) || 0);
    await staffApi(`/platos/${dish._id}`, { method: 'PATCH', body: JSON.stringify({ stock: nextStock }) });
    await Promise.all([loadAdminMenu(), loadMenu()]);
    notify(nextStock === 0 ? 'Plato marcado como agotado' : 'Stock actualizado');
  };
  const notify = message => { setToast(message); setTimeout(() => setToast(''), 2600); };
  const loadTableStatus = useCallback(async () => {
    try {
      const data = await api('/pedidos/mesas/status');
      setMesasEstado(Object.fromEntries((data.mesas || []).map(item => [item.numeroMesa, Boolean(item.ocupada)])));
    } catch {}
  }, []);
  const releaseTable = async numeroMesa => {
    try {
      await staffApi(`/pedidos/mesas/${numeroMesa}/liberar`, { method: 'POST' });
      await loadTableStatus();
      await loadStaffActivity();
      notify(`Mesa ${numeroMesa} liberada.`);
    } catch (e) { notify(e.message); }
  };
  const loadMenu = useCallback(async () => { setLoading(true); setError(''); try { setPlatos(await api('/platos')); } catch (e) { setError(e.message); } finally { setLoading(false); } }, []);
  useEffect(() => { loadMenu(); }, [loadMenu]);
  useEffect(() => { loadTableStatus(); const timer = setInterval(loadTableStatus, 4000); return () => clearInterval(timer); }, [loadTableStatus]);
  useEffect(() => { api('/configuracion').then(config => setCobroAlEnviar(config.cobroAlEnviar !== false)).catch(() => {}); }, []);
  useEffect(() => { localStorage.setItem('mesa', String(mesa)); localStorage.setItem(`carrito-${mesa}`, JSON.stringify(carrito)); const u = new URL(location.href); u.searchParams.set('mesa', mesa); history.replaceState({}, '', u); }, [mesa, carrito]);

  const visible = useMemo(() => platos.filter(p => p.disponible !== false && (categoria === 'Todos' || p.categoria === categoria || (categoria === 'Piqueos' && p.categoria === 'Entradas')) && `${p.nombre} ${p.descripcion} ${(p.ingredientes || []).join(' ')}`.toLowerCase().includes(busqueda.toLowerCase())), [platos, categoria, busqueda]);
  const mesaOcupada = Boolean(mesasEstado[mesa]);
  const totalItems = carrito.reduce((s, i) => s + i.cantidad, 0);
  const subtotalCarrito = carrito.reduce((s, i) => s + i.precio * i.cantidad, 0);
  const pedidosPendientes = pedidos.filter(p => p.estadoPago !== 'pagado');
  const pedidosClienteActivos = pedidos.filter(p => !['entregado'].includes(p.estado));
  const pedidosCocinaActivos = pedidos.filter(p => ['en_preparacion', 'listo', 'recibido'].includes(p.estado));
  const pedidosParaCobrar = prepayPedidoIds ? pedidosPendientes.filter(p => prepayPedidoIds.includes(p._id)) : pedidosPendientes;
  const subtotal = pedidosParaCobrar.reduce((s, p) => s + Number(p.total || 0), 0);
  const igv = Math.round(subtotal * .18 * 100) / 100;
  const propina = Math.round(subtotal * propinaPct) / 100;
  const totalPagar = Math.round((subtotal + igv + propina) * 100) / 100;

  const addItem = (plato, opts = {}) => {
    const stock = dishStock(plato);
    if (!stock) return notify(`${plato.nombre} está agotado.`);
    const currentQuantity = carrito.filter(item => item.platoId === plato._id).reduce((sum, item) => sum + item.cantidad, 0);
    if (currentQuantity >= stock) return notify(`Solo quedan ${stock} unidad(es) de ${plato.nombre}.`);
    setCarrito(current => {
      const currentQuantity = current.filter(item => item.platoId === plato._id).reduce((sum, item) => sum + item.cantidad, 0);
      if (currentQuantity >= stock) return current;
      const key = `${plato._id}-${(opts.extras || []).join('|')}`;
      const existing = current.find(i => i.key === key);
      return existing ? current.map(i => i.key === key ? { ...i, cantidad: i.cantidad + 1, nota: opts.nota || i.nota } : i) : [...current, { key, platoId: plato._id, nombre: plato.nombre, precio: plato.precio, cantidad: 1, extras: opts.extras || [], nota: opts.nota || '' }];
    });
    setSeleccionado(null); setNota(''); setExtras([]); setTab('pedido'); notify('Agregado al pedido');
  };
  const addRecommendedItems = items => {
    setCarrito(current => items.filter(plato => dishStock(plato) > 0).reduce((all, plato) => {
      const key = `${plato._id}-`;
      const existing = all.find(i => i.key === key);
      const currentQuantity = all.filter(item => item.platoId === plato._id).reduce((sum, item) => sum + item.cantidad, 0);
      if (currentQuantity >= dishStock(plato)) return all;
      return existing ? all.map(i => i.key === key ? { ...i, cantidad: i.cantidad + 1 } : i) : [...all, { key, platoId: plato._id, nombre: plato.nombre, precio: plato.precio, cantidad: 1, extras: [], nota: '' }];
    }, current));
    const availableItems = items.filter(item => dishStock(item) > 0);
    setAiRecommendations(null); setTab('pedido'); notify(availableItems.length === 1 ? 'Agregado al pedido' : `${availableItems.length} recomendaciones agregadas al pedido`);
  };
  const changeQty = (key, delta) => setCarrito(items => items.map(i => i.key === key ? { ...i, cantidad: i.cantidad + delta } : i).filter(i => i.cantidad > 0));
  const loadOrders = async (mesaNum = mesa) => { try { setPedidos(await api(`/pedidos?mesa=${mesaNum}`)); } catch (e) { notify(e.message); } };
  const loadKitchenOrders = async () => { try { setPedidos(await staffApi('/pedidos/admin')); } catch (e) { notify(e.message); } };
  useEffect(() => {
    const refresh = async () => {
      try {
        const rows = tab === 'cocina' ? await staffApi('/pedidos/admin') : await api(`/pedidos?mesa=${mesa}`);
        if (tab === 'cocina') for (const p of rows) if (p.estado === 'listo' && previousStates.current[p._id] === 'en_preparacion') notify(`Mozo: mesa ${p.numeroMesa} está lista para recoger.`);
        if (tab !== 'cocina') for (const p of rows) if (p.estado === 'listo' && previousStates.current[p._id] === 'en_preparacion') notify(`¡Tu pedido está listo en la mesa ${mesa}!`);
        previousStates.current = Object.fromEntries(rows.map(p => [p._id, p.estado])); setPedidos(rows);
      } catch {}
    };
    const timer = setInterval(refresh, 4000); return () => clearInterval(timer);
  }, [tab, mesa, staffSession?.token]);
  const sendOrder = async () => {
    if (!carrito.length) return;
    if (mesaOcupada) return notify('Esta mesa se encuentra ocupada hasta que finalice su consumo actual.');
    try {
      const order = await api('/pedidos', { method: 'POST', body: JSON.stringify({ numeroMesa: mesa, items: carrito }) });
      await loadTableStatus();
      setCarrito([]); setPedidos(current => [order, ...current.filter(p => p._id !== order._id)]); setTab('pedido');
      if (cobroAlEnviar) { setPrepayPedidoIds([order._id]); setPagoOpen(true); notify(`Pedido recibido. Completa el pago para enviarlo a preparación.`); }
      else setOrderConfirmation({ minutes: order.tiempoEstimadoMinutos || 15 });
    } catch (e) { notify(e.message); }
  };
  const setOrderStatus = async (id, estado) => { try { const updated = await staffApi(`/pedidos/${id}/estado`, { method: 'PATCH', body: JSON.stringify({ estado }) }); await loadKitchenOrders(); await loadStaffActivity(); notify('Estado actualizado'); return updated; } catch (e) { notify(e.message); return null; } };
  const updatePendingOrder = async (pedido, items) => {
    try {
      if (!items.length) {
        if (!window.confirm('Este es el último plato. ¿Quieres cancelar todo el pedido?')) return;
        await api(`/pedidos/${pedido._id}`, { method: 'DELETE' });
        setPedidos(rows => rows.filter(p => p._id !== pedido._id)); notify('Pedido cancelado antes del pago'); return;
      }
      const updated = await api(`/pedidos/${pedido._id}`, { method: 'PATCH', body: JSON.stringify({ items }) });
      setPedidos(rows => rows.map(p => p._id === updated._id ? updated : p)); notify('Pedido actualizado');
    } catch (e) { notify(e.message); await loadOrders(); }
  };
  const cancelPendingOrder = async pedido => {
    if (!window.confirm(`¿Cancelar el pedido #${pedido._id.slice(-5)} completo?`)) return;
    try { await api(`/pedidos/${pedido._id}`, { method: 'DELETE' }); setPedidos(rows => rows.filter(p => p._id !== pedido._id)); if (prepayPedidoIds?.includes(pedido._id)) { setPrepayPedidoIds(null); setPagoOpen(false); } notify('Pedido cancelado antes del pago'); }
    catch (e) { notify(e.message); await loadOrders(); }
  };
  const openPayment = async () => { setPrepayPedidoIds(null); try { setPedidos(await api(`/pedidos?mesa=${mesa}`)); } catch {} setPagoOpen(true); };

  const askAssistant = async e => {
    e?.preventDefault(); if (!pregunta.trim() || pensando) return;
    const query = pregunta.trim(); setPregunta(''); setChat(old => [...old, { role: 'user', text: query }]); setPensando(true);
    const historial = [...chat, { role: 'user', text: query }].slice(-8).map(({ role, text, recommendedIds }) => ({ role, text, ...(recommendedIds?.length ? { recommendedIds } : {}) }));
    try { const data = await api('/asistente', { method: 'POST', body: JSON.stringify({ mensaje: query, historial }) }); const choices = data.recomendaciones?.length ? data.recomendaciones : data.platoRecomendado ? [data.platoRecomendado] : []; setChat(old => [...old, { role: 'assistant', text: data.mensaje || 'No encontré una recomendación para esa petición.', picks: choices.slice(1), recommendedIds: choices.map(item => String(item.id || item._id)).filter(Boolean) }]); if (choices.length) { setAiRecommendationMessage(data.mensaje || 'Elegí estas opciones de nuestra carta según lo que pediste.'); setAiRecommendations(choices); } else setAiRecommendations(null); }
    catch (err) { setChat(old => [...old, { role: 'assistant', text: err.message }]); } finally { setPensando(false); }
  };

  const pay = async e => {
    e?.preventDefault();
    if (!pedidosPendientes.length) return notify('No hay consumos pendientes para pagar.');
    if (metodoPago === 'yape' && !codigoOperacion.trim()) return notify('Ingresa el código de operación de Yape.');
    if (metodoPago === 'tarjeta' && (!cardForm.numero.replace(/\s/g, '') || !cardForm.vencimiento || !cardForm.cvv || !cardForm.titular.trim())) return notify('Completa los datos de tarjeta para la simulación.');
    try {
      const result = await api('/pagos', { method: 'POST', body: JSON.stringify({ numeroMesa: mesa, metodoPago, tipoDocumento, propinaPct, documento: docForm, cerrarCuenta: !prepayPedidoIds, ...(prepayPedidoIds ? { pedidoIds: prepayPedidoIds } : {}), ...(metodoPago === 'yape' ? { codigoOperacion } : {}) }) });
      setComprobanteActual(result.comprobante); setPagoOpen(false); setPrepayPedidoIds(null); await loadOrders(); await loadTableStatus();
      const eta = Math.max(0, ...result.pedidos.map(p => p.tiempoEstimadoMinutos || 0));
      if (result.pedidos.some(p => p.estado === 'en_preparacion')) { setTab('pedido'); setOrderConfirmation({ minutes: eta || 15 }); }
      else notify('Comprobante emitido');
    } catch (e2) { notify(e2.message); }
  };
  const downloadQr = mesaNum => {
    const canvas = qrRefs.current[mesaNum]?.querySelector('canvas');
    if (!canvas) return;
    const link = document.createElement('a'); link.download = `beer-creer-mesa-${mesaNum}.png`; link.href = canvas.toDataURL('image/png'); link.click();
  };
  const printTables = () => { document.body.classList.add('print-tables'); window.print(); setTimeout(() => document.body.classList.remove('print-tables'), 1000); };
  const printReceipt = () => { document.body.classList.add('print-receipt'); window.print(); setTimeout(() => document.body.classList.remove('print-receipt'), 1000); };
  const setDocumentType = type => { setTipoDocumento(type); setDocForm({ dni: '', nombre: '', ruc: '', razonSocial: '', direccionFiscal: '' }); };

  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#inicio"><Logo/></a><div className="top-actions"><span className="open-status"><i/> Abierto hoy</span><label className="table-picker"><span>Mesa</span><select value={mesa} onChange={e => { const m = Number(e.target.value); if (mesasEstado[m]) return notify('Esta mesa se encuentra ocupada hasta que finalice su consumo actual.'); setMesa(m); setCarrito(JSON.parse(localStorage.getItem(`carrito-${m}`) || '[]')); }} aria-label="Número de mesa">{Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1} disabled={mesasEstado[i + 1]}>{i + 1} · {mesasEstado[i + 1] ? 'Ocupada' : 'Libre'}</option>)}</select></label><button className="icon-btn bag-btn" onClick={() => setTab('pedido')} aria-label="Ver pedido"><ShoppingBag size={19}/>{totalItems > 0 && <b>{totalItems}</b>}</button></div></header>
    <button className="admin-entry" aria-label={staffSession ? 'Abrir panel del personal' : 'Acceso de administrador'} title={staffSession ? `Personal · ${staffSession.displayName}` : 'Acceso de administrador'} onClick={() => { if (staffSession) { setTab('admin'); loadStaffActivity(); } else { setAdminError(''); setAdminLoginOpen(true); } }}><BadgeCheck size={15}/><span>{staffSession ? 'Personal' : 'Admin'}</span></button>
    <main id="inicio">
      <section className="hero"><div className="hero-copy"><div className="eyebrow"><span/> CERVEZA FRÍA, BUENA COMPAÑÍA</div><h1>Un brindis<br/><em>por el antojo.</em></h1><p>Buenas cervezas, cocina para compartir<br/>y sobremesa sin apuro.</p><div className="hero-meta"><span><Clock3 size={15}/> Cocina abierta · hasta las 10 pm</span><span><Star size={15} fill="currentColor"/> 4.9 <small>(+240 reseñas)</small></span></div></div><div className="hero-photo"><img src="https://images.unsplash.com/photo-1514933651103-005eec06c04b?auto=format&fit=crop&w=1300&q=90"/><div className="photo-note"><span>✳</span><div><b>Buen gusto, buen momento</b><small>Beer &amp; Creer te espera</small></div></div></div><div className="hero-bottom"><span>ESTÁS EN <b>MESA {mesa}</b></span><a href="#menu">DESCUBRIR LA CARTA <ArrowDown size={14}/></a></div></section>
      <nav className="section-tabs"><button className={tab === 'carta' ? 'active' : ''} onClick={() => setTab('carta')}>La carta</button><button className={tab === 'pedido' ? 'active' : ''} onClick={() => setTab('pedido')}>Mi pedido {totalItems > 0 && <span className="tab-count">{totalItems}</span>}</button><button className={tab === 'cocina' ? 'active' : ''} onClick={() => { if (!staffSession) { setAdminError('Ingresa con tu PIN de personal para abrir cocina y barra.'); setAdminLoginOpen(true); return; } setTab('cocina'); loadKitchenOrders(); }}>Cocina / barra</button><button className="account-tab" onClick={openPayment}><CreditCard size={15}/> Cuenta y pago</button></nav>
      {mesaOcupada && <div className="table-occupied-notice" role="alert"><strong>Mesa {mesa} ocupada</strong><span>Esta mesa se encuentra ocupada hasta que finalice su consumo actual.</span></div>}
      {tab === 'carta' && <section id="menu" className="menu-section"><div className="section-heading"><div><div className="eyebrow">CERVEZA, COCINA Y BUENA MESA</div><h2>¿Qué se te antoja?</h2><p>Para brindar, picar y quedarte un ratito más.</p></div><div className="menu-search"><Search size={17}/><input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Busca tu favorito..."/></div></div><div className="filters">{categories.map(c => <button key={c} onClick={() => setCategoria(c)} className={categoria === c ? 'selected' : ''}>{c}</button>)}</div>{error && <div className="error-box">{error} <button onClick={loadMenu}>Reintentar</button></div>}{loading ? <div className="dish-grid">{Array.from({ length: 6 }, (_, i) => <div className="skeleton" key={i}><div/><span/><span/></div>)}</div> : <div className="dish-grid">{visible.map((p, i) => <DishCard key={p._id} dish={p} onClick={() => { if (!dishStock(p)) return; setSeleccionado(p); setNota(''); setExtras([]); }} featured={i === 0}/>)}</div>}{!loading && !visible.length && <EmptyState title="No encontramos ese antojo" text="Prueba con otro nombre o categoría."/>}<div className="chef-note"><span className="chef-icon"><ChefHat size={19}/></span><p><b>¿No sabes qué elegir?</b><br/>Cuéntanos qué te gusta y encontramos algo para ti.</p><button onClick={() => setChatOpen(true)}>Hablar con el asistente <ArrowRight size={15}/></button></div></section>}
      {tab === 'pedido' && <section className="content-panel"><div className="section-heading"><div><div className="eyebrow">TU MESA, TU RITMO</div><h2>Mis pedidos</h2><p>Mesa {mesa} · Estado actualizado automáticamente.</p></div><button className="text-link" onClick={() => setTab('carta')}><ArrowLeft size={15}/> La carta</button></div>{pedidosClienteActivos.map(p => <div className="order-card client-order" key={p._id}><div className="order-top"><b>Pedido #{p._id.slice(-5)}</b><span className={`status status-${p.estado}`}>{p.estado === 'pendiente_pago' ? 'pendiente de pago' : p.estado.replace('_', ' ')}</span></div><p>{p.items.map(i => `${i.cantidad} × ${i.nombre}`).join(' · ')}</p>{p.estado === 'pendiente_pago' && p.estadoPago !== 'pagado' && <div className="pending-edit-list"><b>Editar antes de pagar</b>{p.items.map((item, index) => <div className="pending-edit-row" key={`${item.platoId}-${index}`}><span>{item.nombre}<small>{currency(item.precio)} c/u</small></span><button type="button" aria-label={`Disminuir cantidad de ${item.nombre}`} title="Disminuir cantidad" onClick={() => { const items = p.items.map((x, n) => n === index ? { ...x, cantidad: x.cantidad - 1 } : x).filter(x => x.cantidad > 0); updatePendingOrder(p, items); }}><Minus size={14}/></button><strong aria-label={`Cantidad: ${item.cantidad}`}>{item.cantidad}</strong><button type="button" aria-label={`Aumentar cantidad de ${item.nombre}`} title="Aumentar cantidad" onClick={() => { if (item.cantidad >= 20) return notify('Máximo 20 unidades por plato'); updatePendingOrder(p, p.items.map((x, n) => n === index ? { ...x, cantidad: x.cantidad + 1 } : x)); }}><Plus size={14}/></button><button type="button" className="remove-order-item" aria-label={`Quitar ${item.nombre}`} title={`Quitar ${item.nombre}`} onClick={() => updatePendingOrder(p, p.items.filter((_, n) => n !== index))}><X size={14}/><span>Quitar</span></button></div>)}<div className="pending-edit-actions"><b>Total: {currency(p.total)}</b><button className="text-link danger-link" onClick={() => cancelPendingOrder(p)}>Cancelar pedido completo</button></div></div>}<div className="order-foot"><small>{p.estado === 'pendiente_pago' ? 'Completa el pago para iniciar preparación' : `Estimado ${p.tiempoEstimadoMinutos || 15} min · espere por favor`}</small>{p.estado === 'pendiente_pago' && p.estadoPago !== 'pagado' && <button className="text-link" onClick={() => { setPrepayPedidoIds([p._id]); setPagoOpen(true); }}>Pagar y enviar</button>}</div></div>)}{carrito.length ? <><h3 className="cart-subheading">Adicionales por enviar</h3><div className="cart-list">{carrito.map(i => <div className="cart-row" key={i.key}><div className="cart-dish"><b>{i.nombre}</b><small>{i.extras.join(' · ') || 'Preparado con cariño'}{i.nota && ` · ${i.nota}`}</small></div><div className="qty"><button type="button" onClick={() => changeQty(i.key, -1)} aria-label={`Disminuir cantidad de ${i.nombre}`} title="Disminuir cantidad"><Minus size={14}/></button><span aria-label={`Cantidad: ${i.cantidad}`}>{i.cantidad}</span><button type="button" onClick={() => changeQty(i.key, 1)} aria-label={`Aumentar cantidad de ${i.nombre}`} title="Aumentar cantidad"><Plus size={14}/></button></div><b>{currency(i.precio * i.cantidad)}</b><button type="button" className="cart-remove" onClick={() => changeQty(i.key, -i.cantidad)} aria-label={`Quitar ${i.nombre} del pedido`} title={`Quitar ${i.nombre}`}><X size={15}/><span>Quitar</span></button></div>)}</div><div className="cart-total"><span>Subtotal adicional</span><b>{currency(subtotalCarrito)}</b></div><button className="primary-btn wide" onClick={sendOrder}>Pedir adicional · {currency(subtotalCarrito)} <ArrowRight size={17}/></button></> : <div className="more-order"><p>{pedidosClienteActivos.length ? '¿Te provoca algo más?' : 'Todavía no hay pedidos en esta mesa.'}</p><button className="secondary-btn" onClick={() => setTab('carta')}>Pedir algo más <ArrowRight size={15}/></button></div>}</section>}
      {tab === 'cocina' && staffSession && <section className="content-panel"><div className="section-heading"><div><div className="eyebrow">VISTA DEL PERSONAL · {staffSession.displayName}</div><h2>Cocina y barra</h2><p>Pedidos en preparación y alertas de platos listos.</p></div><button className="text-link" onClick={loadKitchenOrders}>Actualizar <ArrowRight size={15}/></button></div><div className="order-list">{pedidosCocinaActivos.map(p => <div className="order-card" key={p._id}><div className="order-top"><b>Mesa {p.numeroMesa} · #{p._id.slice(-5)}</b><span className={`status status-${p.estado}`}>{p.estado.replace('_', ' ')}</span></div><p>{p.items.map(i => `${i.cantidad} × ${i.nombre}${i.nota ? ` (${i.nota})` : ''}`).join(' · ')}</p><div className="order-foot"><small>⏱ {p.tiempoEstimadoMinutos || 15} min · {new Date(p.fecha).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}</small>{['admin', 'manager', 'waiter', 'kitchen'].includes(staffSession.role) && <select value={p.estado} onChange={e => setOrderStatus(p._id, e.target.value)} aria-label="Actualizar estado del pedido">{[['recibido','Recibido'],['en_preparacion','En preparación'],['listo','Listo'],['entregado','Entregado']].map(([v,l]) => <option value={v} key={v}>{l}</option>)}</select>}</div></div>)}{!pedidosCocinaActivos.length && <EmptyPanel title="Sin pedidos en curso" text="Los pedidos pagados aparecerán aquí automáticamente." action="Actualizar" onClick={loadKitchenOrders}/>}</div></section>}
      {tab === 'admin' && staffSession?.token && <section className="content-panel staff-panel"><StaffPanel session={staffSession} dishes={adminPlatos} orders={staffOrders} activity={staffActivity} receipts={staffReceipts} menuLoading={adminLoading} activityLoading={staffActivityLoading} canManageMenu={['admin', 'manager'].includes(staffSession.role)} canReleaseTables={['admin', 'manager'].includes(staffSession.role)} tables={{ numeroMesas, setNumeroMesas, baseUrl, setBaseUrl, qrRefs, printTables, downloadQr, mesasEstado, onReleaseTable: releaseTable }} onRefreshMenu={() => loadAdminMenu()} onRefreshActivity={() => loadStaffActivity()} onSaveDish={saveAdminDish} onDeleteDish={deleteAdminDish} onToggleDish={toggleAdminDish} onStockChange={updateAdminStock} onSetOrderStatus={setOrderStatus} onLogout={logoutStaff}/></section>}
    </main>
    <footer><a className="brand footer-brand" href="#inicio"><Logo compact/></a><span>Cerveza fría, cocina para compartir. <span className="footer-dot">✳</span></span><span>¿Necesitas algo? <b>Levanta la mano</b></span></footer>
    {totalItems > 0 && tab !== 'pedido' && <button className="mobile-cart" onClick={() => setTab('pedido')}><span><ShoppingBag size={18}/> Tu pedido <b>{totalItems}</b></span><b>{currency(subtotalCarrito)} <ArrowRight size={15}/></b></button>}
    <button className="assistant-fab" onClick={() => setChatOpen(true)}><Sparkles size={18}/><span>Asistente IA</span></button>
    {adminLoginOpen && <div className="overlay" onMouseDown={e => e.target === e.currentTarget && setAdminLoginOpen(false)}><form className="admin-login-modal" onSubmit={loginAdmin}><button type="button" className="close-btn" onClick={() => setAdminLoginOpen(false)} aria-label="Cerrar"><X size={20}/></button><div className="eyebrow">ACCESO RESTRINGIDO</div><h2>Personal Beer &amp; Creer</h2><p>Ingresa el PIN asignado por el administrador. Este acceso es solo para trabajadores.</p><label className="field-label">PIN de personal<input type="password" autoComplete="current-password" value={adminPinDraft} onChange={e => setAdminPinDraft(e.target.value)} required autoFocus/></label>{adminError && <p className="admin-error">{adminError}</p>}<button className="primary-btn wide" type="submit">Ingresar</button></form></div>}
    {seleccionado && <div className="overlay" onMouseDown={e => e.target === e.currentTarget && setSeleccionado(null)}><DishModal dish={seleccionado} mesa={mesa} extras={extras} setExtras={setExtras} nota={nota} setNota={setNota} onClose={() => setSeleccionado(null)} onAdd={() => addItem(seleccionado, { extras, nota })}/></div>}
    {chatOpen && <div className="chat-window"><div className="chat-head"><span className="ai-avatar"><Sparkles size={16}/></span><div><b>Tu anfitrión de sabores</b><small>Asistente de Beer &amp; Creer</small></div><button onClick={() => setChatOpen(false)} aria-label="Cerrar"><X size={18}/></button></div><div className="chat-body">{!chat.length && <div className="welcome-ai"><span>✳</span><h3>¿Qué se te antoja?</h3><p>Cuéntame tus gustos, presupuesto, tiempo o para cuántas personas y lo comparo con toda nuestra carta.</p><div>{['Algo fresco y ligero', 'Piqueos para compartir', 'Una cerveza con algo crocante'].map(x => <button key={x} onClick={() => setPregunta(x)}>{x} <ArrowRight size={13}/></button>)}</div></div>}{chat.map((m, i) => <div className={`chat-message ${m.role}`} key={i}><p>{m.text}</p>{m.picks?.map(p => <div className="ai-pick" key={p._id}><img src={p.imagen || imgFallback}/><div><b>{p.nombre}</b><small>{p.descripcion}</small><strong>{currency(p.precio)}</strong></div><button onClick={() => addItem(p)} aria-label={`Agregar ${p.nombre}`}><Plus size={16}/></button></div>)}</div>)}{pensando && <div className="typing"><i/><i/><i/></div>}</div><form className="chat-input" onSubmit={askAssistant}><input placeholder="Cuéntame qué te provoca..." value={pregunta} onChange={e => setPregunta(e.target.value)}/><button disabled={!pregunta.trim() || pensando} aria-label="Enviar"><Send size={17}/></button></form></div>}
    {pagoOpen && <div className="overlay" onMouseDown={e => e.target === e.currentTarget && setPagoOpen(false)}><div className="account-modal payment-modal"><button className="close-btn" onClick={() => setPagoOpen(false)} aria-label="Cerrar"><X size={20}/></button><div className="eyebrow">MESA {mesa} · BEER &amp; CREER</div><h2>Cuenta y pago</h2><div className="bill-orders">{pedidosPendientes.map(p => <div className="bill-order" key={p._id}><small>Pedido #{p._id.slice(-5)}</small>{p.items.map((i, n) => <div key={n}><span>{i.cantidad} × {i.nombre}</span><span>{currency(i.precio * i.cantidad)}</span></div>)}</div>)}</div>{!pedidosPendientes.length && <p className="payment-empty">No hay consumos pendientes para la mesa {mesa}.</p>}<div className="bill-math"><span>Subtotal <b>{currency(subtotal)}</b></span><span>IGV (18%) <b>{currency(igv)}</b></span><span className="tip-math">Propina {propinaPct}% <b>{currency(propina)}</b></span><strong>Total <b>{currency(totalPagar)}</b></strong></div>
      <form onSubmit={pay}>
        <div className="tip-select"><b>Propina</b><div>{[0, 5, 10].map(n => <button type="button" className={propinaPct === n ? 'chosen' : ''} key={n} onClick={() => setPropinaPct(n)}>{n}%</button>)}</div></div>
        <label className="field-label">Comprobante<select value={tipoDocumento} onChange={e => setDocumentType(e.target.value)}><option value="boleta">Boleta de Venta</option><option value="factura">Factura Electrónica</option></select></label>
        {tipoDocumento === 'boleta' ? <div className="form-grid"><label className="field-label">DNI (opcional)<input inputMode="numeric" maxLength="8" value={docForm.dni} onChange={e => setDocForm({ ...docForm, dni: e.target.value.replace(/\D/g, '').slice(0, 8) })} placeholder="8 dígitos"/></label><label className="field-label">Nombre (opcional)<input value={docForm.nombre} onChange={e => setDocForm({ ...docForm, nombre: e.target.value })} placeholder="Nombre y apellido"/></label></div> : <div className="form-grid"><label className="field-label">RUC<input inputMode="numeric" maxLength="11" required value={docForm.ruc} onChange={e => setDocForm({ ...docForm, ruc: e.target.value.replace(/\D/g, '').slice(0, 11) })} placeholder="11 dígitos"/></label><label className="field-label">Razón social<input required value={docForm.razonSocial} onChange={e => setDocForm({ ...docForm, razonSocial: e.target.value })}/></label><label className="field-label full-field">Dirección fiscal<input required value={docForm.direccionFiscal} onChange={e => setDocForm({ ...docForm, direccionFiscal: e.target.value })}/></label></div>}
        <div className="pay-methods"><button type="button" className={metodoPago === 'yape' ? 'chosen' : ''} onClick={() => setMetodoPago('yape')}>Yape</button><button type="button" className={metodoPago === 'tarjeta' ? 'chosen' : ''} onClick={() => setMetodoPago('tarjeta')}>Tarjeta</button><button type="button" className={metodoPago === 'efectivo' ? 'chosen' : ''} onClick={() => setMetodoPago('efectivo')}>Efectivo</button></div>
        {metodoPago === 'yape' && <div className="method-panel yape-panel"><div className="yape-qr">{yapeQR ? <QRCodeCanvas value={yapeQR} size={132} level="H" includeMargin/> : <div className="qr-placeholder"><QRCodeCanvas value="BEER_AND_CREER_YAPE_CONFIGURAR_QR" size={116} level="H" includeMargin/><small>Configura el QR oficial en .env</small></div>}</div><div className="yape-info"><b>Yapea el monto exacto</b><strong>{currency(totalPagar)}</strong><small>Número: {yapePhone || 'Configura VITE_YAPE_PHONE'}</small><label className="field-label">Código de operación<input required value={codigoOperacion} onChange={e => setCodigoOperacion(e.target.value)} placeholder="Ej. 123456789"/></label></div></div>}
        {metodoPago === 'tarjeta' && <div className="method-panel form-grid"><label className="field-label full-field">Número de tarjeta<input autoComplete="cc-number" inputMode="numeric" maxLength="23" value={cardForm.numero} onChange={e => setCardForm({ ...cardForm, numero: e.target.value.replace(/[^\d ]/g, '').slice(0, 23) })} placeholder="0000 0000 0000 0000"/></label><label className="field-label">Vencimiento<input autoComplete="cc-exp" maxLength="5" value={cardForm.vencimiento} onChange={e => setCardForm({ ...cardForm, vencimiento: e.target.value })} placeholder="MM/AA"/></label><label className="field-label">CVV<input autoComplete="cc-csc" inputMode="numeric" maxLength="4" value={cardForm.cvv} onChange={e => setCardForm({ ...cardForm, cvv: e.target.value.replace(/\D/g, '') })} placeholder="•••"/></label><label className="field-label full-field">Titular<input autoComplete="cc-name" value={cardForm.titular} onChange={e => setCardForm({ ...cardForm, titular: e.target.value })} placeholder="Como aparece en la tarjeta"/></label></div>}
        {metodoPago === 'efectivo' && <p className="method-panel cash-panel">El personal confirmará el pago en efectivo en tu mesa. Total: <b>{currency(totalPagar)}</b></p>}
        <p className="demo-note">Modo local de demostración. No se procesan ni almacenan datos de tarjeta. Para cobros reales, integra un proveedor de pagos.</p>
        <button className="primary-btn wide" type="submit" disabled={!pedidosPendientes.length}>Confirmar pago · {currency(totalPagar)} <CreditCard size={17}/></button>
      </form></div></div>}
    {comprobanteActual && <div className="overlay"><div className="receipt-modal"><Logo/><span className="receipt-check"><BadgeCheck size={30}/></span><div className="eyebrow">COMPROBANTE EMITIDO</div><h2>¡Gracias por tu visita!</h2><p>{comprobanteActual.tipoDocumento === 'factura' ? 'Factura Electrónica' : 'Boleta de Venta'} · {comprobanteActual.serie}</p><p>Mesa {comprobanteActual.numeroMesa} · {new Date(comprobanteActual.fecha).toLocaleString('es-PE')}</p>{comprobanteActual.documento?.ruc && <p className="receipt-customer">RUC {comprobanteActual.documento.ruc} · {comprobanteActual.documento.razonSocial}<br/>{comprobanteActual.documento.direccionFiscal}</p>}{comprobanteActual.documento?.dni && <p className="receipt-customer">DNI {comprobanteActual.documento.dni} · {comprobanteActual.documento.nombre}</p>}<div className="receipt-items">{(comprobanteActual.items || []).map((i, idx) => <span key={idx}>{i.cantidad} × {i.nombre}<b>{currency(i.total)}</b></span>)}</div><div className="receipt-lines"><span>Subtotal <b>{currency(comprobanteActual.subtotal)}</b></span><span>IGV (18%) <b>{currency(comprobanteActual.igv)}</b></span><span>Propina <b>{currency(comprobanteActual.propina)}</b></span><strong>Total pagado <b>{currency(comprobanteActual.total)}</b></strong></div><p className="review-copy">Pago {comprobanteActual.metodoPago} · Registro local de demostración</p><button className="primary-btn wide" onClick={printReceipt}><Printer size={16}/> Imprimir / Guardar PDF</button><button className="text-link centered" onClick={() => setComprobanteActual(null)}>Cerrar comprobante</button></div></div>}
    {aiRecommendations?.length > 0 && <div className="overlay ai-recommendation-overlay" role="dialog" aria-modal="true" aria-labelledby="ai-recommendation-title"><div className="ai-recommendation-modal multi"><button className="close-btn" onClick={() => setAiRecommendations(null)} aria-label="Cerrar recomendaciones"><X size={20}/></button><div className="ai-recommendation-heading"><Logo compact/><div className="eyebrow">RECOMENDACIONES DE TU CARTA</div><h2 id="ai-recommendation-title">Elegidas para ti</h2><p>{aiRecommendationMessage}</p></div><div className="ai-recommendation-grid">{aiRecommendations.map((dish, index) => <article className={`ai-recommendation-card ${index === 0 ? 'primary-pick' : ''}`} key={dish._id || dish.id}><div className="ai-card-image"><img src={dish.imagen || imgFallback} onError={e => { e.currentTarget.src = imgFallback; }}/><span>{dish.categoria}</span></div><div className="ai-card-content"><h3>{dish.nombre}</h3><p>{dish.motivo || dish.razon || dish.descripcion}</p><div className="ai-card-meta"><strong>{currency(dish.precio)}</strong><span><Clock3 size={13}/> {dish.tiempoPreparacion || 15} min</span></div><button className="secondary-btn" onClick={() => addRecommendedItems([dish])}>Agregar este plato <Plus size={14}/></button></div></article>)}</div><div className="ai-recommendation-footer"><button className="primary-btn" onClick={() => addRecommendedItems(aiRecommendations)}>Agregar todos <ShoppingBag size={15}/></button><button className="secondary-btn" onClick={() => setAiRecommendations(null)}>Seguir viendo</button></div></div></div>}
    {toast && <div className="toast"><BadgeCheck size={17}/>{toast}</div>}
    {orderConfirmation && <div className="overlay order-confirm-overlay" role="dialog" aria-modal="true" aria-labelledby="order-confirm-title"><div style={{ position: 'relative', width: 'min(430px, 100%)', padding: '34px 30px 28px', background: '#fbf6e9', color: '#342719', border: '1px solid #c7974f', borderRadius: 8, boxShadow: '0 24px 80px #17110bbb', textAlign: 'center' }}><button className="close-btn" onClick={() => setOrderConfirmation(null)} aria-label="Cerrar confirmación"><X size={20}/></button><Logo/><span style={{ display: 'grid', placeItems: 'center', width: 58, height: 58, margin: '20px auto 14px', borderRadius: '50%', background: '#eee1c5', color: '#775222' }}><BadgeCheck size={30}/></span><div className="eyebrow">MESA {mesa} · BEER &amp; CREER</div><h2 id="order-confirm-title" style={{ margin: '10px 0', font: '600 27px "Playfair Display", serif' }}>Tu pedido se está preparando, espere por favor</h2><p style={{ margin: '12px 0 24px', color: '#806f51', fontSize: 14 }}>Tiempo estimado: <strong style={{ color: '#49341f' }}>{orderConfirmation.minutes} minutos</strong></p><button className="primary-btn wide" onClick={() => setOrderConfirmation(null)}>Aceptar</button></div></div>}
  </div>;
}

function StaffPanel({ session, dishes, orders, activity, receipts, menuLoading, activityLoading, canManageMenu, canReleaseTables, tables, onRefreshMenu, onRefreshActivity, onSaveDish, onDeleteDish, onToggleDish, onStockChange, onSetOrderStatus, onLogout }) {
  const [section, setSection] = useState('flujo');
  const roleName = { admin: 'Administrador', manager: 'Gerencia', waiter: 'Mozo', kitchen: 'Cocina / barra', cashier: 'Caja' }[session.role] || 'Personal';
  return <div className="admin-panel staff-panel-inner">
    <div className="staff-header"><div><div className="eyebrow">ACCESO INTERNO · {roleName.toUpperCase()}</div><h2>Panel del personal</h2><p>Sesión de {session.displayName}. Información operativa de mesas, pedidos y comprobantes.</p></div><button type="button" className="admin-logout" onClick={onLogout}>Cerrar sesión</button></div>
    <div className="staff-section-tabs"><button className={section === 'flujo' ? 'active' : ''} onClick={() => { setSection('flujo'); onRefreshActivity(); }}>Pedidos y actividad</button>{canManageMenu && <button className={section === 'menu' ? 'active' : ''} onClick={() => { setSection('menu'); onRefreshMenu(); }}>Carta y menú del día</button>}<button className={section === 'qr' ? 'active' : ''} onClick={() => setSection('qr')}>Mesas y QR</button></div>
    {section === 'menu' && canManageMenu ? <AdminPanel dishes={dishes} loading={menuLoading} onRefresh={onRefreshMenu} onSave={onSaveDish} onDelete={onDeleteDish} onToggle={onToggleDish} onStockChange={onStockChange}/> : section === 'qr' ? <TablesQrPanel {...tables} canReleaseTables={canReleaseTables}/> : <StaffActivityPanel orders={orders} activity={activity} receipts={receipts} loading={activityLoading} session={session} onRefresh={onRefreshActivity} onSetOrderStatus={onSetOrderStatus}/>}
  </div>;
}

function TablesQrPanel({ numeroMesas, setNumeroMesas, baseUrl, setBaseUrl, qrRefs, printTables, downloadQr, mesasEstado, onReleaseTable, canReleaseTables }) {
  return <section className="content-panel tables-panel"><div className="section-heading"><div><div className="eyebrow">ACCESO INTERNO · LISTOS PARA ESCANEAR</div><h2>Mesas y QR</h2><p>Genera y descarga un enlace único para cada mesa.</p></div><button className="primary-btn" onClick={printTables}><Printer size={16}/> Imprimir hoja</button></div><div className="table-status-grid">{Array.from({ length: numeroMesas }, (_, idx) => { const n = idx + 1; const ocupada = Boolean(mesasEstado[n]); return <article className={`table-status-card ${ocupada ? 'occupied' : 'free'}`} key={n}><div><strong>Mesa {n}</strong><span>{ocupada ? 'Ocupada' : 'Libre'}</span></div>{ocupada && canReleaseTables && <button className="secondary-btn" onClick={() => onReleaseTable(n)}>Liberar mesa</button>}</article>; })}</div><div className="qr-toolbar"><label>Número de mesas<input type="number" min="1" max="12" value={numeroMesas} onChange={e => setNumeroMesas(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}/></label><label>URL de tu web o red local<input value={baseUrl} onChange={e => setBaseUrl(e.target.value)} placeholder="https://tu-restaurante.com"/></label></div><div className="qr-grid">{Array.from({ length: numeroMesas }, (_, idx) => { const n = idx + 1; const url = `${baseUrl.replace(/\/$/, '')}/?mesa=${n}`; return <article className="qr-card" key={n} ref={el => { qrRefs.current[n] = el; }}><Logo compact/><div className="qr-code"><QRCodeCanvas value={url} size={136} level="H" includeMargin fgColor="#342719" bgColor="#fffdf7"/></div><strong>Mesa {n}</strong><small>Escanea y pide aquí</small><code>?mesa={n}</code><button className="secondary-btn" onClick={() => downloadQr(n)}><Download size={14}/> Descargar PNG</button></article>; })}</div></section>;
}

function StaffActivityPanel({ orders, activity, receipts, loading, session, onRefresh, onSetOrderStatus }) {
  const statusLabels = { pendiente_pago: 'Pendiente de pago', recibido: 'Recibido', en_preparacion: 'En preparación', listo: 'Listo', entregado: 'Entregado' };
  const actionLabels = { pedido_creado: 'Pedido enviado por cliente', pedido_modificado: 'Pedido modificado por cliente', pedido_cancelado: 'Pedido cancelado por cliente', estado_en_preparacion: 'Enviado a preparación', estado_listo: 'Pedido listo', estado_entregado: 'Pedido entregado' };
  const canChange = ['admin', 'manager', 'waiter', 'kitchen'].includes(session.role);
  const money = value => currency(value);
  return <div className="staff-flow"><div className="staff-flow-heading"><div><h3>Supervisión de servicio</h3><p>Pedidos, movimientos registrados y comprobantes recientes.</p></div><button className="secondary-btn" type="button" onClick={onRefresh}>Actualizar / Refrescar</button></div>
    {loading ? <div className="admin-loading">Actualizando información del servicio…</div> : <>
      <section className="staff-data-section"><div className="staff-data-title"><h4>Pedidos ({orders.length})</h4></div>{orders.length ? <div className="staff-order-list">{orders.map(order => <article className="staff-order-card" key={order._id}><div className="staff-order-top"><div><b>Mesa {order.numeroMesa} · Pedido #{String(order._id).slice(-6)}</b><code>{order._id}</code></div><span className={`status status-${order.estado}`}>{statusLabels[order.estado] || order.estado || 'Sin estado'}</span></div><p className="staff-order-items">{(order.items || []).length ? order.items.map((item, index) => <span key={`${item.platoId || item.nombre}-${index}`}>{item.cantidad} × {item.nombre}{item.nota ? ` · ${item.nota}` : ''}</span>) : 'Sin detalle de platos'}</p><div className="staff-order-meta"><span>Total: <b>{money(order.total)}</b></span><span>Cobro: <b>{order.estadoPago || 'Pendiente'}</b></span><span>Preparación: <b>{order.tiempoEstimadoMinutos || '—'} min</b></span><span>Comprobante: <b>{order.comprobanteId ? String(order.comprobanteId).slice(-8) : '—'}</b></span>{order.fecha && <span>{new Date(order.fecha).toLocaleString('es-PE')}</span>}</div>{canChange && order.estadoPago === 'pagado' && ['recibido','en_preparacion','listo'].includes(order.estado) && <label className="staff-state-control">Estado de atención<select value={order.estado} onChange={async e => { const updated = await onSetOrderStatus(order._id, e.target.value); if (updated) await onRefresh(); }}><option value="recibido">Recibido</option><option value="en_preparacion">En preparación</option><option value="listo">Listo</option><option value="entregado">Entregado</option></select></label>}</article>)}</div> : <div className="staff-empty">No hay pedidos para mostrar.</div>}</section>
      <section className="staff-data-section"><div className="staff-data-title"><h4>Acciones de clientes y servicio ({activity.length})</h4></div>{activity.length ? <div className="staff-activity-list">{activity.map((entry, index) => <article className="staff-activity-row" key={entry._id || `${entry.pedidoId}-${entry.fecha}-${index}`}><span className="staff-activity-mark">✳</span><div><b>{actionLabels[entry.accion] || entry.accion || 'Actividad registrada'}</b><p>Mesa {entry.numeroMesa ?? '—'} · Pedido #{String(entry.pedidoId || '').slice(-6) || '—'} · {entry.actor === 'cliente' ? 'Cliente' : `${entry.actor || 'Personal'}${entry.rol ? ` · ${entry.rol}` : ''}`}</p>{entry.items?.length > 0 && <small>{entry.items.map(item => `${item.cantidad} × ${item.nombre}`).join(' · ')}</small>}</div><time>{entry.fecha ? new Date(entry.fecha).toLocaleString('es-PE') : '—'}</time></article>)}</div> : <div className="staff-empty">Aún no hay acciones registradas.</div>}</section>
      <section className="staff-data-section"><div className="staff-data-title"><h4>Comprobantes ({receipts.length})</h4></div>{receipts.length ? <div className="staff-receipt-list">{receipts.map(receipt => <article className="staff-receipt-row" key={receipt._id}><div><b>{receipt.serie || `Comprobante ${String(receipt._id).slice(-6)}`}</b><small>Mesa {receipt.numeroMesa} · {(receipt.tipoDocumento || 'boleta').toUpperCase()} · {receipt.metodoPago || '—'} · {receipt.fecha ? new Date(receipt.fecha).toLocaleString('es-PE') : '—'}</small><small>{(receipt.items || []).map(item => `${item.cantidad} × ${item.nombre}`).join(' · ') || 'Sin detalle'}</small></div><strong>{money(receipt.total)}</strong></article>)}</div> : <div className="staff-empty">Todavía no hay comprobantes emitidos.</div>}</section>
    </>}
  </div>;
}

function AdminPanel({ dishes, loading, onRefresh, onSave, onDelete, onToggle, onStockChange }) {
  const blank = () => ({ nombre: '', descripcion: '', categoria: 'Cervezas', precio: '', imagen: '', ingredientes: '', etiquetas: '', tiempoPreparacion: 15, stock: 10, opciones: [], esMenuDelDia: false, disponible: true });
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const edit = dish => {
    setEditingId(dish._id);
    setForm({ nombre: dish.nombre || '', descripcion: dish.descripcion || '', categoria: dish.categoria || 'Cervezas', precio: dish.precio ?? '', imagen: dish.imagen || '', ingredientes: (dish.ingredientes || []).join(', '), etiquetas: (dish.etiquetas || []).join(', '), tiempoPreparacion: dish.tiempoPreparacion || 15, stock: dishStock(dish), opciones: dish.opciones || [], esMenuDelDia: Boolean(dish.esMenuDelDia), disponible: dish.disponible !== false });
    setError('');
    document.querySelector('.admin-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const submit = async e => {
    e.preventDefault(); setSaving(true); setError('');
    try {
      await onSave({ ...form, precio: Number(form.precio), tiempoPreparacion: Number(form.tiempoPreparacion), stock: dishStock({ stock: form.stock }) }, editingId || null);
      setForm(blank()); setEditingId('');
    } catch (saveError) { setError(saveError.message); }
    finally { setSaving(false); }
  };
  const remove = async dish => {
    if (!window.confirm(`¿Eliminar ${dish.nombre} de la carta?`)) return;
    try { await onDelete(dish._id); if (editingId === dish._id) { setForm(blank()); setEditingId(''); } }
    catch (removeError) { setError(removeError.message); }
  };
  const toggle = async (dish, field) => {
    try { await onToggle(dish, field); }
    catch (toggleError) { setError(toggleError.message); }
  };
  const update = (field, value) => setForm(current => ({ ...current, [field]: value }));
  const changeStock = async (dish, stock) => {
    try { await onStockChange(dish, stock); }
    catch (stockError) { setError(stockError.message); }
  };
  return <>
    <div className="section-heading admin-heading"><div><div className="eyebrow">GESTIÓN DE CARTA</div><h2>Menú del día y platos</h2><p>Administra productos, disponibilidad y destacados del día.</p></div><div className="admin-heading-actions"><button type="button" className="secondary-btn" onClick={onRefresh}>Actualizar lista</button></div></div>
    <form className="admin-form" onSubmit={submit}><div className="admin-form-title"><h3>{editingId ? 'Editar plato' : 'Agregar plato'}</h3>{editingId && <button type="button" className="text-link" onClick={() => { setForm(blank()); setEditingId(''); }}>Cancelar edición</button>}</div>
      <div className="admin-form-grid"><label className="field-label">Nombre<input required value={form.nombre} onChange={e => update('nombre', e.target.value)} maxLength="100"/></label><label className="field-label">Categoría<select value={form.categoria} onChange={e => update('categoria', e.target.value)}>{adminCategories.map(category => <option key={category}>{category}</option>)}</select></label><label className="field-label">Precio (S/)<input required type="number" min="0.01" step="0.01" value={form.precio} onChange={e => update('precio', e.target.value)}/></label><label className="field-label">Preparación (min)<input type="number" min="1" max="240" value={form.tiempoPreparacion} onChange={e => update('tiempoPreparacion', e.target.value)}/></label><label className="field-label">Stock (unidades)<input required type="number" min="0" step="1" value={form.stock} onChange={e => update('stock', e.target.value)}/></label><label className="field-label admin-full">Descripción<textarea required rows="2" value={form.descripcion} onChange={e => update('descripcion', e.target.value)} maxLength="600"/></label><label className="field-label admin-full">URL de imagen<input type="url" value={form.imagen} onChange={e => update('imagen', e.target.value)} placeholder="https://..."/></label><label className="field-label">Ingredientes<input value={form.ingredientes} onChange={e => update('ingredientes', e.target.value)} placeholder="Separados por coma"/></label><label className="field-label">Etiquetas<input value={form.etiquetas} onChange={e => update('etiquetas', e.target.value)} placeholder="Recomendado, Picante"/></label></div>
      <div className="admin-checks"><label><input type="checkbox" checked={form.esMenuDelDia} onChange={e => update('esMenuDelDia', e.target.checked)}/> Menú del día</label><label><input type="checkbox" checked={form.disponible} onChange={e => update('disponible', e.target.checked)}/> Disponible para clientes</label></div>
      {error && <p className="admin-error">{error}</p>}<button className="primary-btn" disabled={saving}>{saving ? 'Guardando…' : editingId ? 'Guardar cambios' : 'Crear plato'} <Plus size={16}/></button>
    </form>
    <div className="admin-list-heading"><h3>Platos ({dishes.length})</h3></div>
    {loading ? <div className="admin-loading">Cargando carta…</div> : <div className="admin-dish-list">{dishes.map(dish => <article className={`admin-dish-row ${dish.disponible === false || !dishStock(dish) ? 'is-unavailable' : ''}`} key={dish._id}><img src={dish.imagen || imgFallback} onError={e => { e.currentTarget.src = imgFallback; }}/><div className="admin-dish-info"><small>{dish.categoria}</small><b>{dish.nombre}</b><span>{currency(dish.precio)} · {dish.tiempoPreparacion || 15} min</span><div className="admin-badges">{dish.esMenuDelDia && <i>Menú del día</i>}{!dishStock(dish) ? <i className="unavailable-badge">Agotado</i> : <i>Stock: {dishStock(dish)}</i>}{dish.disponible === false && <i className="unavailable-badge">No disponible</i>}</div></div><div className="admin-row-actions"><StockControls dish={dish} onChange={changeStock}/><label><input type="checkbox" checked={Boolean(dish.esMenuDelDia)} onChange={() => toggle(dish, 'esMenuDelDia')}/> Menú del día</label><label><input type="checkbox" checked={dish.disponible !== false} onChange={() => toggle(dish, 'disponible')}/> Disponible</label><button type="button" className="secondary-btn" onClick={() => edit(dish)}>Editar</button><button type="button" className="admin-delete" onClick={() => remove(dish)}>Eliminar</button></div></article>)}{!dishes.length && <EmptyPanel title="No hay platos" text="Agrega el primer producto con el formulario."/>}</div>}
  </>;
}

function StockControls({ dish, onChange }) {
  const [value, setValue] = useState(dishStock(dish));
  useEffect(() => setValue(dishStock(dish)), [dish.stock]);
  const save = next => { const stock = Math.max(0, Math.floor(Number(next)) || 0); setValue(stock); onChange(dish, stock); };
  return <div className="admin-stock-controls"><span>Stock</span><button type="button" className="stock-step" onClick={() => save(dishStock(dish) - 1)} aria-label={`Reducir stock de ${dish.nombre}`}><Minus size={13}/></button><input type="number" min="0" step="1" value={value} onChange={e => setValue(e.target.value)} aria-label={`Stock de ${dish.nombre}`}/><button type="button" className="stock-step" onClick={() => save(dishStock(dish) + 1)} aria-label={`Aumentar stock de ${dish.nombre}`}><Plus size={13}/></button><button type="button" className="secondary-btn" onClick={() => save(value)}>Guardar</button><button type="button" className="secondary-btn" onClick={() => save(0)}>Agotado</button><button type="button" className="secondary-btn" onClick={() => save(10)}>Reponer 10</button></div>;
}

function DishCard({ dish, onClick }) { const stock = dishStock(dish); return <button className={`dish-card ${stock === 0 ? 'is-sold-out' : ''}`} onClick={onClick} disabled={stock === 0} aria-label={stock === 0 ? `${dish.nombre}, agotado` : `Ver ${dish.nombre}`}><div className="dish-image"><img src={dish.imagen || imgFallback} loading="lazy" onError={e => { e.currentTarget.src = imgFallback; }}/><div className="dish-tags">{(dish.etiquetas || []).slice(0, 1).map(t => <span key={t} className={t === 'Picante' ? 'tag spicy' : t === 'Vegetariano' ? 'tag veggie' : 'tag'}>{t === 'Picante' ? <Flame size={11}/> : t === 'Vegetariano' ? <Leaf size={11}/> : <Sparkles size={11}/>} {t}</span>)}{dish.esMenuDelDia && <span className="tag menu-day-tag">Menú del día</span>}{stock === 0 && <span className="tag sold-out-tag">Agotado</span>}</div>{stock > 0 && <span className="dish-add"><Plus size={17}/></span>}</div><div className="dish-info"><span className="dish-category">{dish.categoria}</span><h3>{dish.nombre}</h3><p>{dish.descripcion}</p><div className="dish-bottom"><b>{currency(dish.precio)}</b><span className={stock === 0 ? 'stock-out' : 'stock-available'}>{stock === 0 ? 'Agotado' : `${stock} disponible${stock === 1 ? '' : 's'}`}</span><span><Clock3 size={13}/> {dish.tiempoPreparacion} min</span></div></div></button>; }
function EmptyState({ title, text }) { return <div className="empty-state"><span>☕</span><h3>{title}</h3><p>{text}</p></div>; }
function EmptyPanel({ title, text, action, onClick }) { return <div className="empty-state"><span>✳</span><h3>{title}</h3><p>{text}</p><button className="secondary-btn" onClick={onClick}>{action} <ArrowRight size={15}/></button></div>; }
function DishModal({ dish, mesa, extras, setExtras, nota, setNota, onClose, onAdd }) {
  const [zoom, setZoom] = useState(1);
  const stock = dishStock(dish);
  return <div className="dish-modal"><button className="close-btn" onClick={onClose} aria-label="Cerrar"><X size={20}/></button><div className="modal-image"><img style={{ transform: `scale(${zoom})` }} src={dish.imagen || imgFallback} onError={e => { e.currentTarget.src = imgFallback; }}/><div className="image-hint"><span>↗</span> Vista del plato</div><div className="zoom-controls"><button onClick={() => setZoom(x => Math.min(1.7, x + .15))}>+</button><button onClick={() => setZoom(x => Math.max(1, x - .15))}>−</button></div></div><div className="modal-content"><div className="eyebrow">{dish.categoria.toUpperCase()} · MESA {mesa}</div><h2>{dish.nombre}</h2><div className="modal-price">{currency(dish.precio)} <span><Clock3 size={14}/> {dish.tiempoPreparacion} min aprox.</span></div><p className={stock === 0 ? 'stock-out modal-stock' : 'stock-available modal-stock'}>{stock === 0 ? 'Agotado' : `${stock} unidad(es) disponibles`}</p><p className="modal-description">{dish.descripcion}</p><div className="ingredient-list"><b>LO HACEMOS CON</b><div>{(dish.ingredientes || []).map(x => <span key={x}>{x}</span>)}</div></div>{(dish.opciones || []).map(op => <div className="option-group" key={op.nombre}><b>{op.nombre}</b><div>{op.valores.map(v => <button key={v} className={extras.includes(v) ? 'chosen' : ''} onClick={() => setExtras(old => old.includes(v) ? old.filter(x => x !== v) : [...old.filter(x => !(dish.opciones || []).find(o => o.nombre === op.nombre)?.valores.includes(x)), v])}>{v}</button>)}</div></div>)}<label className="note-label">¿Algún detalle para cocina?<textarea rows="2" placeholder="Ej. sin cebolla, por favor" value={nota} onChange={e => setNota(e.target.value)}/></label><button className="primary-btn wide" onClick={onAdd} disabled={stock === 0}>{stock === 0 ? 'Agotado' : 'Agregar al pedido'} {stock > 0 && <><span>{currency(dish.precio)}</span><Plus size={17}/></>}</button></div></div>;
}

export default App;
