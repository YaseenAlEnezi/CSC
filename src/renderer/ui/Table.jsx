import { useState } from 'react'
import { filterRows } from './filter.js'

/**
 * @param {{
 *   columns: { key: string, header: string, render?: (row: any) => any, searchText?: (row: any) => string }[],
 *   rows: any[],
 *   rowKey: (row: any) => string,
 *   searchLabel?: string,
 *   emptyMessage?: string,
 *   children?: import('react').ReactNode
 * }} props `children` goes beside the search box, for filters.
 */
export function Table({
  columns,
  rows,
  rowKey,
  searchLabel = 'Search',
  emptyMessage = 'Nothing to show.',
  children,
}) {
  const [query, setQuery] = useState('')
  const visible = filterRows(rows, columns, query)

  return (
    <div className="table-wrap">
      <div className="toolbar">
        <input
          type="search"
          className="control"
          dir="auto"
          placeholder={searchLabel}
          aria-label={searchLabel}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {children}
      </div>
      <table>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visible.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column) => (
                <td key={column.key} dir="auto">
                  {column.render ? column.render(row) : row[column.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {visible.length === 0 && (
        <p className="muted">{rows.length === 0 ? emptyMessage : 'No matches.'}</p>
      )}
    </div>
  )
}
