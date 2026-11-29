import { attachDatabasePool, waitUntil } from '@vercel/functions';
import { openVercelBackend } from '../server/vercel-backend.js';

let backend;

export default function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    const route = url.searchParams.get('__ongi_route');
    if (url.pathname === '/api/ongi' && (route === '/healthz' || /^\/api\/v1\/[a-zA-Z0-9/-]+$/.test(route ?? ''))) {
      url.searchParams.delete('__ongi_route');
      req.url = route + url.search;
    }
    backend ??= openVercelBackend(process.env, waitUntil, attachDatabasePool);
    return backend.handler(req, res);
  } catch {
    console.error('Unable to initialize Ongi API');
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: '잠시 뒤 다시 시도해 주세요.' } }));
  }
}
