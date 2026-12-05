export const config = {
  port: Number(process.env.PORT) || 3000,
  kcUrl: process.env.KC_URL || 'http://localhost:8080',
  kcRealm: process.env.KC_REALM || 'myrealm',
  kcRequiredRole: process.env.KC_REQUIRED_ROLE || 'myrole',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:8000',
};
