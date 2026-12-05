import { Router } from 'express';
import { config } from '../config.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();

router.get('/', (req, res) => {
  res.send(
    '<html><body><ul>' +
      '<li><a href="/public">Public endpoint</a></li>' +
      '<li><a href="/secured">Secured endpoint</a></li>' +
      '</ul></body></html>'
  );
});

router.get('/public', (req, res) => {
  res.type('text/plain').send('Public message!');
});

router.get('/secured', authenticate, requireRole(config.kcRequiredRole), (req, res) => {
  res.type('text/plain').send('Secret message!');
});

export default router;
