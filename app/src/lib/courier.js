import { COURIER_URL, TESTING, WITNESS_URL } from './config'

// The courier's public record, in the shape described in courier/COURIER_SPEC.md.
// This plain reading only tells the app when something is worth checking. What an
// attestor votes on comes from proveRecord(), which has a zkTLS proof behind it.

const recent = new Map() // the screens refresh often; the courier need not be asked each time
export async function readCourier(trackingNumber) {
  const last = recent.get(trackingNumber)
  if (last && Date.now() - last.at < (TESTING ? 2500 : 20_000)) return last.record
  let record = null
  try {
    const response = await fetch(`${COURIER_URL}/api/track/${encodeURIComponent(trackingNumber)}`)
    if (response.ok) record = await response.json()
  } catch {
    // The courier's website is not reachable. Try again on the next refresh.
  }
  recent.set(trackingNumber, { at: Date.now(), record })
  return record
}

// Asks the checker on this computer to open the courier's page with TLSNotary.
// Returns { record, site, checkedAt, tookMs } or throws a sentence for the person.
export async function proveRecord(trackingNumber) {
  let response
  try {
    response = await fetch(`${WITNESS_URL}/check/${encodeURIComponent(trackingNumber)}`)
  } catch {
    const error = new Error('Your zkTLS checker is not running on this computer.')
    error.notRunning = true
    throw error
  }
  const answer = await response.json()
  if (!response.ok) throw new Error(`${answer.message}.`.replace('..', '.'))
  if (answer.site !== new URL(COURIER_URL).host && !TESTING) throw new Error(`Your checker is set up for another website: ${answer.site}.`)
  return answer
}

export const isDelivered = (record) => record?.statusCode === 5
export const deliveredTime = (record) => Date.parse(record.statusSetAt) / 1000
export const trackingPage = (trackingNumber) => `${COURIER_URL}/track/${trackingNumber}`
