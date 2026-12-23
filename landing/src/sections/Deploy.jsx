import { useEffect, useRef, useState } from 'react'
import { prefersStill } from '../hooks.js'
import { useLang } from '../lang.js'

const STEPS = [
  { name: 'Backup', command: 'pg_dump shop | gzip', output: 'shop-1184.sql.gz, 18 MiB', good: true },
  { name: 'Git pull', command: 'git pull --ff-only', output: 'Updating a81f2c3..d90e114\n 14 files changed, 402 insertions(+), 88 deletions(-)' },
  { name: 'Install', command: 'npm ci', output: 'added 812 packages in 21s' },
  { name: 'Prisma', command: 'npx prisma migrate deploy', output: '3 migrations found in prisma/migrations\nAll migrations have been successfully applied.', good: true },
  { name: 'Build', command: 'npm run build', output: 'Compiled successfully', good: true },
  { name: 'PM2', command: 'pm2 restart shop-api', output: '[PM2] [shop-api](0) ✓', good: true },
  { name: 'Nginx', command: 'nginx -t && systemctl reload nginx', output: 'syntax is ok, test is successful', good: true },
]
const FAILS_AT = 4
const FAILURE = "Type error: Property 'total' does not exist on type 'Order'.\nBuild failed. PM2 and Nginx were not touched."

const command = (step) => ({ tag: 'b', text: `$ ${step.command}` })
const output = (step) => ({ tag: step.good ? 'em' : 'span', text: step.output })

// The page opens in the middle of a deploy.
const OPENING = {
  states: ['ok', 'ok', 'ok', 'run', '', '', ''],
  lines: [...STEPS.slice(0, 3).flatMap((step) => [command(step), output(step)]), command(STEPS[3])],
}

export function Deploy() {
  const { L } = useLang()
  const [{ states, lines }, setRun] = useState(OPENING)
  const [running, setRunning] = useState(false)
  const consoleRef = useRef(null)
  const gone = useRef(false)

  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
    }
  }, [])
  useEffect(() => {
    if (lines !== OPENING.lines) consoleRef.current.scrollTop = consoleRef.current.scrollHeight
  }, [lines])

  async function run(failing) {
    const still = prefersStill()
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, still ? 0 : ms))
    const show = (at, state, ...added) =>
      setRun((old) => ({ states: old.states.map((value, index) => (index === at ? state : value)), lines: [...old.lines, ...added] }))

    setRunning(true)
    setRun({ states: STEPS.map(() => ''), lines: [] })
    await wait(400)
    for (const [index, step] of STEPS.entries()) {
      if (gone.current) return
      show(index, 'run', command(step))
      await wait(750 + (index % 3) * 200)
      if (failing && index === FAILS_AT) {
        show(index, 'bad', { tag: 'u', text: FAILURE })
        break
      }
      show(index, 'ok', output(step), ...(index === STEPS.length - 1 ? [{ tag: 'em', text: 'Deploy finished.' }] : []))
      await wait(180)
    }
    setRunning(false)
  }

  return (
    <section className="band lav" id="deploy">
      <div className="wrap">
        <div className="dep">
          <div>
            <h2>{L('Deploy بضغطة وحدة', 'Deploy with one button')}</h2>
            <p className="lead">
              {L(
                'من النسخة الاحتياطية للداتابيس لحد إعادة تحميل Nginx، بالترتيب والمخرجات كدامك. إذا فشلت خطوة، يوقف وما يكمل على اللي بعدها.',
                'From the database backup to the Nginx reload, in order, with the output in front of you. If a step fails, everything after it stops.',
              )}
            </p>
          </div>
          <div className="cta">
            <button className="btn dk" type="button" disabled={running} onClick={() => run(false)}>{L('شغّل الـ Deploy', 'Run the deploy')}</button>
            <button className="btn ln" type="button" disabled={running} onClick={() => run(true)}>{L('خلّيه يفشل', 'Make it fail')}</button>
          </div>
        </div>
        <ol className="steps">
          {STEPS.map((step, index) => (
            <li key={step.name} data-s={states[index]}>
              <i>
                <svg className="y" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l5 5L20 7" /></svg>
                <svg className="n" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </i>
              {step.name}
            </li>
          ))}
        </ol>
        <div className="con" ref={consoleRef} tabIndex={0} role="log" aria-label="Deploy output">
          {lines.map(({ tag: Tag, text }, index) => <div key={index}><Tag>{text}</Tag></div>)}
        </div>
        <p className="note">
          {L(
            'هاي محاكاة. الخطوات تختارها لكل مشروع، وعمليات PM2 لازم تكون موجودة من قبل.',
            'A simulation. You choose the steps for each project, and your PM2 processes have to exist already.',
          )}
        </p>
      </div>
    </section>
  )
}
