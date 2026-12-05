import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();

const PORT = process.env.PORT || 8000;
const KC_URL = process.env.KC_URL || 'http://localhost:8080';
const KC_CLIENT_ID = process.env.KC_CLIENT_ID || 'myclient';
const SERVICE_URL = process.env.SERVICE_URL || 'http://localhost:3000/secured';

const publicDir = path.join(__dirname, '..', 'public');
const keycloakJsDir = path.join(__dirname, '..', 'node_modules', 'keycloak-js', 'lib');

app.use('/keycloak-js', express.static(keycloakJsDir));
app.use(express.static(publicDir));

app.get('/config', (req, res) => {
  res.json({
    kcUrl: KC_URL,
    kcClientId: KC_CLIENT_ID,
    serviceUrl: SERVICE_URL,
  });
});

app.listen(PORT, () => {
  console.log(`Frontend server listening on http://localhost:${PORT}`);
});
