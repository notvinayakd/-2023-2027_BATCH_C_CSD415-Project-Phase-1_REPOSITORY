// Starts the real app on a free port with an empty in-memory database.

process.env.NODE_ENV = 'test';
process.env.DATA_DIR = 'memory://';
process.env.SIGN_IN_LIMIT ??= '5';
delete process.env.VERCEL;

const app = require('../app');
const db = require('../lib/db');

const PASSWORDS = { 'sender-01': '1234', 'staff-01': '1234', 'staff-02': '1234' };

const BOOKING = {
  transportDocNo: 'AWB-TEST-1', recipientName: 'Test Foods Ltd', street: '9 Private Lane', city: 'Leeds',
  country: 'United Kingdom', packages: 2, weightKg: 10.5, contents: 'Secret spices'
};

async function start() {
  const server = app.listen(0);
  await new Promise((resolve) => { server.once('listening', resolve); });
  const base = `http://127.0.0.1:${server.address().port}`;

  /** A visitor with their own cookie. */
  function visitor() {
    let cookie = '';
    async function call(method, path, body) {
      const res = await fetch(base + path, {
        method,
        headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return { status: res.status, headers: res.headers, text, json };
    }
    return {
      get: (path) => call('GET', path),
      post: (path, body = {}) => call('POST', path, body),
      delete: (path) => call('DELETE', path)
    };
  }

  async function signedIn(accountId) {
    const v = visitor();
    const res = await v.post('/api/session', { accountId, password: PASSWORDS[accountId] });
    if (res.status !== 200) throw new Error(`sign-in failed: ${res.text}`);
    return v;
  }

  return {
    base, visitor, signedIn,
    stop: async () => { server.closeAllConnections(); server.close(); await db.close(); }
  };
}

module.exports = { start, BOOKING, PASSWORDS };
