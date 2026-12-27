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
export const MAX_LIST_TITLE = 100;

/** Parses a row id from a URL segment; returns null if it can't be one. */
export function parseId(value) {
  return /^[1-9]\d{0,14}$/.test(value) ? Number(value) : null;
}

/** Returns an error message, or null if the board title is acceptable. */
export function validateBoardTitle(title) {
  return validateTitle(title, 'Board title', MAX_BOARD_TITLE);
}

/** Returns an error message, or null if the list title is acceptable. */
export function validateListTitle(title) {
  return validateTitle(title, 'List title', MAX_LIST_TITLE);
}

function validateTitle(title, label, max) {
  if (typeof title !== 'string' || !title.trim()) return `${label} is required.`;
  if (title.trim().length > max) return `${label} must be at most ${max} characters.`;
  return null;
}
