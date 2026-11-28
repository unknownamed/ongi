import pg from 'pg';

export function openPostgres(connectionString) {
  if (!connectionString) throw new Error('DATABASE_URL is required');
  const pool = new pg.Pool({ connectionString, max: 4, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10_000,
    allowExitOnIdle: true });
  pool.on('error', () => console.error('Unexpected PostgreSQL connection error'));
  return pool;
}

export async function inTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export const lockScope = (client, family, scope) =>
  client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [family, scope]);
