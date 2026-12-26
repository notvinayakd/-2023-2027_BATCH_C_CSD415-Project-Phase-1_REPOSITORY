// Settings, read once from the environment.

const path = require('path');

const hosted = Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';

const DEFAULT_PASSWORDS = {
  'sender-01': '1234',
  'staff-01': '1234',
  'staff-02': '1234'
};

const passwordVariable = (accountId) => `${accountId.toUpperCase().replace(/-/g, '_')}_PASSWORD`;

const passwords = Object.fromEntries(Object.entries(DEFAULT_PASSWORDS).map(
  ([id, fallback]) => [id, process.env[passwordVariable(id)] || fallback]));

const config = {
  hosted,
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || '',
  // Where the local database lives when DATABASE_URL is not set.
  dataDir: process.env.DATA_DIR || path.join(__dirname, 'data'),
  passwords,
  testingPhase: process.env.TESTING_PHASE !== 'false',
  sessionHours: Number(process.env.SESSION_HOURS || 8),
  // Failed sign-ins allowed per address in ten minutes.
  signInLimit: Number(process.env.SIGN_IN_LIMIT || 20)
};

/** Reasons this server must not run yet. Names settings, never their values. */
function problems() {
  const found = [];
  if (!(config.sessionHours > 0)) found.push('SESSION_HOURS must be a positive number.');
  if (!(config.signInLimit > 0)) found.push('SIGN_IN_LIMIT must be a positive number.');
  if (hosted) {
    if (!config.databaseUrl) found.push('DATABASE_URL is not set. Connect a Postgres database.');
    for (const [id, value] of Object.entries(passwords)) {
      if (value === DEFAULT_PASSWORDS[id] || value.length < 12) {
        found.push(`${passwordVariable(id)} must be set to a private password of at least 12 characters.`);
      }
    }
    if (new Set(Object.values(passwords)).size !== Object.keys(passwords).length) {
      found.push('Each account needs a different password.');
    }
  }
  return found;
}

module.exports = { config, problems };
