import { ethers } from 'ethers'
import { TESTING } from './config'
import { DOC_MEGABYTES, PART_BYTES, PROOF_MEGABYTES, TYPES } from './fileRules'
import { sampleDocuments } from './sampleDocs'
import { askAs, isSignedIn } from './session'

// Document and proof files stay off the blockchain. The file server keeps them
// and opens them only for the six wallets named in the escrow. The blockchain
// keeps their fingerprints, so a file that was changed is never shown.

export const DOC_ACCEPT = '.pdf,.jpg,.jpeg,.png'
export const PROOF_ACCEPT = '.pdf,.jpg,.jpeg,.png,.mp4,.webm'
const MEGABYTES = { doc: DOC_MEGABYTES, proof: PROOF_MEGABYTES }

export async function fingerprint(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return `0x${[...digest].map((b) => b.toString(16).padStart(2, '0')).join('')}`
}

// Reads a chosen file. Throws a sentence for the person when it cannot be used.
export async function readFile(file, kind = 'doc') {
  const ending = file.name.split('.').pop().toLowerCase()
  const allowed = (kind === 'doc' ? DOC_ACCEPT : PROOF_ACCEPT).split(',')
  if (!allowed.includes(`.${ending}`)) throw new Error(`Choose a file ending in ${allowed.join(', ')}.`)
  if (file.size === 0) throw new Error('This file is empty.')
  if (file.size > MEGABYTES[kind] * 1024 * 1024) throw new Error(`Choose a file under ${MEGABYTES[kind]} MB.`)
  const bytes = await file.arrayBuffer()
  // The type comes from the ending we allow, never from the file itself, so a
  // disguised web page cannot run inside the app when somebody opens it.
  return { name: file.name.slice(-200), type: TYPES[ending], size: file.size, bytes, hash: await fingerprint(bytes) }
}

// Files this page has already read, for each wallet apart.
const opened = new Map()
const keyOf = (account, hash) => `${account}:${hash}`
const pathOf = (hash, d) => `/files/${d.address.toLowerCase()}/${hash.toLowerCase()}`

async function upload(file, d, account) {
  const path = pathOf(file.hash, d)
  const { name, type, size } = file
  const { done } = await (await askAs(account, path, { method: 'POST', json: { name, type, size } })).json()
  if (!done) {
    for (let part = 0; part * PART_BYTES < size; part++) {
      const body = file.bytes.slice(part * PART_BYTES, (part + 1) * PART_BYTES)
      await askAs(account, `${path}/${part}`, { method: 'PUT', body })
    }
    await askAs(account, `${path}/done`, { method: 'POST' })
  }
  opened.set(keyOf(account, file.hash), file)
}

// One after the other: a phone's connection handles that better.
export async function putAll(files, d, account) {
  for (const file of files) await upload(file, d, account)
}

// Several proof files become one fingerprint: that of a small list naming each.
export async function putBundle(files, d, account) {
  if (!files.length) return ethers.ZeroHash
  await putAll(files, d, account)
  const bytes = new TextEncoder().encode(JSON.stringify(files.map(({ name, hash }) => ({ name, hash }))))
  const hash = await fingerprint(bytes)
  await upload({ name: 'list.json', type: TYPES.json, size: bytes.length, bytes, hash }, d, account)
  return hash
}

// The sample escrows never went through the server, so their documents are made
// again from the terms. Only on the local test chain.
async function sample(hash, d) {
  if (!TESTING || !d.trackingNumber) return null
  for (const wrong of [false, true])
    for (const doc of sampleDocuments(d, wrong))
      if ((await fingerprint(doc.bytes)) === hash) return { ...doc, hash, size: doc.bytes.length }
  return null
}

// { name, size }, or null when nobody added the file, or undefined while this
// wallet has not signed in. Never opens the wallet by itself.
export async function about(hash, d, account) {
  const have = opened.get(keyOf(account, hash)) ?? (await sample(hash, d))
  if (have) return have
  if (!isSignedIn(account)) return undefined
  try {
    return await (await askAs(account, pathOf(hash, d))).json()
  } catch (error) {
    if (error.status === 404) return null
    throw error
  }
}

// The whole file. Signs in first when needed.
export async function get(hash, d, account) {
  const key = keyOf(account, hash)
  const have = opened.get(key) ?? (await sample(hash, d))
  if (have) return have
  const path = pathOf(hash, d)
  const { name, type, size, parts } = await (await askAs(account, path)).json()
  const pieces = []
  for (let part = 0; part < parts; part++) pieces.push(await (await askAs(account, `${path}/${part}`)).arrayBuffer())
  const bytes = await new Blob(pieces).arrayBuffer()
  // The server is not trusted with this: the blockchain says what the file must be.
  if ((await fingerprint(bytes)) !== hash) throw new Error('This file was changed after it was presented, so it is not shown.')
  if (!Object.values(TYPES).includes(type)) throw new Error('This kind of file cannot be opened.')
  const file = { name, type, size, bytes, hash }
  opened.set(key, file)
  return file
}

export async function getBundle(hash, d, account) {
  const list = JSON.parse(new TextDecoder().decode((await get(hash, d, account)).bytes))
  return list.filter((f) => typeof f.name === 'string' && /^0x[0-9a-f]{64}$/.test(f.hash))
}

export async function openFile(hash, d, account) {
  // Opened before waiting, or the browser would block it as a pop-up.
  const tab = window.open('', '_blank')
  try {
    const file = await get(hash, d, account)
    const url = URL.createObjectURL(new Blob([file.bytes], { type: file.type }))
    if (tab) tab.location = url
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (error) {
    tab?.close()
    throw error
  }
}

export const sizeText = (n) =>
  n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
