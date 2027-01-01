import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { initDatabase } from './server/db.ts';
import { createApp } from './server/app.ts';
import { startBackgroundWorker, stopBackgroundWorker } from './server/jobs.ts';
import { startDailyBackupScheduler, stopDailyBackupScheduler } from './server/backup.ts';

initDatabase();
startBackgroundWorker();
startDailyBackupScheduler();

const app = createApp();
const PORT =
  process.env.NODE_ENV === 'production'
    ? Number(process.env.PORT || 3000)
    : Number(process.env.DEFAULT_APP_PORT || 3000);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (
        req.path.startsWith('/static/') ||
        req.path.startsWith('/uploads/') ||
        req.path.startsWith('/api/')
      ) {
        return res.status(404).end();
      }
      return res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`AIDOOMART server running on http://0.0.0.0:${PORT}`);
  });

  const handleShutdown = () => {
    stopBackgroundWorker();
    server.close(() => process.exit(0));
  };
  process.once('SIGTERM', handleShutdown);
  process.once('SIGINT', handleShutdown);
}

startServer();
