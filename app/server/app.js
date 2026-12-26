// The file server. Exported without listening, so Vercel, start.js and the tests can use it.
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import { config, problems } from './config.js'
import { ApiError } from './errors.js'
import files from './files.js'
import session from './session.js'

const app = express()
app.disable('x-powered-by')
app.set('trust proxy', 1) // the host ends HTTPS in front of this app
app.use(helmet())
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

const setup = problems()
app.get('/api/health', (req, res) => res.json({ ok: !setup.length, chainId: config.chainId }))
app.use('/api', (req, res, next) => {
  if (setup.length) return res.status(503).json({ error: 'not_set_up', message: 'The file server is not set up yet.', problems: setup })
  next()
})

const limit = (perMinute) =>
  rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'rate_limited', message: 'Too many requests. Wait a minute and try again.' },
  })
const json = express.json({ limit: '4kb' })
app.use('/api/session', limit(60), json, session)
app.use('/api/files', limit(600), json, files)

app.use((req, res) => res.status(404).json({ error: 'not_found', message: 'There is nothing at this address.' }))

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.code, message: err.message })
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'bad_request', message: 'That request could not be read.' })
  console.error('[error]', err)
  res.status(500).json({ error: 'server_error', message: 'Something went wrong. Try again.' })
})

export default app
