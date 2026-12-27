import express from 'express';
import cookieParser from 'cookie-parser';
import { createAuth } from './auth.js';
import { createBoardsRouter } from './boards.js';
import { createListsRouter } from './lists.js';

export function createApp({ db, jwtSecret, secureCookies = false, rateLimitMax }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());

  // State-changing requests must be JSON. Combined with SameSite=Lax cookies this blocks
  // cross-site form posts (CSRF), since browsers can't send JSON cross-site without CORS.
  app.use('/api', (req, res, next) => {
    if (req.method === 'POST' && !req.is('application/json')) {
      return res.status(415).json({ error: 'Content-Type must be application/json.' });
    }
    next();
  });

  const auth = createAuth({ db, jwtSecret, secureCookies, rateLimitMax });
  app.use('/api/auth', auth.router);
  app.use('/api/boards/:boardId/lists', createListsRouter({ db, requireAuth: auth.requireAuth }));
  app.use('/api/boards', createBoardsRouter({ db, requireAuth: auth.requireAuth }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON body.' });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request body is too large.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong.' });
  });

  return app;
}
