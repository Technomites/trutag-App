// Creates the database and tables. Safe to run again.
import mysql from 'mysql2/promise';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INDUSTRIES } from './industries.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const name = process.env.DB_NAME || 'trutag_signal';
const conn = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3308),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  multipleStatements: true,
  timezone: 'Z',
});
await conn.query(`CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
await conn.query(`USE \`${name}\``);
await conn.query(readFileSync(path.join(here, '..', 'schema.sql'), 'utf8'));

// Upgrades for databases made before a column existed (CREATE TABLE IF NOT EXISTS leaves old tables as they are).
const hasColumn = async (table, column) => {
  const [rows] = await conn.query('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [name, table, column]);
  return rows.length > 0;
};
if (!(await hasColumn('client', 'industry_id'))) {
  await conn.query(`ALTER TABLE client ADD COLUMN industry_id INT UNSIGNED NULL AFTER website, ADD KEY ix_client_industry (industry_id),
    ADD CONSTRAINT fk_client_industry FOREIGN KEY (industry_id) REFERENCES industry(id)`);
  console.log('[db:init] added client.industry_id');
}
if (!(await hasColumn('client', 'backup_allowed'))) {
  await conn.query('ALTER TABLE client ADD COLUMN backup_allowed TINYINT(1) NOT NULL DEFAULT 0 AFTER industry_id');
  console.log('[db:init] added client.backup_allowed');
}
// Station token kept encrypted (AES-GCM, SECRETS key) so the console can show and copy it again. Older stations have
// none until a new token is made.
if (!(await hasColumn('station', 'token_enc'))) {
  await conn.query('ALTER TABLE station ADD COLUMN token_enc VARCHAR(255) NULL AFTER token_hint');
  console.log('[db:init] added station.token_enc');
}
if (!(await hasColumn('backup_settings', 'copy_dir'))) {
  await conn.query('ALTER TABLE backup_settings ADD COLUMN copy_dir VARCHAR(400) NULL AFTER keep_last');
  console.log('[db:init] added backup_settings.copy_dir');
}
// Product categories: product.category was free text. The first time category_id is added, every client gets one
// category per distinct old value (trimmed, empty skipped; the _ci collation merges case differences) and each product
// is linked to it. This runs once, so a category a client later deletes is not brought back. The old text column stays.
if (!(await hasColumn('product', 'category_id'))) {
  await conn.query(`ALTER TABLE product ADD COLUMN category_id INT UNSIGNED NULL AFTER category, ADD KEY ix_product_category (category_id),
    ADD CONSTRAINT fk_product_category FOREIGN KEY (category_id) REFERENCES product_category(id)`);
  const [made] = await conn.query(
    `INSERT IGNORE INTO product_category (client_id, name, created_at)
     SELECT client_id, MIN(TRIM(category)), MIN(created_at) FROM product
     WHERE category IS NOT NULL AND TRIM(category) <> '' GROUP BY client_id, TRIM(category)`);
  const [linked] = await conn.query(
    `UPDATE product p JOIN product_category c ON c.client_id = p.client_id AND c.name = TRIM(p.category)
     SET p.category_id = c.id WHERE p.category_id IS NULL AND p.category IS NOT NULL AND TRIM(p.category) <> ''`);
  console.log(`[db:init] added product.category_id · ${made.affectedRows} categories made · ${linked.affectedRows} products linked`);
}

const [[areaCol]] = await conn.query("SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'console_audit' AND COLUMN_NAME = 'area'", [name]);
const AUDIT_AREAS = ['sign-in', 'clients', 'industries', 'team', 'stations', 'settings', 'backups', 'profile'];
if (areaCol && AUDIT_AREAS.some((x) => !areaCol.t.includes(`'${x}'`))) {
  await conn.query(`ALTER TABLE console_audit MODIFY area ENUM(${AUDIT_AREAS.map((x) => `'${x}'`).join(',')}) NOT NULL`);
  console.log(`[db:init] console_audit.area is now: ${AUDIT_AREAS.join(', ')}`);
}

// The standard industry list (src/industries.js), only when the list is empty. Super Admins manage it on the console Industries page.
const [[{ n: industries }]] = await conn.query('SELECT COUNT(*) AS n FROM industry');
if (!industries) {
  const now = new Date(); // stored as UTC (timezone 'Z' above), like the rest of the app
  await conn.query('INSERT INTO industry (name, description, created_at) VALUES ?', [INDUSTRIES.map((x) => [x.name, x.description, now])]);
  console.log(`[db:init] added ${INDUSTRIES.length} industries`);
}
console.log(`[db:init] database ${name} ready`);
console.log('[db:init] Production: connect the API with a MySQL user that has no UPDATE/DELETE on audit and console_audit:');
console.log(`  GRANT SELECT, INSERT ON \`${name}\`.audit TO 'trutag_api'@'%'; GRANT SELECT, INSERT ON \`${name}\`.console_audit TO 'trutag_api'@'%';`);
await conn.end();
