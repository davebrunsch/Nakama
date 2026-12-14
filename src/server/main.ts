import 'dotenv/config';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import fs from 'node:fs';
import path from 'node:path';
import { checkDbConnection } from './db';
import { ensurePhase5Schema, ensureSchema } from './db/ensureSchema';
import { authRoutes } from './routes/auth';
import { catalogRoutes } from './routes/catalog';
import { giftRoutes } from './routes/gifts';
import { libraryRoutes } from './routes/library';
import { loanRoutes } from './routes/loans';
import { scannerRoutes } from './routes/scanner';
import { shareRoutes } from './routes/share';
import { statsRoutes } from './routes/stats';
import { userRoutes } from './routes/users';

const app = new Hono();

app.use('*', secureHeaders());

app.get('/api/health', async (c) => {
  const dbOk = await checkDbConnection();
  return c.json({
    ok: true,
    app: 'Nakama',
    node: process.version,
    db: dbOk,
    timestamp: new Date().toISOString(),
  });
});

app.route('/api/auth', authRoutes);
app.route('/api/users', userRoutes);
app.route('/api/catalog', catalogRoutes);
app.route('/api/library', libraryRoutes);
app.route('/api/loans', loanRoutes);
app.route('/api/scanner', scannerRoutes);
app.route('/api/gifts', giftRoutes);
app.route('/api/share', shareRoutes);
app.route('/api/stats', statsRoutes);

void ensurePhase5Schema();
void ensureSchema();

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
