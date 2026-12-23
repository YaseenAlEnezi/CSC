import { useEffect, useRef, useState } from 'react'
import { Mark } from '../Mark.jsx'
import { useLang } from '../lang.js'

/** One cable from every source to the hub. */
function measure(box, en) {
  const origin = box.getBoundingClientRect()
  const hub = box.querySelector('.core').getBoundingClientRect()
  const hubX = (en ? hub.left - 8 : hub.right + 8) - origin.left
  const hubY = hub.top + hub.height / 2 - origin.top
  return [...box.querySelectorAll('.src li')].map((item) => {
    const card = item.getBoundingClientRect()
    const x = (en ? card.right : card.left) - origin.left
    const y = card.top + card.height / 2 - origin.top
    const middle = (x + hubX) / 2
    return `M${x} ${y}C${middle} ${y} ${middle} ${hubY} ${hubX} ${hubY}`
  })
}

export function Import() {
  const { en, L } = useLang()
  const boxRef = useRef(null)
  const [wires, setWires] = useState([])

  useEffect(() => {
    const draw = () => setWires(measure(boxRef.current, en))
    // It also calls once at the start.
    const observer = new ResizeObserver(draw)
    observer.observe(boxRef.current)
    return () => observer.disconnect()
  }, [en])

  const sources = [
    ['Termius', L('سيرفراتك ويا كلمات السر والمفاتيح المحفوظة.', 'Your hosts, with their saved passwords and keys.')],
    [<code key="ssh">~/.ssh/config</code>, L('السيرفرات المسجلة بملف SSH مالتك.', 'The servers already in your SSH file.')],
    ['PM2', L('كل مشروع شغال، تضيفه من قائمة.', 'Every running project, added from a list.')],
    [L('Nginx و Docker Compose', 'Nginx and Docker Compose'), L('المشاريع ويا البورت والدومين، إذا كانوا معروفين.', 'Projects with their port and domain, where they can be found.')],
  ]
  return (
    <section className="band" id="import">
      <div className="wrap">
        <h2>{L('يلكي الموجود عندك وحده', 'It finds what you already have')}</h2>
        <p className="lead">
          {L('بدون ما تعبّي معلومات من جديد. جيب سيرفراتك ومشاريعك من مكانها.', 'No long forms. Bring your servers and projects in from where they are.')}
        </p>
        <div className="imp" ref={boxRef}>
          <svg id="wires" aria-hidden="true">
            {wires.map((path, index) => (
              <g key={index}>
                <path d={path} />
                <path className="f" d={path} style={{ animationDelay: `${-index * 0.8}s` }} />
              </g>
            ))}
          </svg>
          <ul className="src">
            {sources.map(([name, text], index) => (
              <li key={index}>
                <h3>{name}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ul>
          <div className="core"><Mark /></div>
        </div>
      </div>
    </section>
  )
}
