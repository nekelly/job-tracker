const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const Database = require('better-sqlite3');
const { hashPassword, verifyPassword, passwordProblem } = require('./auth');

const db = new Database(process.env.DB_FILE || path.join(__dirname, 'tracker.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const freshInstall = !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='materials'").get();

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE
);
CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  unit_id INTEGER REFERENCES units(id),
  category_id INTEGER REFERENCES categories(id)
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_by TEXT
);
CREATE TABLE IF NOT EXISTS job_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  material_id INTEGER NOT NULL REFERENCES materials(id),
  quantity REAL NOT NULL CHECK (quantity >= 0),
  added_by TEXT
);
`);

// Migration: databases created before categories existed lack materials.category_id
if (!db.prepare('PRAGMA table_info(materials)').all().some((c) => c.name === 'category_id')) {
  db.exec('ALTER TABLE materials ADD COLUMN category_id INTEGER REFERENCES categories(id)');
}

// Migration: materials.unit (free text) became materials.unit_id -> units. Existing distinct unit
// names are copied into the units table so nothing is lost.
if (db.prepare('PRAGMA table_info(materials)').all().some((c) => c.name === 'unit')) {
  db.transaction(() => {
    db.exec(`
      INSERT OR IGNORE INTO units (name) SELECT DISTINCT TRIM(unit) FROM materials WHERE TRIM(unit) <> '';
      ALTER TABLE materials ADD COLUMN unit_id INTEGER REFERENCES units(id);
      UPDATE materials SET unit_id = (SELECT id FROM units WHERE name = TRIM(materials.unit));
      ALTER TABLE materials DROP COLUMN unit;
    `);
  })();
}

// New installs start with a few common units; after that the list is entirely up to the admin.
if (freshInstall) {
  const ins = db.prepare('INSERT OR IGNORE INTO units (name) VALUES (?)');
  for (const u of ['each', 'metre', 'length', 'roll', 'box', 'pack']) ins.run(u);
}

// Migration: record which user created each job / added each material line (username text, so history
// survives user deletion; rows from before this change stay blank).
for (const [table, col] of [['jobs', 'created_by'], ['job_items', 'added_by']]) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} TEXT`);
  }
}

// Migration: customers used to have separate first_name / last_name columns; merge into a single name.
if (db.prepare('PRAGMA table_info(customers)').all().some((c) => c.name === 'first_name')) {
  db.transaction(() => {
    db.exec(`
      ALTER TABLE customers ADD COLUMN name TEXT NOT NULL DEFAULT '';
      UPDATE customers SET name = TRIM(COALESCE(first_name,'') || ' ' || COALESCE(last_name,''));
      ALTER TABLE customers DROP COLUMN first_name;
      ALTER TABLE customers DROP COLUMN last_name;
    `);
  })();
}

const app = express();
app.disable('x-powered-by');
app.use(express.json());

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const bad = (res, msg) => res.status(400).json({ error: msg });
const notFound = (res) => res.status(404).json({ error: 'Not found' });

// ---------- Authentication ----------
const SESSION_DAYS = 30;
const COOKIE = 'sid';
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function getCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; }
    }
  }
  return null;
}

function cookieHeader(req, value, maxAgeSec) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  return `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`;
}

function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = Date.now() + SESSION_DAYS * 86400 * 1000;
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(sha256(token), userId, expires);
  res.setHeader('Set-Cookie', cookieHeader(req, token, SESSION_DAYS * 86400));
}

const publicUser = (u) => ({ id: u.id, username: u.username, is_admin: !!u.is_admin });

// Simple brute-force throttle: 5 failures per IP+username locks that pair for 15 minutes.
const attempts = new Map();
const MAX_FAILS = 5, LOCK_MS = 15 * 60 * 1000;
const attemptKey = (req, username) => `${req.ip}|${username.toLowerCase()}`;
function lockedOut(key) {
  const a = attempts.get(key);
  if (!a) return false;
  if (a.until && a.until > Date.now()) return true;
  if (a.until) attempts.delete(key);
  return false;
}
function recordFail(key) {
  const a = attempts.get(key) || { n: 0 };
  a.n += 1;
  if (a.n >= MAX_FAILS) { a.until = Date.now() + LOCK_MS; a.n = 0; }
  attempts.set(key, a);
}

