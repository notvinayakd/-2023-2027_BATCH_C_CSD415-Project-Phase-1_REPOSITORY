// Runs the site on your own computer. Vercel uses app.js directly.

const app = require('./app');
const { config, problems } = require('./config');
const db = require('./lib/db');

const found = problems();
if (found.length) {
  console.error('Not starting:');
  for (const p of found) console.error(`  - ${p}`);
  process.exit(1);
}

const server = app.listen(config.port, () => {
  console.log(`DemoShip Courier is running at http://localhost:${config.port}`);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => db.close().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10000).unref();
  });
}
