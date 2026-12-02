/**
 * Custom server: Next (UI + HTTP API) and the fake Pusher WebSocket on ONE port.
 * Next route handlers cannot host a WebSocket, so upgrades on `/app/*` go to the
 * Pusher server; every other upgrade (Next dev HMR) goes back to Next.
 */
import http from 'node:http';
import next from 'next';
import { setHub } from './src/lib/hub';
import { PusherServer } from './src/lib/pusher-server';
import { stopRecordedPlayer } from './src/lib/recorded-player';
import { runSchedulerPass } from './src/lib/scheduler';
import { getState } from './src/lib/store';

const PORT = Number(process.env.PORT ?? 4200);
const HOST = process.env.HOST ?? '0.0.0.0';
const dev = process.env.NODE_ENV !== 'production';
const SCHEDULER_MS = 1_000;

async function main(): Promise<void> {
  const app = next({ dev, hostname: 'localhost', port: PORT });
  const handle = app.getRequestHandler();
  await app.prepare();
  const nextUpgrade = app.getUpgradeHandler();

  getState(); // load or seed the snapshot before the first request
  const pusher = new PusherServer();
  setHub(pusher);

  const server = http.createServer((req, res) => {
    void handle(req, res);
  });
  server.on('upgrade', (req, socket, head) => {
    if (req.url?.startsWith('/app/')) {
      pusher.handleUpgrade(req, socket, head);
    } else {
      void nextUpgrade(req, socket, head);
    }
  });

  let running = false;
  const scheduler = setInterval(() => {
    if (running) return;
    running = true;
    runSchedulerPass()
      .catch((err: unknown) => console.error('[aramnet-sim] scheduler error', err))
      .finally(() => {
        running = false;
      });
  }, SCHEDULER_MS);

  server.listen(PORT, HOST, () => {
    console.log(`[aramnet-sim] http + ws on http://localhost:${PORT} (${dev ? 'dev' : 'production'})`);
  });

  const shutdown = () => {
    clearInterval(scheduler);
    stopRecordedPlayer();
    pusher.closeAll(1001, 'server shutting down');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2_000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err: unknown) => {
  console.error('[aramnet-sim] failed to start', err);
  process.exit(1);
});
