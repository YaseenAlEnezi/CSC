const TYPES = { 0o040000: 'folder', 0o100000: 'file', 0o120000: 'link' }

export const typeOf = (mode) => TYPES[mode & 0o170000] ?? 'other'

/** Owner and group names from the `ls -l` style line of an SFTP listing. */
export function ownerOf(longname, attrs) {
  const match = /^\S{10,11}\s+\d+\s+(\S+)\s+(\S+)\s/.exec(longname ?? '')
  return match ? { owner: match[1], group: match[2] } : { owner: String(attrs.uid), group: String(attrs.gid) }
}

/** @param {{ filename: string, longname?: string, attrs: any }} item */
export function toEntry({ filename, longname, attrs }) {
  const type = typeOf(attrs.mode)
  return {
    name: filename,
    type,
    // For a link, whether it leads to a folder is filled in later.
    folder: type === 'folder',
    size: attrs.size,
    modified: attrs.mtime * 1000,
    mode: (attrs.mode & 0o7777).toString(8).padStart(3, '0'),
    ...ownerOf(longname, attrs),
  }
}

export const sortEntries = (entries) =>
  entries.sort((a, b) => b.folder - a.folder || a.name.localeCompare(b.name, undefined, { numeric: true }))

/**
 * Text of a file for the editor, or null when it is binary. The editor works with
 * `\n` only, so the line ending is reported and put back when saving.
 * @param {Buffer} buffer
 */
export function decodeText(buffer) {
  if (buffer.includes(0)) return null
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer)
  } catch {
    return null
  }
  const crlf = text.split('\r\n').length - 1
  const lf = text.split('\n').length - 1
  // Mixed endings are left as they are.
  if (crlf > 0 && crlf === lf) return { content: text.replaceAll('\r\n', '\n'), eol: 'crlf' }
  return { content: text, eol: 'lf' }
}

export const encodeText = (content, eol) =>
  Buffer.from(eol === 'crlf' ? content.replace(/\r?\n/g, '\r\n') : content, 'utf8')
