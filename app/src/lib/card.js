import qrcode from 'qrcode-generator'
import { ethers } from 'ethers'

// 32 characters, without 0, O, 1 and I, which look alike on paper.
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

// 16 characters of 5 random bits each: 80 bits, far too many to guess.
export function newSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return [...bytes].map((b) => LETTERS[b % 32]).join('')
}

export const spaced = (secret) => secret.match(/.{1,4}/g)?.join('-') ?? ''
export const cleanSecret = (text) => text.toUpperCase().replace(/[^0-9A-Z]/g, '')

export const cardText = (address, secret) => `TLC1:${address}:${secret}`

// Returns null when the code is not a TrustLC card at all.
export function readCard(text) {
  const m = /^TLC1:(0x[0-9a-fA-F]{40}):([0-9A-Z]{16})$/.exec(text.trim())
  return m && ethers.isAddress(m[1]) ? { address: m[1], secret: m[2] } : null
}

export function qrModules(text) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const size = qr.getModuleCount()
  let path = ''
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`
  return { size, path }
}
