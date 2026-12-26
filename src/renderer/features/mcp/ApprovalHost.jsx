import { useEffect, useRef, useState } from 'react'
import { call, subscribe } from '../../app/api.js'
import { Button, Dialog, useToast } from '../../ui/index.js'
import './mcp.css'

/** Asks the person about what an AI wants to change, one request at a time. */
export function ApprovalHost() {
  const [approvals, setApprovals] = useState([])
  const toast = useToast()

  useEffect(() => {
    let heard = false
    const off = subscribe('mcp:approvals', (event) => {
      heard = true
      setApprovals(event.approvals)
    })
    // Ones that were asked before this window was open.
    call('mcp:pending').then(
      (pending) => !heard && setApprovals(pending),
      () => {},
    )
    return off
  }, [])

  const [first] = approvals
  if (!first) return null
  const answer = (choice) => {
    setApprovals((previous) => previous.filter((item) => item.id !== first.id))
    call('mcp:answer', { id: first.id, answer: choice }).catch((error) => toast.error(error.message))
  }
  return <Approval key={first.id} approval={first} waiting={approvals.length - 1} onAnswer={answer} />
}

function Approval({ approval, waiting, onAnswer }) {
  // A click meant for something else cannot allow a request that has just appeared.
  const [ready, setReady] = useState(false)
  const deny = useRef(null)
  useEffect(() => {
    deny.current?.querySelector('button')?.focus()
    const timer = setTimeout(() => setReady(true), 700)
    return () => clearTimeout(timer)
  }, [])

  return (
    <Dialog
      open
      className="ai-approval"
      title={approval.title}
      onClose={() => onAnswer('deny')}
      actions={
        <>
          <span ref={deny}>
            <Button variant="secondary" onClick={() => onAnswer('deny')}>
              Deny
            </Button>
          </span>
          <span className="spring" />
          {approval.canRemember && (
            <Button variant="secondary" disabled={!ready} onClick={() => onAnswer('session')}>
              Allow until CSC closes
            </Button>
          )}
          <Button variant={approval.sudo ? 'destructive' : 'primary'} disabled={!ready} onClick={() => onAnswer('once')}>
            Allow once
          </Button>
        </>
      }
    >
      <p className="muted">
        <strong dir="auto">{approval.app}</strong> asks to do this on <strong dir="auto">{approval.serverName}</strong>.
      </p>
      {approval.facts.length > 0 && (
        <dl className="facts">
          {approval.facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd dir="auto">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {approval.code && (
        <>
          <p className="ai-code-label">
            {approval.code.label}
            {approval.sudo && <span className="danger"> · runs as root (sudo)</span>}
          </p>
          <pre className={`ai-code${approval.sudo ? ' ai-code-sudo' : ''}`}>{approval.code.text}</pre>
        </>
      )}
      {approval.note && <p className="muted">{approval.note}</p>}
      {waiting > 0 && <p className="muted">{waiting} more waiting.</p>}
    </Dialog>
  )
}
