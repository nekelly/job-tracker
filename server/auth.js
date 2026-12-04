const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const KEYLEN = 64;

const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;

// Stored format: scrypt$<salt hex>$<hash hex>
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, KEYLEN);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored || '').split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// Returns an error message, or null if the password is acceptable.
function passwordProblem(p) {
  if (typeof p !== 'string') return 'Password is required';
  if (p.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters`;
  if (p.length > MAX_PASSWORD) return `Password must be at most ${MAX_PASSWORD} characters`;
  return null;
}

module.exports = { hashPassword, verifyPassword, passwordProblem, MIN_PASSWORD };
