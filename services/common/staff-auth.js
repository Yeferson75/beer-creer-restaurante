import { createHash, randomBytes } from 'node:crypto';
import StaffSession from './models/StaffSession.js';

const hashToken = token => createHash('sha256').update(token).digest('hex');

export async function issueStaffSession({ role, displayName }) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
  const session = await StaffSession.create({ tokenHash: hashToken(token), role, displayName, expiresAt });
  return { token, role, displayName, expiresAt, sessionId: String(session._id) };
}

export function requireStaff(...allowedRoles) {
  return async (req, res, next) => {
    try {
      const authorization = req.get('authorization') || '';
      const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
      if (!token) return res.status(401).json({ error: 'Se requiere una sesión de personal válida.' });
      const session = await StaffSession.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() } }).select('+tokenHash');
      if (!session) return res.status(401).json({ error: 'La sesión de personal expiró o ya fue cerrada.' });
      if (allowedRoles.length && !allowedRoles.includes(session.role)) return res.status(403).json({ error: 'Tu rol no tiene permiso para esta acción.' });
      req.staff = { sessionId: String(session._id), role: session.role, displayName: session.displayName };
      return next();
    } catch (error) { return next(error); }
  };
}

export async function revokeStaffSession(sessionId) {
  if (sessionId) await StaffSession.deleteOne({ _id: sessionId });
}
