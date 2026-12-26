// Sign in, sign out, and who is signed in.

const express = require('express');
const { ipKeyGenerator } = require('express-rate-limit');
const { config } = require('../config');
const { ACCOUNTS, checkPassword } = require('../lib/accounts');
const { query } = require('../lib/db');
const { ApiError, invalid } = require('../lib/errors');
const { startSession, endSession } = require('../lib/sessions');

const router = express.Router();

const describe = (account) => ({
  account: account
    ? { id: account.id, role: account.role, name: account.name, city: account.city, country: account.country }
    : null,
  testingPhase: config.testingPhase,
  // The list on Sign in, for the testing phase only.
  demoAccounts: config.testingPhase ? ACCOUNTS.map(({ id, role }) => ({ id, role })) : []
});

router.get('/', (req, res) => res.json(describe(req.account)));

router.post('/', async (req, res) => {
  const { accountId, password } = req.body || {};
  const fields = {};
  if (!accountId) fields.accountId = 'Enter your account.';
  if (!password) fields.password = 'Enter the password.';
  if (Object.keys(fields).length) throw invalid(fields);

  // Groups IPv6 addresses by network, since one visitor can hold very many of them.
  const address = ipKeyGenerator(req.ip);
  // Counted before the check, so that many guesses sent at once are all counted.
  const [{ attempts }] = await query(`
    INSERT INTO sign_in_attempts AS a VALUES ($1, 1, now() + interval '10 minutes')
    ON CONFLICT (address) DO UPDATE SET
      attempts = CASE WHEN a.window_ends < now() THEN 1 ELSE a.attempts + 1 END,
      window_ends = CASE WHEN a.window_ends < now() THEN now() + interval '10 minutes' ELSE a.window_ends END
    RETURNING attempts`, [address]);
  if (attempts > config.signInLimit) {
    throw new ApiError(429, 'rate_limited', 'Too many tries. Wait ten minutes and try again.');
  }

  const account = checkPassword(accountId, password);
  if (!account) throw new ApiError(401, 'wrong_password', 'That account and password don’t match. Try again.');

  await query('DELETE FROM sign_in_attempts WHERE address = $1 OR window_ends < now()', [address]);
  await startSession(res, account);
  res.json(describe(account));
});

router.delete('/', async (req, res) => {
  await endSession(req, res);
  res.json(describe(null));
});

module.exports = router;
