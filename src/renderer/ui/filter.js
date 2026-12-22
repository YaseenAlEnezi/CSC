export function filterRows(rows, columns, query) {
  const needle = query.trim().toLowerCase()
  if (!needle) return rows
  return rows.filter((row) =>
    columns.some((column) => {
      const text = column.searchText ? column.searchText(row) : row[column.key]
      return String(text ?? '')
        .toLowerCase()
        .includes(needle)
    }),
  )
}
