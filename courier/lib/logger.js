// One line per request. Request bodies are never logged: they can hold passwords.

function requestLogger(req, res, next) {
  const started = Date.now();
  res.on('finish', () => {
    if (process.env.NODE_ENV === 'test') return;
    const path = req.originalUrl.split('?')[0];
    console.log(`${req.method} ${path} ${res.statusCode} ${Date.now() - started}ms ${req.account?.id || '-'}`);
  });
  next();
}

module.exports = { requestLogger };
