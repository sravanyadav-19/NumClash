/** A display-ready failure coming from the server or the local engine. */
export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

export const NETWORK_ERROR = 'NETWORK_ERROR';
export const TIMEOUT_ERROR = 'TIMEOUT_ERROR';

/**
 * Normalise anything thrown into { code, message } the UI can render.
 * Never returns a silent empty state: every failure gets a sentence.
 */
export function toApiError(error) {
  if (error instanceof ApiError) return error;

  if (error?.isGameError) {
    return new ApiError(error.code, error.message);
  }

  if (error?.code && error?.message) {
    return new ApiError(error.code, error.message);
  }

  return new ApiError(
    'UNKNOWN',
    error?.message || 'Something went wrong. Check your connection and try again.',
  );
}

/** Map common socket-level failures to friendly copy. */
export function describeSocketProblem(reason) {
  if (reason === 'transport close' || reason === 'transport error') {
    return 'Lost the connection to the server. Trying to reconnect…';
  }
  if (reason === 'timeout') return 'The server took too long to respond.';
  return 'Could not reach the game server. Trying to reconnect…';
}
