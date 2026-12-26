// What a person approves must look like what will run. Control, invisible and
// right-to-left characters are written out, so that none can hide or reorder text.
const HIDDEN = /(?![\n\t])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

export const visible = (text) =>
  String(text).replace(HIDDEN, (char) => `\\u{${char.codePointAt(0).toString(16).toUpperCase()}}`)
