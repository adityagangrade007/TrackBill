import fs from 'node:fs';

// Load server/.env if present (optional). Must happen before the app and database modules read process.env.
const envFile = new URL('../.env', import.meta.url);
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const { default: app } = await import('./app.js');
const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`TrackBill API running on http://localhost:${port}`));
