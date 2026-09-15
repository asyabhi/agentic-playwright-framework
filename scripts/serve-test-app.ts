import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const port = Number(process.env.TEST_APP_PORT ?? 4700);
const html = fs.readFileSync(path.resolve('test-app/index.html'));

http
  .createServer((req, res) => {
    if (req.url?.startsWith('/health')) return void res.end('ok');
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(html); // single-page app: every path serves the same document
  })
  .listen(port, '127.0.0.1', () => console.log(`test app on http://127.0.0.1:${port}`));
