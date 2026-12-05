import { createRemoteJWKSet, jwtVerify } from 'jose';
import { config } from '../config.js';

const issuer = `${config.kcUrl}/realms/${config.kcRealm}`;
const jwksUri = new URL(`${issuer}/protocol/openid-connect/certs`);
const jwks = createRemoteJWKSet(jwksUri);

/**
 * Verifies the Bearer JWT from the Authorization header against Keycloak's JWKS.
 */
export async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }

  const token = authHeader.slice('Bearer '.length);

  try {
    const { payload } = await jwtVerify(token, jwks, { issuer });
    req.user = payload;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/**
 * Ensures the authenticated user has the required Keycloak realm role.
 */
export function requireRole(role) {
  return (req, res, next) => {
    const roles = req.user?.realm_access?.roles ?? [];
    if (!roles.includes(role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    return next();
  };
}
