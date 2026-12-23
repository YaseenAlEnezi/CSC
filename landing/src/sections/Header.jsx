import { Mark } from '../Mark.jsx'
import { useLang } from '../lang.js'

export function Header() {
  const { en, L, toggle } = useLang()
  return (
    <header>
      <div className="wrap wide">
        <a className="brand" href="#top">
          <Mark />
          CSC
        </a>
        <nav>
          <a href="#app">{L('جرّبه', 'Try it')}</a>
          <a href="#deploy">Deploy</a>
          <a href="#privacy">{L('الخصوصية', 'Privacy')}</a>
          <a href="https://github.com/YaseenAlEnezi/CSC">GitHub</a>
        </nav>
        <button id="lang" type="button" lang={en ? 'ar' : 'en'} onClick={toggle}>
          {en ? 'العربية' : 'English'}
        </button>
      </div>
    </header>
  )
}
