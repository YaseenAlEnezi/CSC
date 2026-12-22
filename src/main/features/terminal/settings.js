import { CscError } from '../../../shared/errors.js'

export const FONT_SIZES = { min: 9, max: 28 }

/** @param {any} value */
export function checkSettings(value) {
  const theme = value?.theme
  const fontSize = value?.fontSize
  if (typeof theme !== 'string' || !/^[a-z0-9-]{1,40}$/.test(theme)) {
    throw new CscError('INVALID_INPUT', 'Unknown terminal theme.')
  }
  if (!Number.isInteger(fontSize) || fontSize < FONT_SIZES.min || fontSize > FONT_SIZES.max) {
    throw new CscError('INVALID_INPUT', 'Unsupported font size.')
  }
  return { terminalTheme: theme, fontSize }
}

/** Only web links may leave the app: other schemes can start programs. */
export function webLink(url) {
  let parsed = null
  try {
    parsed = new URL(url)
  } catch {
    // Handled below.
  }
  if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
    throw new CscError('INVALID_INPUT', 'Only http and https links can be opened.')
  }
  return parsed.href
}
