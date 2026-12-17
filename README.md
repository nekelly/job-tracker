# Job Materials Tracker

Tracks electrical materials used on customer jobs. React + Tailwind frontend, Node/Express API, SQLite database.

## Requirements

- Node.js 18 or newer
- npm

## Build and run locally

From the project root:

```bash
npm run install:all     # installs server and client dependencies (first time only)
npm run build           # builds the React client into client/dist
npm start               # starts the server on http://localhost:3001
```

Open http://localhost:3001. The server serves both the API and the built client.

## First login

On first start, with no users in the database, the server creates the user **admin**:

- If the `ADMIN_PASSWORD` environment variable is set, that is the password.
- Otherwise a random password is printed **once** in the server console. Copy it, sign in, then change it from the account menu.

Set it explicitly like this:

```powershell
$env:ADMIN_PASSWORD = "choose-something-long"; npm start     # PowerShell
```
```bash
ADMIN_PASSWORD="choose-something-long" npm start             # bash
```

Forgot the admin password?

```bash
node server/reset-admin.js "new-password-here"
```

## Development (auto-reload)

Run these in two terminals:

```bash
npm run dev          # API on http://localhost:3001 (restarts on changes)
npm run dev:client   # Vite dev server on http://localhost:5173 (proxies /api to the API)
```

Use http://localhost:5173 while developing.

## Configuration

| Variable         | Default                | Purpose                                         |
|------------------|------------------------|-------------------------------------------------|
| `PORT`           | `3001`                 | Port the server listens on                      |
| `DB_FILE`        | `server/tracker.db`    | SQLite database file (created automatically)    |
| `ADMIN_PASSWORD` | random, printed once   | Initial password for `admin` (first start only) |

The database file is created on first run. To start fresh, stop the server and delete `server/tracker.db*`.

## Docker

```bash
docker compose up -d --build     # then open http://<host>:3001
```

The database lives in the `tracker-data` Docker volume. To see the generated admin password on first start: `docker compose logs tracker`.
