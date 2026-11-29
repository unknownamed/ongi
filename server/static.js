import { readFileSync } from 'node:fs';

export function createStaticHandler() {
  const files = new Map([
    ['/', ['index.html', 'text/html']],
    ['/index.html', ['index.html', 'text/html']],
    ['/css/style.css', ['css/style.css', 'text/css']],
    ['/js/api.js', ['js/api.js', 'text/javascript']],
    ['/js/app.js', ['js/app.js', 'text/javascript']],
  ].map(([path, [name, type]]) => [path, {
    content: readFileSync(new URL('../public/' + name, import.meta.url)), type,
  }]));
  return (req, res) => {
    const file = files.get(new URL(req.url, 'http://127.0.0.1').pathname);
    if (!file || !['GET', 'HEAD'].includes(req.method)) return false;
    res.setHeader('Content-Type', file.type + '; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(req.method === 'HEAD' ? undefined : file.content);
    return true;
  };
}
