import express from 'express';
import helmet from 'helmet';
import { errorHandler, csrfGuard } from './lib/http.js';
import { authRouter } from './lib/authflow.js';
import consoleRoutes from './routes/console.js';
import clientRoutes from './routes/client.js';
import clientAuthRoutes from './routes/clientAuth.js';
import stationRoutes from './routes/station.js';
import publicRoutes from './routes/public.js';
import { scheduleTick } from './lib/backup.js';
import { consoleAudit } from './lib/audit.js';

const app = express();
app.set('trust proxy', 'loopback'); // Next.js proxies /api on the same machine
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'same-site' } }));
app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => res.json({ ok: true }));

// Console (iinovon staff)
app.use('/console/api', csrfGuard);
app.use('/console/api/auth', authRouter('console'));
app.use('/console/api', consoleRoutes);

// Client dashboard
app.use('/api', csrfGuard);
app.use('/api/auth', authRouter('client'));
app.use('/api/auth', clientAuthRoutes); // forgot / reset / invitation
app.use('/api', clientRoutes);

// Encoding station (desktop app, bearer tokens, no cookies)
app.use('/station/api', stationRoutes);

// Customer pages
app.use('/public/api', publicRoutes);

app.use((req, res) => res.status(404).json({ error: { code: 'not_found', message: 'We couldn’t find that.' } }));
app.use(errorHandler);

const port = Number(process.env.PORT || 4200);
app.listen(port, '127.0.0.1', () => console.log(`TRUTAG Signal API on http://localhost:${port}`));

// Scheduled backups (console Backups page): checked once a minute.
const onScheduled = async ({ item, error, removed }) => {
  await consoleAudit(null, item
    ? { action: 'Scheduled backup taken', area: 'backups', detail: `${item.row_count} rows · ${item.file_name}${removed ? ` · ${removed} old scheduled backups removed` : ''}`, target_type: 'backup', target_id: item.id }
    : { action: 'Scheduled backup failed', area: 'backups', detail: String(error?.message || error).slice(0, 400) });
};
setInterval(() => void scheduleTick(onScheduled), 60_000).unref();
setTimeout(() => void scheduleTick(onScheduled), 5_000).unref();
