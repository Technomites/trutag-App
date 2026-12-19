# TRUTAG Signal

Secure NFC (NTAG 424 DNA) product authentication by iinovon. One monorepo:

| Folder | What | Tech | Port |
|---|---|---|---|
| `web/` | Super Admin console (`/console`), Client dashboard (`/dashboard`, `/login`), Customer pages (`/t/...`, `/r/...`, `/help`) | Next.js 16 (App Router, TypeScript) | 3100 |
| `server/` | API for all four apps | Node.js + Express 5 | 4200 |
| MySQL | Database `trutag_signal` | MySQL 8 | 3308 (private dev instance) or your own |
| `station/` | **Encoding Station desktop app** (Windows) with USB reader ACR122U | Electron | — |
| `packages/ntag424/` | NTAG 424 DNA crypto (SUN/CMAC), tag commands, simulated tag | Node crypto | — |

The API contract between all parts is in `CONTRACT.md`. The design handoff (docs + tokens) is in `design/`.

## Requirements

- Node.js 22 or newer (built on Node 26)
- MySQL 8 installed (the MySQL80 Windows service is fine)
- Windows for the Encoding Station (USB reader via `winscard.dll`)

## Run it in VS Code

Open the `trutag-signal` folder in VS Code, open a terminal (Ctrl + `) and run:

```powershell
npm install
```

If Electron did not download its program (the `node_modules/electron/dist` folder has no `electron.exe`), run:

```powershell
node node_modules/electron/install.js
```

### 1. Settings

```powershell
copy server\.env.example server\.env
```

Open `server\.env` and fill in:

- `KMS_MASTER_KEY` and `SECRETS_KEY`: two different random keys. Make each one with
  `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
  Keep them safe: losing `KMS_MASTER_KEY` makes every encoded tag unverifiable.
- Database: either keep `DB_PORT=3308` and use the private dev MySQL (step 2a), or point
  `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD` at your own MySQL (usually port 3306) and skip 2a.

### 2. Database

a) Private dev MySQL (optional, own terminal, keep it running):

```powershell
npm run db
```

b) Create the database and tables (safe to run again):

```powershell
npm run db:init
```

c) Optional demo data (client "iinovon", product, 10 encoded tags, 25 taps):

```powershell
npm run seed:demo
```

### 3. First Super Admin

No default passwords exist. Create the first account; it prints a one-time setup link (24 h):

```powershell
npm run staff:create -- you@example.com "Your Name" super_admin
```

### 4. Start API + web

```powershell
npm run dev
```

(`npm run dev` also starts the private MySQL from step 2a.) Then open:

- Super Admin console: open the setup link from step 3, choose a password, then sign in at http://localhost:3100/console/login and set up two-factor with an authenticator app.
- Client dashboard: http://localhost:3100/login. Client admins are invited from the console (Clients → Onboard client); invitation emails are printed in the API terminal while `SMTP_HOST` is empty.
- Customer page test: `node server/src/demoTap.js IIN-000003` prints a fresh tap link (after `seed:demo`).

### 5. Encoding Station (desktop)

```powershell
npm run station
```

1. In the console: Stations → Add station → copy the `stn_...` token (shown once).
2. In the station app paste the token, then sign in as an Operator (create one in console → iinovon team; the operator finishes password + two-factor setup at `/console/login` once).
3. Choose client · batch, plug in the ACR122U (or pick "Simulated reader" in Tag settings) and press Start.

Build the Windows installer: `npm run station:dist` (output in `station/dist/`). More in `station/README.md`.

## Tests

```powershell
npm test
```

## Production notes

- Set `NODE_ENV=production`, serve over HTTPS (cookies become `Secure`), and use a MySQL user without UPDATE/DELETE on `audit` and `console_audit` (see `npm run db:init` output).
- Replace the local KMS in `server/src/lib/kms.js` with AWS KMS / CloudHSM (same functions).
- Set `SMTP_*` for real emails, `WEB_URL` and `VERIFY_BASE_URL` (e.g. `https://verify.iinovontrutag.com`).
- Do not run `seed:demo` in production (it refuses when `NODE_ENV=production`).
- The tag writing code (NTAG 424 DNA secure messaging) is tested against the built-in simulated tag; test it with real ACR122U + NTAG 424 DNA tags before the first production run.
