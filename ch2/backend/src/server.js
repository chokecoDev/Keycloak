import dns from 'node:dns';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import routes from './routes/index.js';

dns.setDefaultResultOrder('ipv4first');

const app = express();

app.use(
  cors({
    origin: config.corsOrigin,
  })
);

app.use(routes);

app.listen(config.port, () => {
  console.log(`Backend server listening on http://localhost:${config.port}`);
});
