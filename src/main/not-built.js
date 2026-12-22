import { CscError } from '../shared/errors.js'

export function notBuilt() {
  throw new CscError('COMMAND_FAILED', 'This part of CSC is not built yet.')
}
