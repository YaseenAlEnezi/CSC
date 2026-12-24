import { CscError } from '../../../shared/errors.js'

export const MAX_STEPS = 50
const MAX_STEP = 2000

const refuse = (message) => {
  throw new CscError('INVALID_INPUT', message)
}

/** What is saved of an action. Empty steps are dropped. */
export function actionFields(action) {
  const name = typeof action?.name === 'string' ? action.name.trim() : ''
  if (!name || name.length > 80) refuse('Give the action a name.')
  if (!Array.isArray(action.steps)) refuse('Add at least one command.')
  const steps = action.steps.map((step) => (typeof step === 'string' ? step.trim() : '')).filter(Boolean)
  if (!steps.length) refuse('Add at least one command.')
  if (steps.length > MAX_STEPS) refuse(`An action can have up to ${MAX_STEPS} commands.`)
  // eslint-disable-next-line no-control-regex
  if (steps.some((step) => step.length > MAX_STEP || /[\x00\x01\r\n]/.test(step))) {
    refuse('A command is too long, or has a character that cannot be sent.')
  }
  return { name, steps }
}
