import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { quote } from '../src/main/ssh/quote.js'
import { filterRows } from '../src/renderer/ui/filter.js'

describe('quote', () => {
  it.skipIf(process.platform === 'win32').each([
    'plain', "it's", '$(touch x)', '`id`', 'a b\nc', '-rf', 'ملف عربي', '',
  ])('survives sh unchanged: %j', (value) => {
    expect(execFileSync('sh', ['-c', `printf %s ${quote(value)}`], { encoding: 'utf8' })).toBe(value)
  })

  it('refuses a NUL byte', () => {
    expect(() => quote('a\0b')).toThrow()
  })
})

describe('filterRows', () => {
  const rows = [{ name: 'Nginx', port: 80 }, { name: 'ssh', port: 22 }]
  const columns = [{ key: 'name' }, { key: 'port' }]

  it('matches any column, ignoring case', () => {
    expect(filterRows(rows, columns, 'ng')).toEqual([rows[0]])
    expect(filterRows(rows, columns, '22')).toEqual([rows[1]])
    expect(filterRows(rows, columns, ' ')).toEqual(rows)
  })
})
