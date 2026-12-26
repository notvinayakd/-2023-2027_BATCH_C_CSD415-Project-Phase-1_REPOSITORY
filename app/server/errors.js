/** An answer for the person. `code` is for the app, `message` is a sentence to show. */
export class ApiError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}