// A real hash to compare against when the username doesn't exist, so timing doesn't reveal valid usernames.
const dummyHash = hashPassword('not-a-real-password');

app.post('/api/login', async (req, res) => {
  try {
    const username = str(req.body.username);
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!username || !password) return bad(res, 'Username and password are required');
    const key = attemptKey(req, username);
    if (lockedOut(key)) return res.status(429).json({ error: 'Too many failed attempts. Try again in 15 minutes.' });

    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    const ok = await verifyPassword(password, user ? user.password_hash : await dummyHash);
    if (!user || !ok) {
      recordFail(key);
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    attempts.delete(key);
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    startSession(req, res, user.id);
    res.json(publicUser(user));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Login failed' });
  }
});

// Everything below this point requires a valid session.
app.use('/api', (req, res, next) => {
  const token = getCookie(req, COOKIE);
  const row = token && db.prepare(`
    SELECT u.id, u.username, u.is_admin FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256(token), Date.now());
  if (!row) return res.status(401).json({ error: 'Not signed in' });
  req.user = row;
  req.sessionHash = sha256(token);
  next();
});

const requireAdmin = (req, res, next) =>
  req.user.is_admin ? next() : res.status(403).json({ error: 'Administrator access required' });

// Reference data (customers, categories, units, materials) can be read by any signed-in user,
// but only administrators may add, change or delete it.
app.use(['/api/customers', '/api/categories', '/api/units', '/api/materials'], (req, res, next) =>
  req.method === 'GET' || req.method === 'HEAD' ? next() : requireAdmin(req, res, next));

app.get('/api/me', (req, res) => res.json(publicUser(req.user)));

app.post('/api/logout', (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionHash);
  res.setHeader('Set-Cookie', cookieHeader(req, '', 0));
  res.status(204).end();
});

// Change your own password (any user). Other devices are signed out.
app.post('/api/me/password', async (req, res) => {
  try {
    const { current_password, new_password } = req.body;
    const problem = passwordProblem(new_password);
    if (problem) return bad(res, problem);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (typeof current_password !== 'string' || !(await verifyPassword(current_password, user.password_hash))) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(new_password), user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(user.id, req.sessionHash);
    res.status(204).end();
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Could not change password' });
  }
});

// ---------- User administration (admin only) ----------
app.get('/api/users', requireAdmin, (_req, res) => {
  res.json(db.prepare('SELECT id, username, is_admin, created_at FROM users ORDER BY username COLLATE NOCASE').all()
    .map((u) => ({ ...u, is_admin: !!u.is_admin })));
});

app.post('/api/users', requireAdmin, async (req, res) => {
  try {
    const username = str(req.body.username);
    if (!/^[A-Za-z0-9._@-]{1,50}$/.test(username)) return bad(res, 'Username must be 1-50 characters: letters, numbers and . _ @ -');
    const problem = passwordProblem(req.body.password);
    if (problem) return bad(res, problem);
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return res.status(409).json({ error: 'That username already exists' });
    const r = db.prepare('INSERT INTO users (username, password_hash, is_admin) VALUES (?,?,?)')
      .run(username, await hashPassword(req.body.password), req.body.is_admin ? 1 : 0);
    const u = db.prepare('SELECT id, username, is_admin, created_at FROM users WHERE id = ?').get(r.lastInsertRowid);
    res.status(201).json({ ...u, is_admin: !!u.is_admin });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Could not create user' });
  }
});

// Reset any user's password. That user is signed out everywhere.
app.put('/api/users/:id/password', requireAdmin, async (req, res) => {
  try {
    const problem = passwordProblem(req.body.password);
    if (problem) return bad(res, problem);
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(req.params.id);
    if (!target) return notFound(res);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(req.body.password), target.id);
    // Keep the admin's own current session if they reset their own password here.
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?')
      .run(target.id, target.id === req.user.id ? req.sessionHash : '');
    res.status(204).end();
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Could not change password' });
  }
});

const DEFAULT_ADMIN = 'admin';

// Grant or remove the administrator role. You can't change your own, so at least one admin always remains.
// Takes effect immediately: roles are looked up on every request.
app.patch('/api/users/:id', requireAdmin, (req, res) => {
  if (typeof req.body.is_admin !== 'boolean') return bad(res, 'is_admin (true or false) is required');
  if (Number(req.params.id) === req.user.id) return res.status(400).json({ error: 'You cannot change your own role' });
  const target = db.prepare('SELECT username FROM users WHERE id = ?').get(req.params.id);
  if (!target) return notFound(res);
  if (!req.body.is_admin && target.username.toLowerCase() === DEFAULT_ADMIN) {
    return res.status(403).json({ error: 'The default "admin" account must remain an administrator' });
  }
  db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(req.body.is_admin ? 1 : 0, req.params.id);
  const u = db.prepare('SELECT id, username, is_admin, created_at FROM users WHERE id = ?').get(req.params.id);
  res.json({ ...u, is_admin: !!u.is_admin });
});

app.delete('/api/users/:id', requireAdmin, (req, res) => {
  if (Number(req.params.id) === req.user.id) return res.status(400).json({ error: 'You cannot delete your own account' });
  const target = db.prepare('SELECT username FROM users WHERE id = ?').get(req.params.id);
  if (!target) return notFound(res);
  if (target.username.toLowerCase() === DEFAULT_ADMIN) return res.status(403).json({ error: 'The default "admin" account cannot be deleted' });
  db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
  res.status(204).end();
});

// ---------- Customers ----------
app.get('/api/customers', (_req, res) => {
  res.json(db.prepare('SELECT * FROM customers ORDER BY name COLLATE NOCASE').all());
});

function customerBody(req, res) {
  const b = { name: str(req.body.name), email: str(req.body.email), address: str(req.body.address) };
  if (!b.name) { bad(res, 'Name is required'); return null; }
  return b;
}

app.post('/api/customers', (req, res) => {
  const b = customerBody(req, res); if (!b) return;
  const r = db.prepare('INSERT INTO customers (name,email,address) VALUES (@name,@email,@address)').run(b);
  res.status(201).json(db.prepare('SELECT * FROM customers WHERE id=?').get(r.lastInsertRowid));
});

app.put('/api/customers/:id', (req, res) => {
  const b = customerBody(req, res); if (!b) return;
  const r = db.prepare('UPDATE customers SET name=@name,email=@email,address=@address WHERE id=@id').run({ ...b, id: req.params.id });
  if (!r.changes) return notFound(res);
  res.json(db.prepare('SELECT * FROM customers WHERE id=?').get(req.params.id));
});

app.delete('/api/customers/:id', (req, res) => {
  const used = db.prepare('SELECT COUNT(*) n FROM jobs WHERE customer_id=?').get(req.params.id).n;
  if (used) return res.status(409).json({ error: `Customer has ${used} job(s). Delete those jobs first.` });
  const r = db.prepare('DELETE FROM customers WHERE id=?').run(req.params.id);
  if (!r.changes) return notFound(res);
  res.status(204).end();
});

// ---------- Categories ----------
app.get('/api/categories', (_req, res) => {
  res.json(db.prepare('SELECT * FROM categories ORDER BY name COLLATE NOCASE').all());
});

function categoryBody(req, res) {
  const b = { name: str(req.body.name) };
  if (!b.name) { bad(res, 'Name is required'); return null; }
  return b;
}

app.post('/api/categories', (req, res) => {
  const b = categoryBody(req, res); if (!b) return;
  const r = db.prepare('INSERT INTO categories (name) VALUES (@name)').run(b);
  res.status(201).json(db.prepare('SELECT * FROM categories WHERE id=?').get(r.lastInsertRowid));
});

app.put('/api/categories/:id', (req, res) => {
  const b = categoryBody(req, res); if (!b) return;
  const r = db.prepare('UPDATE categories SET name=@name WHERE id=@id').run({ ...b, id: req.params.id });
  if (!r.changes) return notFound(res);
  res.json(db.prepare('SELECT * FROM categories WHERE id=?').get(req.params.id));
});

app.delete('/api/categories/:id', (req, res) => {
  const used = db.prepare('SELECT COUNT(*) n FROM materials WHERE category_id=?').get(req.params.id).n;
  if (used) return res.status(409).json({ error: `Category is used by ${used} material(s). Change or clear their category first.` });
  const r = db.prepare('DELETE FROM categories WHERE id=?').run(req.params.id);
  if (!r.changes) return notFound(res);
  res.status(204).end();
});

// ---------- Units ----------
app.get('/api/units', (_req, res) => {
  res.json(db.prepare('SELECT * FROM units ORDER BY name COLLATE NOCASE').all());
});

function unitBody(req, res) {
  const b = { name: str(req.body.name) };
  if (!b.name) { bad(res, 'Name is required'); return null; }
  return b;
}

const unitTaken = (name, exceptId = 0) =>
  !!db.prepare('SELECT 1 FROM units WHERE name = ? AND id != ?').get(name, exceptId);

app.post('/api/units', (req, res) => {
  const b = unitBody(req, res); if (!b) return;
  if (unitTaken(b.name)) return res.status(409).json({ error: 'That unit already exists' });
  const r = db.prepare('INSERT INTO units (name) VALUES (@name)').run(b);
  res.status(201).json(db.prepare('SELECT * FROM units WHERE id=?').get(r.lastInsertRowid));
});

app.put('/api/units/:id', (req, res) => {
  const b = unitBody(req, res); if (!b) return;
  if (unitTaken(b.name, Number(req.params.id))) return res.status(409).json({ error: 'That unit already exists' });
  const r = db.prepare('UPDATE units SET name=@name WHERE id=@id').run({ ...b, id: req.params.id });
  if (!r.changes) return notFound(res);
  res.json(db.prepare('SELECT * FROM units WHERE id=?').get(req.params.id));
});

app.delete('/api/units/:id', (req, res) => {
  const used = db.prepare('SELECT COUNT(*) n FROM materials WHERE unit_id=?').get(req.params.id).n;
  if (used) return res.status(409).json({ error: `Unit is used by ${used} material(s). Change their unit first.` });
  const r = db.prepare('DELETE FROM units WHERE id=?').run(req.params.id);
  if (!r.changes) return notFound(res);
  res.status(204).end();
});

// ---------- Materials ----------
const MATERIAL_SELECT = `
  SELECT m.id, m.name, m.unit_id, u.name AS unit, m.category_id, c.name AS category_name
  FROM materials m
  LEFT JOIN categories c ON c.id = m.category_id
  LEFT JOIN units u ON u.id = m.unit_id`;

app.get('/api/materials', (_req, res) => {
  res.json(db.prepare(`${MATERIAL_SELECT} ORDER BY m.name COLLATE NOCASE`).all());
});

function materialBody(req, res) {
  const b = { name: str(req.body.name), unit_id: Number(req.body.unit_id), category_id: null };
  if (!b.name) { bad(res, 'Name is required'); return null; }
  if (!db.prepare('SELECT 1 FROM units WHERE id=?').get(b.unit_id)) { bad(res, 'A valid unit is required'); return null; }
  const cid = req.body.category_id;
  if (cid !== null && cid !== undefined && cid !== '') {
    b.category_id = Number(cid);
    if (!db.prepare('SELECT 1 FROM categories WHERE id=?').get(b.category_id)) { bad(res, 'Unknown category'); return null; }
  }
  return b;
}

app.post('/api/materials', (req, res) => {
  const b = materialBody(req, res); if (!b) return;
  const r = db.prepare('INSERT INTO materials (name,unit_id,category_id) VALUES (@name,@unit_id,@category_id)').run(b);
  res.status(201).json(db.prepare(`${MATERIAL_SELECT} WHERE m.id=?`).get(r.lastInsertRowid));
});

app.put('/api/materials/:id', (req, res) => {
  const b = materialBody(req, res); if (!b) return;
  const r = db.prepare('UPDATE materials SET name=@name,unit_id=@unit_id,category_id=@category_id WHERE id=@id').run({ ...b, id: req.params.id });
  if (!r.changes) return notFound(res);
  res.json(db.prepare(`${MATERIAL_SELECT} WHERE m.id=?`).get(req.params.id));
});

app.delete('/api/materials/:id', (req, res) => {
  const used = db.prepare('SELECT COUNT(*) n FROM job_items WHERE material_id=?').get(req.params.id).n;
  if (used) return res.status(409).json({ error: `Material is used on ${used} job line(s) and cannot be deleted.` });
  const r = db.prepare('DELETE FROM materials WHERE id=?').run(req.params.id);
  if (!r.changes) return notFound(res);
  res.status(204).end();
});

// ---------- Jobs ----------
const JOB_SELECT = `
  SELECT j.id, j.customer_id, j.status, j.created_at, j.created_by,
         c.name AS customer_name, c.address,
         (SELECT COUNT(*) FROM job_items i WHERE i.job_id = j.id) AS item_count
  FROM jobs j JOIN customers c ON c.id = j.customer_id`;

app.get('/api/jobs', (req, res) => {
  const status = req.query.status;
  const rows = status
    ? db.prepare(`${JOB_SELECT} WHERE j.status=? ORDER BY j.created_at DESC, j.id DESC`).all(status)
    : db.prepare(`${JOB_SELECT} ORDER BY j.created_at DESC, j.id DESC`).all();
  res.json(rows);
});

// Only administrators create jobs; any user can add materials to an existing job.
app.post('/api/jobs', requireAdmin, (req, res) => {
  const cid = Number(req.body.customer_id);
  if (!db.prepare('SELECT 1 FROM customers WHERE id=?').get(cid)) return bad(res, 'Valid customer is required');
  const r = db.prepare('INSERT INTO jobs (customer_id, created_by) VALUES (?, ?)').run(cid, req.user.username);
  res.status(201).json(db.prepare(`${JOB_SELECT} WHERE j.id=?`).get(r.lastInsertRowid));
});

app.get('/api/jobs/:id', (req, res) => {
  const job = db.prepare(`${JOB_SELECT} WHERE j.id=?`).get(req.params.id);
  if (!job) return notFound(res);
  job.items = db.prepare('SELECT id, material_id, quantity, added_by FROM job_items WHERE job_id=? ORDER BY id').all(req.params.id);
  res.json(job);
});

app.patch('/api/jobs/:id', requireAdmin, (req, res) => {
  const status = req.body.status;
  if (!['open', 'closed'].includes(status)) return bad(res, 'Invalid status');
  const r = db.prepare('UPDATE jobs SET status=? WHERE id=?').run(status, req.params.id);
  if (!r.changes) return notFound(res);
  res.json(db.prepare(`${JOB_SELECT} WHERE j.id=?`).get(req.params.id));
});

app.delete('/api/jobs/:id', requireAdmin, (req, res) => {
  const r = db.prepare('DELETE FROM jobs WHERE id=?').run(req.params.id);
  if (!r.changes) return notFound(res);
  res.status(204).end();
});

// Save the job's spreadsheet as a whole. Lines are matched by id: existing lines are updated
// (keeping whoever originally added them), lines not sent are deleted, and lines without a known id
// are inserted and attributed to the logged-in user. Response maps each new line's `key` to its id.
app.put('/api/jobs/:id/items', (req, res) => {
  if (!db.prepare('SELECT 1 FROM jobs WHERE id=?').get(req.params.id)) return notFound(res);
  const items = Array.isArray(req.body.items) ? req.body.items : null;
  if (!items) return bad(res, 'items array required');
  const clean = [];
  for (const it of items) {
    const material_id = Number(it.material_id);
    const quantity = Number(it.quantity);
    if (!Number.isInteger(material_id) || !Number.isFinite(quantity) || quantity < 0) return bad(res, 'Invalid item');
    const id = Number.isInteger(it.id) ? it.id : null;
    const key = it.key === undefined || it.key === null ? null : String(Number(it.key));
    clean.push({ id, key, material_id, quantity });
  }
  // Non-admins may add and edit lines but not delete them: every existing line must be present.
  if (!req.user.is_admin) {
    const sent = new Set(clean.map((c) => c.id).filter((i) => i !== null));
    const wouldDelete = db.prepare('SELECT id FROM job_items WHERE job_id=?').all(req.params.id).some((r) => !sent.has(r.id));
    if (wouldDelete) return res.status(403).json({ error: 'Only administrators can delete job lines' });
  }
  const ids = {};
  try {
    db.transaction(() => {
      const existing = new Set(db.prepare('SELECT id FROM job_items WHERE job_id=?').all(req.params.id).map((r) => r.id));
      const keep = new Set(clean.filter((c) => c.id !== null && existing.has(c.id)).map((c) => c.id));
      const del = db.prepare('DELETE FROM job_items WHERE id=?');
      for (const id of existing) if (!keep.has(id)) del.run(id);
      const upd = db.prepare('UPDATE job_items SET material_id=?, quantity=? WHERE id=? AND job_id=?');
      const ins = db.prepare('INSERT INTO job_items (job_id,material_id,quantity,added_by) VALUES (?,?,?,?)');
      for (const c of clean) {
        if (c.id !== null && keep.has(c.id)) upd.run(c.material_id, c.quantity, c.id, req.params.id);
        else {
          const r = ins.run(req.params.id, c.material_id, c.quantity, req.user.username);
          if (c.key !== null) ids[c.key] = Number(r.lastInsertRowid);
        }
      }
    })();
  } catch (e) {
    return bad(res, 'Unknown material in items');
  }
  res.json({ saved: clean.length, ids });
});

app.get('/api/jobs/:id/report', (req, res) => {
  const job = db.prepare(`${JOB_SELECT} WHERE j.id=?`).get(req.params.id);
  if (!job) return notFound(res);
  job.lines = db.prepare(`
    SELECT m.id AS material_id, m.name, u.name AS unit, SUM(i.quantity) AS total, COUNT(*) AS entries
    FROM job_items i JOIN materials m ON m.id = i.material_id
    LEFT JOIN units u ON u.id = m.unit_id
    WHERE i.job_id = ? GROUP BY m.id ORDER BY m.name COLLATE NOCASE`).all(req.params.id);
  res.json(job);
});

// ---------- Static client (production) ----------
const dist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// ---------- Startup ----------
async function seedAdmin() {
  if (db.prepare('SELECT 1 FROM users LIMIT 1').get()) return;
  let pw = process.env.ADMIN_PASSWORD;
  const generated = !pw;
  if (generated) pw = crypto.randomBytes(9).toString('base64url');
  const problem = passwordProblem(pw);
  if (problem) throw new Error(`ADMIN_PASSWORD is not acceptable: ${problem}`);
  db.prepare('INSERT INTO users (username, password_hash, is_admin) VALUES (?,?,1)').run('admin', await hashPassword(pw));
  if (generated) {
    console.log('==========================================================');
    console.log(' Created default user "admin" with a generated password:');
    console.log(`   ${pw}`);
    console.log(' Sign in and change it. (Shown only this once.)');
    console.log('==========================================================');
  } else {
    console.log('Created default user "admin" using ADMIN_PASSWORD.');
  }
}

const port = process.env.PORT || 3001;
seedAdmin()
  .then(() => app.listen(port, () => console.log(`Server listening on http://localhost:${port}`)))
  .catch((e) => { console.error(e.message); process.exit(1); });
