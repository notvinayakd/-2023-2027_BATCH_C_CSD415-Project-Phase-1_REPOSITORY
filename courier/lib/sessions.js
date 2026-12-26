// Sign-in sessions. They live in the database, because a host may answer two requests from
// two different servers. Only a hash of each token is stored.

const crypto = require('crypto');
const { config } = require('../config');
const { findAccount } = require('./accounts');
const { query } = require('./db');
const { unauthorized, forbidden } = require('./errors');

const COOKIE = 'courier_session';
const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: config.hosted, path: '/' };

const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');

function tokenFrom(req) {
  for (const part of (req.get('cookie') || '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE && value) return value;
  }
  return null;
}

async function startSession(res, account) {
  const token = crypto.randomBytes(32).toString('base64url');
  await query('DELETE FROM sessions WHERE expires_at < now()');
  await query(`INSERT INTO sessions VALUES ($1, $2, now() + $3 * interval '1 hour')`,
    [hash(token), account.id, config.sessionHours]);
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: config.sessionHours * 3600 * 1000 });
}

async function endSession(req, res) {
  const token = tokenFrom(req);
  if (token) await query('DELETE FROM sessions WHERE token_hash = $1', [hash(token)]);
  res.clearCookie(COOKIE, cookieOptions);
}

/** Sets req.account when the visitor is signed in. */
async function readSession(req, res, next) {
  const token = tokenFrom(req);
  if (token) {
    const [row] = await query(
      'SELECT account_id FROM sessions WHERE token_hash = $1 AND expires_at > now()', [hash(token)]);
    if (row) req.account = findAccount(row.account_id);
  }
  next();
}

const requireRole = (role) => (req, res, next) => {
  if (!req.account) throw unauthorized();
  if (req.account.role !== role) {
    throw forbidden(role === 'staff' ? 'Only courier staff can do this.' : 'Only a sender can do this.');
  }
  next();
};

module.exports = { startSession, endSession, readSession, requireRole };
