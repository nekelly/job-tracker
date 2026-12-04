// Emergency recovery: set the password of the "admin" user (creating it if missing).
//   node server/reset-admin.js <new password>
// In Docker:  docker compose run --rm tracker node server/reset-admin.js "<new password>"
const path = require('path');
const Database = require('better-sqlite3');
const { hashPassword, passwordProblem } = require('./auth');

(async () => {
  const pw = process.argv[2];
  const problem = passwordProblem(pw);
  if (problem) { console.error(problem + '\nUsage: node server/reset-admin.js <new password>'); process.exit(1); }

  const db = new Database(process.env.DB_FILE || path.join(__dirname, 'tracker.db'));
  db.pragma('foreign_keys = ON');
  const hash = await hashPassword(pw);
  const row = db.prepare('SELECT id FROM users WHERE username = ?').get('admin');
  if (row) {
    db.prepare('UPDATE users SET password_hash = ?, is_admin = 1 WHERE id = ?').run(hash, row.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);
    console.log('Password for "admin" updated; existing admin sessions were signed out.');
  } else {
    db.prepare('INSERT INTO users (username, password_hash, is_admin) VALUES (?, ?, 1)').run('admin', hash);
    console.log('User "admin" created.');
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
