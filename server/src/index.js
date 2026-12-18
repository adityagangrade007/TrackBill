import fs from 'node:fs';

// Load server/.env if present (optional). Must happen before the app and database modules read process.env.
const envFile = new URL('../.env', import.meta.url);
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const { default: app, runDueRecurring, runPushDigest, runPlanReminders } = await import('./app.js');
const { report } = await import('./monitor.js');
process.on('unhandledRejection', (e) => { console.error('unhandled rejection:', e); report(e, { source: 'process' }); });
const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`TrackBill API running on http://localhost:${port}`));
// Create any recurring invoices that are due, now and then every 30 minutes (also triggered lazily by requests, see app.js).
const tick = () => runDueRecurring().catch((e) => console.error('recurring run failed:', e.message));
tick();
setInterval(tick, 30 * 60 * 1000).unref();
// Daily payment summary as a push notification (from 9:00 India time; each device gets it once a day).
const digest = () => runPushDigest().catch((e) => console.error('push digest failed:', e.message));
setTimeout(digest, 20 * 1000).unref();
setInterval(digest, 30 * 60 * 1000).unref();
// Plan expiry emails (a no-op until email is configured).
const planMail = () => runPlanReminders().catch((e) => console.error('plan reminders failed:', e.message));
setTimeout(planMail, 40 * 1000).unref();
setInterval(planMail, 6 * 3600 * 1000).unref();
