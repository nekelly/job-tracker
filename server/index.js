const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const Database = require('better-sqlite3');

const db = new Database(process.env.DB_FILE || path.join(__dirname, 'tracker.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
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
CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id)
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS job_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  material_id INTEGER NOT NULL REFERENCES materials(id),
  quantity REAL NOT NULL CHECK (quantity >= 0)
);
`);

// Migration: databases created before categories existed lack materials.category_id
if (!db.prepare('PRAGMA table_info(materials)').all().some((c) => c.name === 'category_id')) {
  db.exec('ALTER TABLE materials ADD COLUMN category_id INTEGER REFERENCES categories(id)');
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
app.use(cors());
app.use(express.json());

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const bad = (res, msg) => res.status(400).json({ error: msg });
const notFound = (res) => res.status(404).json({ error: 'Not found' });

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

// ---------- Materials ----------
const MATERIAL_SELECT = `
  SELECT m.id, m.name, m.unit, m.category_id, c.name AS category_name
  FROM materials m LEFT JOIN categories c ON c.id = m.category_id`;

app.get('/api/materials', (_req, res) => {
  res.json(db.prepare(`${MATERIAL_SELECT} ORDER BY m.name COLLATE NOCASE`).all());
});

function materialBody(req, res) {
  const b = { name: str(req.body.name), unit: str(req.body.unit), category_id: null };
  if (!b.name || !b.unit) { bad(res, 'Name and unit are required'); return null; }
  const cid = req.body.category_id;
  if (cid !== null && cid !== undefined && cid !== '') {
    b.category_id = Number(cid);
    if (!db.prepare('SELECT 1 FROM categories WHERE id=?').get(b.category_id)) { bad(res, 'Unknown category'); return null; }
  }
  return b;
}

app.post('/api/materials', (req, res) => {
  const b = materialBody(req, res); if (!b) return;
  const r = db.prepare('INSERT INTO materials (name,unit,category_id) VALUES (@name,@unit,@category_id)').run(b);
  res.status(201).json(db.prepare(`${MATERIAL_SELECT} WHERE m.id=?`).get(r.lastInsertRowid));
});

app.put('/api/materials/:id', (req, res) => {
  const b = materialBody(req, res); if (!b) return;
  const r = db.prepare('UPDATE materials SET name=@name,unit=@unit,category_id=@category_id WHERE id=@id').run({ ...b, id: req.params.id });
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
  SELECT j.id, j.customer_id, j.status, j.created_at,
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

app.post('/api/jobs', (req, res) => {
  const cid = Number(req.body.customer_id);
  if (!db.prepare('SELECT 1 FROM customers WHERE id=?').get(cid)) return bad(res, 'Valid customer is required');
  const r = db.prepare('INSERT INTO jobs (customer_id) VALUES (?)').run(cid);
  res.status(201).json(db.prepare(`${JOB_SELECT} WHERE j.id=?`).get(r.lastInsertRowid));
});

app.get('/api/jobs/:id', (req, res) => {
  const job = db.prepare(`${JOB_SELECT} WHERE j.id=?`).get(req.params.id);
  if (!job) return notFound(res);
  job.items = db.prepare('SELECT id, material_id, quantity FROM job_items WHERE job_id=? ORDER BY id').all(req.params.id);
  res.json(job);
});

app.patch('/api/jobs/:id', (req, res) => {
  const status = req.body.status;
  if (!['open', 'closed'].includes(status)) return bad(res, 'Invalid status');
  const r = db.prepare('UPDATE jobs SET status=? WHERE id=?').run(status, req.params.id);
  if (!r.changes) return notFound(res);
  res.json(db.prepare(`${JOB_SELECT} WHERE j.id=?`).get(req.params.id));
});

app.delete('/api/jobs/:id', (req, res) => {
  const r = db.prepare('DELETE FROM jobs WHERE id=?').run(req.params.id);
  if (!r.changes) return notFound(res);
  res.status(204).end();
});

// Replace all line items for a job (the spreadsheet is saved as a whole).
app.put('/api/jobs/:id/items', (req, res) => {
  if (!db.prepare('SELECT 1 FROM jobs WHERE id=?').get(req.params.id)) return notFound(res);
  const items = Array.isArray(req.body.items) ? req.body.items : null;
  if (!items) return bad(res, 'items array required');
  const clean = [];
  for (const it of items) {
    const material_id = Number(it.material_id);
    const quantity = Number(it.quantity);
    if (!Number.isInteger(material_id) || !Number.isFinite(quantity) || quantity < 0) return bad(res, 'Invalid item');
    clean.push({ material_id, quantity });
  }
  try {
    db.transaction(() => {
      db.prepare('DELETE FROM job_items WHERE job_id=?').run(req.params.id);
      const ins = db.prepare('INSERT INTO job_items (job_id,material_id,quantity) VALUES (?,?,?)');
      for (const it of clean) ins.run(req.params.id, it.material_id, it.quantity);
    })();
  } catch (e) {
    return bad(res, 'Unknown material in items');
  }
  res.json({ saved: clean.length });
});

app.get('/api/jobs/:id/report', (req, res) => {
  const job = db.prepare(`${JOB_SELECT} WHERE j.id=?`).get(req.params.id);
  if (!job) return notFound(res);
  job.lines = db.prepare(`
    SELECT m.id AS material_id, m.name, m.unit, SUM(i.quantity) AS total, COUNT(*) AS entries
    FROM job_items i JOIN materials m ON m.id = i.material_id
    WHERE i.job_id = ? GROUP BY m.id ORDER BY m.name COLLATE NOCASE`).all(req.params.id);
  res.json(job);
});

// ---------- Static client (production) ----------
const dist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Server listening on http://localhost:${port}`));
