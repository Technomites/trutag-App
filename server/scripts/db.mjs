// Runs a private MySQL instance for local development, so the project does not need the
// password of the machine's own MySQL service. Data lives in server/db/data (git-ignored).
// It listens on 127.0.0.1 only, port DB_PORT (default 3307). Root has no password, which is
// acceptable only because nothing outside this computer can connect.
//
//   npm run db          start it (npm run dev starts it too)
//   MYSQLD=path/to/mysqld.exe npm run db   if MySQL is installed somewhere else
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'db');
const data = path.join(root, 'data');
const ini = path.join(root, 'my.ini');
const port = Number(process.env.DB_PORT || 3308);
const candidates = [
  process.env.MYSQLD,
  'C:/Program Files/MySQL/MySQL Server 8.4/bin/mysqld.exe',
  'C:/Program Files/MySQL/MySQL Server 8.0/bin/mysqld.exe',
  '/usr/sbin/mysqld',
  '/usr/local/bin/mysqld',
  '/opt/homebrew/bin/mysqld',
].filter(Boolean);
const mysqld = candidates.find((p) => existsSync(p)) ?? 'mysqld';

const inUse = () => new Promise((resolve) => {
  const s = net.connect({ host: '127.0.0.1', port }, () => { s.end(); resolve(true); });
  s.on('error', () => resolve(false));
});

if (await inUse()) {
  console.log(`[db] something is already listening on 127.0.0.1:${port}; using it.`);
  process.exit(0);
}

mkdirSync(root, { recursive: true });
const slash = (p) => p.replace(/\\/g, '/');
writeFileSync(ini, `[mysqld]
datadir=${slash(data)}
port=${port}
bind-address=127.0.0.1
mysqlx=OFF
default-time-zone=+00:00
log-error=${slash(path.join(root, 'mysqld.log'))}
`);

if (!existsSync(data)) {
  console.log('[db] first run: creating the data folder…');
  const r = spawnSync(mysqld, [`--defaults-file=${ini}`, '--initialize-insecure'], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('[db] mysqld --initialize failed; see server/db/mysqld.log');
    process.exit(1);
  }
}

console.log(`[db] MySQL on 127.0.0.1:${port} (data in server/db/data)`);
const child = spawn(mysqld, [`--defaults-file=${ini}`, '--console'], { stdio: 'inherit' });
const stop = () => child.kill();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => process.exit(code ?? 0));
