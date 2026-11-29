const configuredApi = import.meta.env.VITE_API_URL?.trim();

// Development follows the current host for localhost/LAN testing. Production can
// use VITE_API_URL or a same-origin /api reverse proxy.
const fallbackApi = import.meta.env.DEV
  ? `http://${window.location.hostname}:4000/api`
  : `${window.location.origin}/api`;
export const API_BASE_URL = (configuredApi || fallbackApi).replace(/\/+$/, '');
