import { ethers } from 'ethers'

export const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
export const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '')
export const shortHash = (h) => {
  const x = h.replace(/^0x/, '')
  return `${x.slice(0, 4)}…${x.slice(-4)}`
}

// 1500000000000000000n -> "1.5"
export function pol(wei) {
  const s = ethers.formatEther(wei)
  const n = Number(s)
  if (n !== 0 && n < 0.0001) return 'under 0.0001'
  return String(Math.round(n * 10000) / 10000)
}

const DAY = { day: 'numeric', month: 'short' }
const TIME = { hour: '2-digit', minute: '2-digit', hour12: false }
export const day = (t) => new Date(t * 1000).toLocaleDateString('en-GB', DAY)
export const fullDay = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { ...DAY, year: 'numeric' })
export const time = (t) => new Date(t * 1000).toLocaleTimeString('en-GB', TIME)
export const dayTime = (t) => `${day(t)}, ${time(t)}`

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
export function duration(seconds) {
  const s = Math.max(0, Math.round(seconds))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d >= 4) return plural(d, 'day')
  if (d) return h ? `${plural(d, 'day')} ${plural(h, 'hour')}` : plural(d, 'day')
  if (h) return h < 6 && m ? `${plural(h, 'hour')} ${m} min` : plural(h, 'hour')
  return `${Math.max(1, m)} min`
}
export const left = (deadline, now) => `${duration(deadline - now)} left`

export const quantity = (t) =>
  `${plural(t.packages, 'package')}, ${t.weightGrams / 1000} kg`
export const goodsTitle = (t) => `${t.goods.split(',')[0]}, ${plural(t.packages, 'package')}`

// An escrow's address looks exactly like a wallet address, which is confusing.
// So it is shown as a code with the same 40 characters: TLC-5FBD-B231-...
export const escrowCode = (addr) =>
  `TLC-${addr.slice(2).toUpperCase().match(/.{4}/g).join('-')}`
export const shortCode = (addr) =>
  `TLC-${addr.slice(2, 6).toUpperCase()}…${addr.slice(-4).toUpperCase()}`

// Takes an escrow code or a 0x address. Returns null when it is neither.
export function parseEscrowCode(input) {
  const hex = (input ?? '').trim().replace(/^(TLC[-\s]?|0x)/i, '').replace(/[\s-]/g, '')
  return /^[0-9a-fA-F]{40}$/.test(hex) ? ethers.getAddress(`0x${hex.toLowerCase()}`) : null
}
