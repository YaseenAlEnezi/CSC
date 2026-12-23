import { Mark } from '../Mark.jsx'
import { useLang } from '../lang.js'

const REPO = 'https://github.com/YaseenAlEnezi/CSC'

export function Footer({ endRef }) {
  const { L } = useLang()
  return (
    <footer>
      <div id="end" ref={endRef}><Mark /></div>
      <p dir="ltr">CSC, Central Server Control</p>
      <nav>
        <a href={REPO}>{L('الكود', 'Code')}</a>
        <a href={`${REPO}/releases`}>{L('الإصدارات', 'Releases')}</a>
        <a href={`${REPO}/issues`}>{L('بلّغ عن مشكلة', 'Report a problem')}</a>
      </nav>
    </footer>
  )
}
