// The three accounts. Their passwords come from the settings, never from this file.

const crypto = require('crypto');
const { config } = require('../config');

const ACCOUNTS = [
  { id: 'sender-01', role: 'sender', name: 'Malabar Demo Exports', city: 'Kochi', country: 'India' },
  { id: 'staff-01', role: 'staff' },
  { id: 'staff-02', role: 'staff' }
];

const findAccount = (id) => ACCOUNTS.find((a) => a.id === id) || null;

const digest = (text) => crypto.createHash('sha256').update(text, 'utf8').digest();

/** The account, or null. Takes the same time whether the account or the password is wrong. */
function checkPassword(id, password) {
  const account = findAccount(String(id ?? '').trim().toLowerCase());
  const expected = account ? config.passwords[account.id] : crypto.randomUUID();
  const match = crypto.timingSafeEqual(digest(expected), digest(String(password ?? '')));
  return account && match ? account : null;
}

module.exports = { ACCOUNTS, findAccount, checkPassword };
