export const ERROR_CODES = Object.freeze({
  NOT_CONNECTED: 'NOT_CONNECTED',
  AUTH_FAILED: 'AUTH_FAILED',
  HOST_KEY_CHANGED: 'HOST_KEY_CHANGED',
  TIMEOUT: 'TIMEOUT',
  CANCELLED: 'CANCELLED',
  SUDO_REQUIRED: 'SUDO_REQUIRED',
  TOOL_MISSING: 'TOOL_MISSING',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  COMMAND_FAILED: 'COMMAND_FAILED',
  INVALID_INPUT: 'INVALID_INPUT',
})

/** An error whose code and message are safe to show in the renderer. */
export class CscError extends Error {
  /**
   * @param {keyof typeof ERROR_CODES} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message)
    this.name = 'CscError'
    this.code = code
  }
}
