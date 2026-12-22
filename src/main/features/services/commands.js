import { CscError } from '../../../shared/errors.js'
import { quote } from '../../ssh/quote.js'

export const NO_SYSTEMD = 'csc-no-systemd'
export const UNIT_FILES = 'csc-unit-files'
export const ACTIONS = Object.freeze(['start', 'stop', 'restart', 'enable', 'disable'])

// /run/systemd/system exists only where systemd is the running init system.
export const listScript = [
  `if ! command -v systemctl >/dev/null 2>&1 || [ ! -d /run/systemd/system ]; then echo ${NO_SYSTEMD}; exit 0; fi`,
  'export LC_ALL=C',
  'systemctl list-units --type=service --all --no-legend --no-pager --plain || exit',
  `echo ${UNIT_FILES}`,
  'systemctl list-unit-files --type=service --no-legend --no-pager',
].join('\n')

const UNIT = /^[A-Za-z0-9_][A-Za-z0-9:_.@\\-]*\.service$/

export function unitName(value) {
  if (typeof value !== 'string' || value.length > 255 || !UNIT.test(value)) {
    throw new CscError('INVALID_INPUT', 'That is not a service name.')
  }
  return value
}

export function actionScript(action, name) {
  if (!ACTIONS.includes(action)) throw new CscError('INVALID_INPUT', 'Unknown action.')
  return `LC_ALL=C systemctl --no-pager ${action} -- ${quote(unitName(name))}`
}
