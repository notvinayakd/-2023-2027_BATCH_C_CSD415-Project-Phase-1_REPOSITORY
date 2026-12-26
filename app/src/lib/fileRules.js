// Rules about files that the app and the server share.
export const TYPES = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  mp4: 'video/mp4',
  webm: 'video/webm',
  json: 'application/json', // only the app's own list of proof files
}
export const DOC_MEGABYTES = 10
export const PROOF_MEGABYTES = 25
export const PART_BYTES = 3 * 1024 * 1024
