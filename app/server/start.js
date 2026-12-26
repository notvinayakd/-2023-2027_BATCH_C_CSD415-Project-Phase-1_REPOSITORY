// Runs the file server on your own computer. Vercel uses api/index.js instead.
import app from './app.js'
import { config, problems } from './config.js'
import { close } from './db.js'

const found = problems()
if (found.length) {
  console.error('The file server is not starting:')
  for (const p of found) console.error(`  - ${p}`)
  process.exit(1)
}
const server = app.listen(config.port, '127.0.0.1', () => console.log(`File server on http://localhost:${config.port}`))
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => {
    server.close(() => close().finally(() => process.exit(0)))
    setTimeout(() => process.exit(1), 5000).unref()
  })
