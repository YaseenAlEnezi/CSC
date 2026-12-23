import { useState } from 'react'
import { filterRows } from './filter.js'
import { SearchInput } from './SearchInput.jsx'

/**
 * A panel with a title, a search box and rows.
 *
 * @param {{
 *   title?: string,
 *   columns: { key: string, header: string, end?: boolean, render?: (row: any) => any, searchText?: (row: any) => string }[],
 *   rows: any[],
 *   rowKey: (row: any) => string,
 *   searchLabel?: string,
 *   emptyMessage?: string,
 *   note?: import('react').ReactNode,
 *   children?: import('react').ReactNode
 * }} props `children` goes beside the search box, for filters and actions. `end` puts
 *   a column on the right, and a column without a `header` text is named "Actions".
 */
export function Table({
  title,
  columns,
  rows,
  rowKey,
  searchLabel = 'Search',
  emptyMessage = 'Nothing to show.',
  note,
  children,
}) {
  const [query, setQuery] = useState('')
  const visible = filterRows(rows, columns, query)
  const side = (column) => (column.end ? 'end' : undefined)

  return (
    <section className="panel">
      <div className="panel-head">
        {title && (
          <h2>
            {title} <small aria-hidden>{rows.length}</small>
          </h2>
        )}
        <SearchInput label={searchLabel} value={query} onChange={setQuery} />
        {children}
      </div>
      {note && <p className="muted panel-note">{note}</p>}
      {visible.length === 0 ? (
        <p className="muted panel-empty">{rows.length === 0 ? emptyMessage : 'No matches.'}</p>
      ) : (
        <div className="panel-scroll">
          <table>
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column.key} scope="col" className={side(column)}>
                    {column.header || <span className="visually-hidden">Actions</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={rowKey(row)}>
                  {columns.map((column) => (
                    <td key={column.key} className={side(column)} dir="auto">
                      {column.render ? column.render(row) : row[column.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
