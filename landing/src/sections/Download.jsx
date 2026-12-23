import { useRef, useState, useSyncExternalStore } from 'react'
import { useLang } from '../lang.js'

const RELEASES = 'https://github.com/YaseenAlEnezi/CSC/releases/latest'

const SYSTEMS = {
  macOS: {
    files: [['Apple Silicon', 'mac-arm64.zip'], ['Intel', 'mac-x64.zip']],
    arabic: 'فك الضغط وانقل CSC لمجلد Applications. التطبيق ما موقّع بشهادة Apple، فشغّل هذا الأمر مرة وحدة قبل ما تفتحه:',
    english: 'Unzip it and move CSC to Applications. The app is not signed with an Apple certificate, so run this once before opening it:',
    command: 'xattr -dr com.apple.quarantine /Applications/CSC.app',
  },
  Windows: {
    files: [['Windows x64', 'win-x64.zip']],
    arabic: 'فك الضغط وشغّل CSC.exe. إذا طلع تحذير «Windows protected your PC» اضغط More info وبعدها Run anyway، لأن التطبيق ما موقّع.',
    english: 'Unzip it and run CSC.exe. If "Windows protected your PC" appears, press More info, then Run anyway. It appears because the app is not signed.',
  },
  Linux: {
    files: [['Debian, Ubuntu', 'linux-amd64.deb'], ['AppImage', 'linux-x86_64.AppImage']],
    arabic: <>على Ubuntu استخدم ملف <code>.deb</code> ونصّبه بهذا الأمر:</>,
    english: 'On Ubuntu use the .deb file and install it with:',
    command: 'sudo apt install ./CSC-*-linux-amd64.deb',
  },
}

// The visitor's system does not change while the page is open.
const never = () => () => {}

function visitorSystem() {
  const agent = navigator.userAgent
  if (/Windows/.test(agent)) return 'Windows'
  return /Linux/.test(agent) && !/Android/.test(agent) ? 'Linux' : 'macOS'
}

/** Until GitHub answers, a file has no size and its link opens the releases page. */
function File({ name, ending, release }) {
  const asset = release?.assets?.find((item) => item.name.endsWith(ending))
  return (
    <a dir="ltr" href={asset?.browser_download_url ?? RELEASES}>
      <span>
        <b>{name}</b>
        <span className="mono">
          .{ending.split('.').pop()}
          {asset && `, ${Math.round(asset.size / 1048576)} MB`}
        </span>
      </span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 11l5 5 5-5M4 21h16" /></svg>
    </a>
  )
}

function Command({ text }) {
  const { L } = useLang()
  const codeRef = useRef(null)
  const [done, setDone] = useState('')

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setDone('copied')
    } catch {
      // Refused, or the page is not on https. Select it, so that one key press copies it.
      getSelection().selectAllChildren(codeRef.current)
      setDone('selected')
    }
  }

  const label = { copied: L('انتسخ', 'Copied'), selected: L('محدّد', 'Selected') }[done] ?? L('نسخ', 'Copy')
  return (
    <div className="cmd">
      <code ref={codeRef}>{text}</code>
      <button type="button" onClick={copy}>{label}</button>
    </div>
  )
}

export function Download({ release }) {
  const { L } = useLang()
  const detected = useSyncExternalStore(never, visitorSystem, () => 'macOS')
  const [chosen, setChosen] = useState(null)
  const system = chosen ?? detected
  const { files, arabic, english, command } = SYSTEMS[system]
  return (
    <section className="band" id="download" style={{ paddingBottom: 80 }}>
      <div className="wrap">
        <h2>{L('وصّل أول سيرفر', 'Plug in your first server')}</h2>
        <p className="lead">
          {L(
            'هذا أول إصدار. ملفات macOS و Windows بعدها ما مجرّبة بالكامل، فإذا صادفتك مشكلة بلّغنا على GitHub.',
            'This is the first release. The macOS and Windows files have not been fully tested yet, so tell us on GitHub if something goes wrong.',
          )}
        </p>
        <div className="os" role="tablist" aria-label={L('نظام جهازك', 'Your system')} dir="ltr">
          {Object.keys(SYSTEMS).map((name) => (
            <button key={name} type="button" role="tab" aria-selected={name === system} onClick={() => setChosen(name)}>{name}</button>
          ))}
        </div>
        <div className="get">
          <div className="files">
            {files.map(([name, ending]) => <File key={ending} name={name} ending={ending} release={release} />)}
          </div>
          <div className="how">
            <h3>{L('أول مرة تفتحه', 'Opening it the first time')}</h3>
            <p>{L(arabic, english)}</p>
            {command && <Command key={system} text={command} />}
          </div>
        </div>
      </div>
    </section>
  )
}
