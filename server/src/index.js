import crypto from 'node:crypto';
import { openDb } from './db.js';
import { createServer } from './app.js';

const isProd = process.env.NODE_ENV === 'production';
let jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret || jwtSecret === 'change-me') {
  if (isProd) {
    console.error('JWT_SECRET must be set in production.');
    process.exit(1);
  }
  jwtSecret = crypto.randomBytes(48).toString('hex');
  console.warn('[auth] JWT_SECRET not set; using a random dev secret (sessions reset on restart).');
}

const db = openDb();
const server = createServer({ db, jwtSecret, secureCookies: isProd });
const port = Number(process.env.PORT) || 3001;

server.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});
