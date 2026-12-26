// The Express app. Exported without listening, so that Vercel, start.js and the tests can
// all use it.

const express = require('express');
const helmet = require('helmet');
const path = require('path');
const { rateLimit } = require('express-rate-limit');

const { config, problems } = require('./config');
const { ApiError } = require('./lib/errors');
const { requestLogger } = require('./lib/logger');
const page = require('./lib/page');
const { readSession } = require('./lib/sessions');

const setupProblems = problems();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // The host ends HTTPS in front of this app.

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"]
    }
  },
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(requestLogger);

app.use(express.static(path.join(__dirname, 'public')));

if (setupProblems.length) {
  for (const p of setupProblems) console.error(`[setup] ${p}`);
  app.use((req, res) => {
    res.status(503).json({ error: 'not_set_up', message: 'This site is not set up yet.', problems: setupProblems });
  });
}

// A ceiling against runaway scripts. It counts per server instance, so it is approximate on
// a host that runs several. Sign-in has its own exact limit, kept in the database. No limit
// headers are sent, because they would differ from one reading of a record to the next.
app.use('/api', rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: false,
  legacyHeaders: false,
  message: { error: 'rate_limited', message: 'Too many requests. Wait a minute and try again.' }
}));
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

app.get('/healthz', (req, res) => res.json({ ok: true }));

// The public record comes before sessions and body parsing: it depends on neither.
app.use('/api/track', require('./routes/track'));

app.use('/api', express.json({ limit: '16kb' }), readSession);
app.use('/api/session', require('./routes/session'));
app.use('/api/shipments', require('./routes/shipments'));
app.use('/api/work', require('./routes/work'));

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'not_found', message: 'There is nothing at this address.' });
});

// Every other address is a screen, drawn in the browser by public/app.js.
app.get('/{*screen}', (req, res) => {
  res.set('Cache-Control', 'no-cache').type('html').send(page);
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof ApiError) {
    return res.status(err.status).json({ error: err.code, message: err.message, ...err.detail });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'too_large', message: 'That is too much data.' });
  }
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: 'bad_request', message: 'That request could not be read.' });
  }
  console.error('[error]', err);
  res.status(500).json({ error: 'server_error', message: 'Something went wrong. Try again.' });
});

module.exports = app;
