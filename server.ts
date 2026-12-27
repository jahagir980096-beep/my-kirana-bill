import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createLocalSyncRouter, getLanUrls } from './server/localSyncRouter.ts';

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  const httpServer = http.createServer(app);

  // Local hard-disk database + Direct Shop Wi-Fi LAN sync API (no Firebase, no Cloud)
  app.use(
    '/api/local-sync',
    createLocalSyncRouter({
      dataDir: path.join(process.cwd(), 'shop-data'),
      port: PORT,
    }),
  );

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
        return;
      }
      next();
    });
  }

  httpServer.listen(PORT, HOST, () => {
    const lanUrls = getLanUrls(PORT);
    console.log(`[MY KIRANA BILL] Local Disk & Wi-Fi Sync Server running on http://localhost:${PORT}`);
    if (lanUrls.length > 0) {
      console.log(`[MY KIRANA BILL] Shop Wi-Fi URLs: ${lanUrls.join(' , ')}`);
    }
  });
}

void startServer();
