// Every failed API call answers { error: <code>, message: <sentence>, ... }.

class ApiError extends Error {
  constructor(status, code, message, detail = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

module.exports = {
  ApiError,
  invalid: (fields) => new ApiError(400, 'invalid', 'Check the marked fields.', { fields }),
  unauthorized: () => new ApiError(401, 'unauthorized', 'Sign in to do this.'),
  forbidden: (message) => new ApiError(403, 'forbidden', message),
  notFound: (message) => new ApiError(404, 'not_found', message),
  conflict: (message) => new ApiError(409, 'conflict', message)
};
