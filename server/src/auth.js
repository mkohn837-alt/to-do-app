import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { normalizeEmail, validateSignup } from './validation.js';

export const COOKIE_NAME = 'token';
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const BCRYPT_ROUNDS = 12;

export function createAuth({ db, jwtSecret, secureCookies, rateLimitMax = 20 }) {
  const insertUser = db.prepare('INSERT INTO users (email, password_hash) VALUES (?, ?)');
  const findByEmail = db.prepare('SELECT id, email, password_hash FROM users WHERE email = ?');
  const findById = db.prepare('SELECT id, email, created_at FROM users WHERE id = ?');

  // Used so a login for an unknown email costs the same time as a wrong password.
  const dummyHash = bcrypt.hashSync('dummy-password-for-timing', BCRYPT_ROUNDS);

  const cookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: secureCookies,
    path: '/',
  };

  function issueToken(res, user) {
    const token = jwt.sign({ sub: String(user.id) }, jwtSecret, {
      expiresIn: TOKEN_TTL_SECONDS,
      algorithm: 'HS256',
    });
    res.cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: TOKEN_TTL_SECONDS * 1000 });
  }

  /** Checks a session token: its user and expiry time (in ms), or null if it isn't valid. */
  function authenticate(token) {
    if (!token) return null;
    let payload;
    try {
      payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    } catch {
      return null;
    }
    const user = findById.get(Number(payload.sub));
    return user ? { user, expiresAt: payload.exp * 1000 } : null;
  }

  /** Middleware: attaches req.user or responds 401. */
  function requireAuth(req, res, next) {
    const session = authenticate(req.cookies?.[COOKIE_NAME]);
    if (!session) return res.status(401).json({ error: 'Not authenticated.' });
    req.user = session.user;
    next();
  }

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: rateLimitMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many attempts. Please try again later.' },
  });

  const router = Router();

  router.post('/signup', limiter, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    const error = validateSignup(email, password);
    if (error) return res.status(400).json({ error });

    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    let id;
    try {
      id = insertUser.run(email, hash).lastInsertRowid;
    } catch (err) {
      if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }
      throw err;
    }
    const user = findById.get(id);
    issueToken(res, user);
    res.status(201).json({ user });
  });

  router.post('/login', limiter, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    if (!email || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const row = findByEmail.get(email);
    const ok = await bcrypt.compare(password, row ? row.password_hash : dummyHash);
    if (!row || !ok) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    const user = findById.get(row.id);
    issueToken(res, user);
    res.json({ user });
  });

  router.post('/logout', (req, res) => {
    res.clearCookie(COOKIE_NAME, cookieOptions);
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  return { router, authenticate, requireAuth };
}
