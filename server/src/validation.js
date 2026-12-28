const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/** Returns an error message, or null if the (normalized) email address is acceptable. */
export function validateEmail(email) {
  return !email || email.length > 254 || !EMAIL_RE.test(email)
    ? 'Please enter a valid email address.'
    : null;
}

/** Returns an error message, or null if the credentials are acceptable for signup. */
export function validateSignup(email, password) {
  const emailError = validateEmail(email);
  if (emailError) return emailError;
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
export const MAX_CARD_TITLE = 200;
export const MAX_CARD_DESCRIPTION = 2000;
export const MAX_CHECKLIST_TEXT = 500;
export const MAX_COMMENT_BODY = 2000;
// Roles that can be given out. Each board also has one owner: the person who created it.
export const MEMBER_ROLES = ['editor', 'viewer'];
// Labels share the cover palette, so the client can show them with client/src/covers.js.
export const CARD_LABELS = COVER_COLORS;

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

/** Returns an error message, or null if the card title is acceptable. */
export function validateCardTitle(title) {
  return validateTitle(title, 'Card title', MAX_CARD_TITLE);
}

/** Returns an error message, or null if the description is acceptable. It may be left out or null. */
export function validateCardDescription(description) {
  if (description === undefined || description === null) return null;
  if (typeof description !== 'string') return 'Card description must be text.';
  if (description.trim().length > MAX_CARD_DESCRIPTION) {
    return `Card description must be at most ${MAX_CARD_DESCRIPTION} characters.`;
  }
  return null;
}

/** Returns an error message, or null for a real YYYY-MM-DD date. It may be left out or null. */
export function validateDueDate(date) {
  if (date === undefined || date === null) return null;
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    // Impossible dates either fail to parse or roll over to another day (2027-02-30).
    const parsed = new Date(`${date}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date)) return null;
  }
  return 'Due date must be a valid date (YYYY-MM-DD).';
}

/** Returns an error message, or null if labels is a list of known labels. It may be left out. */
export function validateLabels(labels) {
  if (labels === undefined) return null;
  return Array.isArray(labels) && labels.every((label) => CARD_LABELS.includes(label))
    ? null
    : `Labels must be a list of: ${CARD_LABELS.join(', ')}.`;
}

/** Returns an error message, or null if the checklist item text is acceptable. */
export function validateChecklistText(text) {
  return validateTitle(text, 'Checklist item text', MAX_CHECKLIST_TEXT);
}

/** Returns an error message, or null if the comment is acceptable. */
export function validateCommentBody(body) {
  return validateTitle(body, 'Comment', MAX_COMMENT_BODY);
}

/** Returns an error message, or null if the role can be given to a member. */
export function validateRole(role) {
  return MEMBER_ROLES.includes(role) ? null : `Role must be one of: ${MEMBER_ROLES.join(', ')}.`;
}

/** Returns an error message, or null if the position is a whole number from 0 to last. */
export function validatePosition(position, last) {
  return Number.isInteger(position) && position >= 0 && position <= last
    ? null
    : `Position must be a whole number from 0 to ${last}.`;
}

/** The board comes from the URL and its owner from the session; the body can't change either. */
export function validateNoTransfer(body, label) {
  return body.board_id !== undefined || body.owner_id !== undefined
    ? `A ${label} cannot be moved to another board or owner.`
    : null;
}

function validateTitle(title, label, max) {
  if (typeof title !== 'string' || !title.trim()) return `${label} is required.`;
  if (title.trim().length > max) return `${label} must be at most ${max} characters.`;
  return null;
}
