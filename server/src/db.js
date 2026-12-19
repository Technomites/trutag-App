import mysql from 'mysql2/promise';

export const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3308),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'trutag_signal',
  connectionLimit: 10,
  timezone: 'Z',
  dateStrings: false,
  supportBigNumbers: true,
  bigNumberStrings: false,
});

// Store and compare every DATETIME in UTC (NOW(3), CURRENT_TIMESTAMP defaults and JS Dates agree).
pool.pool.on('connection', (conn) => conn.query("SET time_zone = '+00:00'"));

/** Run a query and return rows. */
export async function q(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

/** First row or null. */
export async function one(sql, params = []) {
  const rows = await q(sql, params);
  return rows[0] ?? null;
}

/** Run fn(conn) inside a transaction. conn has the same q/one helpers. */
export async function tx(fn) {
  const conn = await pool.getConnection();
  const helpers = {
    q: async (sql, params = []) => (await conn.query(sql, params))[0],
    one: async (sql, params = []) => (await conn.query(sql, params))[0][0] ?? null,
    conn,
  };
  try {
    await conn.beginTransaction();
    const out = await fn(helpers);
    await conn.commit();
    return out;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}
