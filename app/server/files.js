// Documents and proof files. Only the six wallets named in an escrow can open its files,
// and only the buyer and the seller can add any.
//
// Files travel in parts, because hosts limit the size of one request.
import { createHash } from 'node:crypto'
import express from 'express'
import { config } from './config.js'
import { hasEnded, peopleOf } from './chain.js'
import { query } from './db.js'
import { ApiError } from './errors.js'
import { requireWallet } from './session.js'
import { PART_BYTES, PROOF_MEGABYTES, TYPES } from '../src/lib/fileRules.js'

const MAX_FILE = PROOF_MEGABYTES * 1024 * 1024
const router = express.Router({ mergeParams: true })
router.use(requireWallet)

router.use('/:escrow/:hash', async (req, res, next) => {
  const escrow = req.params.escrow.toLowerCase()
  const hash = req.params.hash.toLowerCase()
  if (!/^0x[0-9a-f]{40}$/.test(escrow) || !/^0x[0-9a-f]{64}$/.test(hash)) {
    throw new ApiError(400, 'bad_address', 'That is not a file address.')
  }
  const people = await peopleOf(escrow)
  if (![people.buyer, people.seller, people.arbitrator, ...people.attestors].includes(req.wallet)) {
    throw new ApiError(403, 'not_yours', 'Only the people in this escrow can open its files.')
  }
  const mayAdd = [people.buyer, people.seller].includes(req.wallet)
  if (req.method !== 'GET' && !mayAdd) throw new ApiError(403, 'read_only', 'Only the buyer and the seller add files.')
  req.at = [escrow, hash]
  next()
})

/** What the file is, for whoever may read it. */
router.get('/:escrow/:hash', async (req, res) => {
  res.json(await complete(req.at))
})

router.get('/:escrow/:hash/:part', async (req, res) => {
  const file = await complete(req.at)
  const [part] = await query(
    'SELECT bytes FROM file_parts WHERE escrow = $1 AND hash = $2 AND uploaded_by = $3 AND part = $4',
    [...req.at, file.uploadedBy, partNumber(req.params.part, file.parts)]
  )
  // Never shown by the browser directly, so a disguised web page cannot run here.
  res.type('application/octet-stream').set('Content-Disposition', 'attachment').send(Buffer.from(part.bytes))
})

/** Announces a file. Answers { done: true } when it is already here. */
router.post('/:escrow/:hash', async (req, res) => {
  const { name, type, size } = req.body ?? {}
  if (typeof name !== 'string' || !name || name.length > 200) throw new ApiError(400, 'bad_name', 'The file needs a shorter name.')
  if (!Object.values(TYPES).includes(type)) throw new ApiError(400, 'bad_type', 'This kind of file cannot be added.')
  if (!Number.isInteger(size) || size < 1 || size > MAX_FILE) throw new ApiError(413, 'too_large', `Choose a file under ${PROOF_MEGABYTES} MB.`)
  if (await find(req.at)) return res.json({ done: true })
  if (await hasEnded(req.at[0])) throw new ApiError(409, 'ended', 'This escrow has ended, so nothing can be added.')

  // Uploads that were never finished must not use up the space.
  await query("DELETE FROM files WHERE NOT complete AND uploaded_at < now() - interval '1 hour'")
  const [{ used }] = await query('SELECT coalesce(sum(size), 0)::float8 AS used FROM files WHERE escrow = $1 AND hash <> $2', req.at)
  if (used + size > config.escrowBytes) throw new ApiError(413, 'full', 'This escrow has no room for more files.')
  await query('DELETE FROM files WHERE escrow = $1 AND hash = $2 AND uploaded_by = $3 AND NOT complete', [...req.at, req.wallet])
  await query('INSERT INTO files (escrow, hash, name, type, size, parts, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6, $7)', [
    ...req.at, name, type, size, Math.ceil(size / PART_BYTES), req.wallet,
  ])
  res.status(201).json({ done: false })
})

router.put('/:escrow/:hash/:part', express.raw({ type: () => true, limit: PART_BYTES }), async (req, res) => {
  const [file] = await query('SELECT parts, size, complete FROM files WHERE escrow = $1 AND hash = $2 AND uploaded_by = $3', [...req.at, req.wallet])
  if (!file || file.complete) throw new ApiError(409, 'not_announced', 'Start the upload again.')
  const part = partNumber(req.params.part, file.parts)
  const expected = part < file.parts - 1 ? PART_BYTES : file.size - PART_BYTES * (file.parts - 1)
  if (!Buffer.isBuffer(req.body) || req.body.length !== expected) throw new ApiError(400, 'bad_part', 'Part of the file is missing. Try again.')
  await query(
    `INSERT INTO file_parts VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (escrow, hash, uploaded_by, part) DO UPDATE SET bytes = excluded.bytes`,
    [...req.at, req.wallet, part, req.body]
  )
  res.status(204).end()
})

/** Checks that the parts really add up to the fingerprint, then opens the file to the others. */
router.post('/:escrow/:hash/done', async (req, res) => {
  const mine = [...req.at, req.wallet]
  const [file] = await query('SELECT parts, complete FROM files WHERE escrow = $1 AND hash = $2 AND uploaded_by = $3', mine)
  if (!file) throw new ApiError(409, 'not_announced', 'Start the upload again.')
  if (!file.complete) {
    const sum = createHash('sha256')
    for (let part = 0; part < file.parts; part++) {
      const [row] = await query('SELECT bytes FROM file_parts WHERE escrow = $1 AND hash = $2 AND uploaded_by = $3 AND part = $4', [...mine, part])
      if (!row) throw new ApiError(409, 'bad_part', 'Part of the file is missing. Try again.')
      sum.update(row.bytes)
    }
    if (`0x${sum.digest('hex')}` !== req.at[1]) {
      await query('DELETE FROM files WHERE escrow = $1 AND hash = $2 AND uploaded_by = $3', mine)
      throw new ApiError(400, 'bad_hash', 'The file arrived damaged. Try again.')
    }
    await query('UPDATE files SET complete = true WHERE escrow = $1 AND hash = $2 AND uploaded_by = $3', mine)
  }
  res.json({ done: true })
})

const find = async (at) =>
  (await query(
    'SELECT name, type, size, parts, uploaded_by AS "uploadedBy" FROM files WHERE escrow = $1 AND hash = $2 AND complete ORDER BY uploaded_at LIMIT 1',
    at
  ))[0]

async function complete(at) {
  const file = await find(at)
  if (!file) throw new ApiError(404, 'no_file', 'This file was not added.')
  return file
}

function partNumber(text, parts) {
  const part = Number(text)
  if (!/^\d{1,3}$/.test(text) || part >= parts) throw new ApiError(400, 'bad_part', 'There is no such part.')
  return part
}

export default router
