import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
const root = process.cwd();
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.md': 'text/plain; charset=utf-8' };
const port = Number(process.env.PORT || 5173);
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let pathname = decodeURIComponent(url.pathname).replace(/^\/myMeetBook(?=\/|$)/, '');
    const file = path.resolve(root, '.' + (pathname || '/'));
    if (!file.startsWith(root + path.sep) && file !== root) throw new Error('Forbidden');
    if (path.relative(root, file).split(path.sep).some(p => p.startsWith('.'))) throw new Error('Forbidden');
    const target = (await stat(file)).isDirectory() ? path.join(file, 'index.html') : file;
    res.writeHead(200, { 'Content-Type': types[path.extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(await readFile(target));
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`myMeetBook: http://localhost:${port}/myMeetBook/`));
