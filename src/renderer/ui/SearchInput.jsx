import { Search } from 'lucide-react'

/** @param {{ label: string, value: string, onChange: (value: string) => void }} props */
export function SearchInput({ label, value, onChange }) {
  return (
    <div className="search">
      <Search size={14} aria-hidden />
      <input
        type="search"
        className="control"
        dir="auto"
        placeholder={label}
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}
