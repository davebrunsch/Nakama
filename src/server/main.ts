import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';

const app = new Hono();

app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    app: 'Nakama',
    node: process.version,
    timestamp: new Date().toISOString(),
  });
});

app.use('/*', serveStatic({ root: './dist/client' }));

app.get('*', (c) => {
  const indexPath = path.resolve(process.cwd(), 'dist', 'client', 'index.html');
  if (fs.existsSync(indexPath)) {
    return c.html(fs.readFileSync(indexPath, 'utf-8'));
  }
  return c.text('Nakama server running. Build the client with "npm run build".', 200);
});

const port = Number(process.env.PORT) || 3000;

serve({
  fetch: app.fetch,
  port,
});

console.log(`Nakama server listening on port ${port}`);
