// Deletes every shipment and puts the seven samples back. Run with: npm run reset
// Stop the local server first. A hosted database is only touched with: npm run reset -- --hosted

const { config } = require('../config');
const db = require('../lib/db');

async function main() {
  if (config.databaseUrl && !process.argv.includes('--hosted')) {
    console.error('DATABASE_URL is set, so this would delete the hosted shipments.');
    console.error('If you mean that, run: npm run reset -- --hosted');
    process.exitCode = 1;
    return;
  }
  await db.reset();
  await db.close();
  console.log('Done. Only the seven sample shipments are left.');
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
