export function postgresSettings(env) {
  const mode = env.ONGI_DEPLOYMENT_MODE ?? 'service';
  if (!['demo', 'service'].includes(mode)) throw new Error('ONGI_DEPLOYMENT_MODE must be service or demo');
  const namespace = env.ONGI_DATABASE_NAMESPACE;
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(namespace ?? '')) {
    throw new Error('ONGI_DATABASE_NAMESPACE must be a distinct environment name');
  }
  if (Buffer.byteLength(env.ONGI_SECRET ?? '') < 32) throw new Error('ONGI_SECRET must be at least 32 bytes');
  return {
    demo: mode === 'demo',
    scope: `${namespace}:${mode}`,
    connectionString: env.DATABASE_URL ?? env.POSTGRES_URL,
    secret: env.ONGI_SECRET,
  };
}
