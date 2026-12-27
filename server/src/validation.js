const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/** Returns an error message, or null if the credentials are acceptable for signup. */
export function validateSignup(email, password) {
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    return 'Please enter a valid email address.';
  }
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters.';
  }
  // bcrypt only uses the first 72 bytes; reject longer input rather than silently truncating.
  if (Buffer.byteLength(password, 'utf8') > 72) {
    return 'Password must be at most 72 bytes.';
  }
  return null;
}

// Swatch identifiers; the client maps these to actual colors (client/src/covers.js).
export const COVER_COLORS = ['blue', 'teal', 'green', 'orange', 'red', 'pink', 'purple', 'gray'];
export const DEFAULT_COVER_COLOR = 'blue';
export const MAX_BOARD_TITLE = 100;

/** Returns an error message, or null if the board title is acceptable. */
export function validateBoardTitle(title) {
  if (typeof title !== 'string' || !title.trim()) return 'Board title is required.';
  if (title.trim().length > MAX_BOARD_TITLE) {
    return `Board title must be at most ${MAX_BOARD_TITLE} characters.`;
  }
  return null;
}
