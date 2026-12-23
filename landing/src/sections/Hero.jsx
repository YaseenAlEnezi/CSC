import { useEffect, useRef, useState } from 'react'
import { Mark } from '../Mark.jsx'
import { prefersStill } from '../hooks.js'
import { useLang } from '../lang.js'

export function Hero({ version, stageRef }) {
  const { en, L } = useLang()
  const heroRef = useRef(null)
  const canvasRef = useRef(null)
  const plugRef = useRef(null)
  const countRef = useRef(null)
  const sceneRef = useRef(null)
  const [connected, setConnected] = useState(false)
  const [flat, setFlat] = useState(false)

  useEffect(() => {
    let gone = false
    // Loaded on its own, so the text never waits for the 3D library.
    import('../scene/createScene.js')
      .then(({ createScene }) => {
        if (gone) return
        sceneRef.current = createScene({
          canvas: canvasRef.current,
          hero: heroRef.current,
          stage: stageRef.current,
          button: plugRef.current,
          still: prefersStill(),
          onConnected: setConnected,
          onCentre: (x) => (countRef.current.style.left = `${x}px`),
        })
      })
      .catch((error) => {
        console.warn('The 3D scene could not start.', error)
        if (!gone) setFlat(true)
      })
    return () => {
      gone = true
      sceneRef.current?.dispose()
      sceneRef.current = null
    }
  }, [stageRef])

  // The scene changes sides with the direction of the text.
  useEffect(() => sceneRef.current?.layout(), [en])

  const systems = L('لأنظمة macOS و Windows و Linux', 'macOS, Windows and Linux')
  return (
    <section className={flat ? 'hero nogl' : 'hero'} id="top" ref={heroRef}>
      <canvas id="gl" aria-hidden="true" ref={canvasRef} />
      <Mark className="flat" />
      <div className="wrap wide">
        <div>
          <h1>{L('كل سيرفراتك بمكان واحد', 'All your servers in one place')}</h1>
          <p className="lead">
            {L(
              'CSC تطبيق على جهازك يتصل بسيرفرات Linux مالتك عن طريق SSH. تشوف حالتها، تسوي Deploy لمشاريعك، تعدّل ملفاتها، وتفتح التيرمنال بس وقت ما تريده.',
              'CSC is a desktop app that connects to your Linux servers over SSH. See how they are doing, deploy your projects, edit files, and open a terminal only when you want one.',
            )}
          </p>
          <div className="cta">
            <a className="btn main" href="#download">{L('نزّل CSC', 'Download CSC')}</a>
            <a className="btn ghost" href="#app">{L('جرّبه هنا', 'Try it here')}</a>
          </div>
          <p className="ver">
            {version ? L(`الإصدار ${version} ${systems}`, `${version} for ${systems}`) : L(systems, `For ${systems}`)}
          </p>
        </div>
        <div className="stage" ref={stageRef} />
      </div>
      <button id="plug" type="button" data-on={connected ? '1' : '0'} ref={plugRef}>
        <span>{connected ? L('افصل الكيبل', 'Unplug') : L('وصّلني بالسيرفر', 'Plug me in')}</span>
      </button>
      <p id="count" role="status" ref={countRef}>
        <i className={connected ? 'dot' : 'dot off'} />
        {connected
          ? L('3 سيرفرات من 3 متصلة', '3 of 3 servers connected')
          : L('2 من 3 سيرفرات متصلة', '2 of 3 servers connected')}
      </p>
    </section>
  )
}
