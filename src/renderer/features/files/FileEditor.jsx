import { useState } from 'react'
import { call } from '../../app/api.js'
import { Button, ConfirmDialog, Dialog, useToast } from '../../ui/index.js'

/** @param {{ server: any, file: { path: string, content: string, eol: string, hash: string }, onClose: () => void, onSaved: () => void }} props */
export function FileEditor({ server, file, onClose, onSaved }) {
  const toast = useToast()
  const [content, setContent] = useState(file.content)
  const [saved, setSaved] = useState({ content: file.content, hash: file.hash })
  const [saving, setSaving] = useState(false)
  // What the person has to decide before the save can go on.
  const [question, setQuestion] = useState(null)
  const dirty = content !== saved.content

  async function save({ sudo = false, force = false } = {}) {
    setQuestion(null)
    setSaving(true)
    const text = content
    try {
      const result = await call('files:write', {
        serverId: server.id,
        path: file.path,
        content: text,
        eol: file.eol,
        hash: saved.hash,
        sudo,
        force,
      })
      if (result.changed) setQuestion({ kind: 'changed', sudo })
      else {
        setSaved({ content: text, hash: result.hash })
        toast.success('Saved.')
        onSaved()
      }
    } catch (error) {
      if (error.code === 'PERMISSION_DENIED' && !sudo) setQuestion({ kind: 'sudo', force })
      else if (error.code !== 'CANCELLED') toast.error(error.message)
    } finally {
      setSaving(false)
    }
  }

  const close = () => (dirty ? setQuestion({ kind: 'discard' }) : onClose())

  function onKeyDown(event) {
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyS') {
      event.preventDefault()
      if (dirty && !saving) save()
    }
  }

  return (
    <>
      <Dialog
        open
        title="Edit file"
        onClose={close}
        actions={
          <>
            <Button variant="secondary" onClick={close}>
              Close
            </Button>
            <Button onClick={() => save()} disabled={!dirty || saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </>
        }
      >
        <p className="muted mono files-path" dir="auto">
          {file.path}
        </p>
        <textarea
          className="code-editor files-editor"
          aria-label="File content"
          spellCheck={false}
          autoFocus
          value={content}
          onChange={(event) => setContent(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </Dialog>
      <ConfirmDialog
        open={question?.kind === 'changed'}
        title="The file changed on the server"
        serverName={server.name}
        target={file.path}
        message="Someone or something changed it after you opened it. Saving replaces their changes with yours."
        confirmLabel="Overwrite"
        onConfirm={() => save({ sudo: question.sudo, force: true })}
        onCancel={() => setQuestion(null)}
      />
      <ConfirmDialog
        open={question?.kind === 'sudo'}
        title="Save with sudo?"
        serverName={server.name}
        target={file.path}
        message="Your user cannot write this file. With sudo it is overwritten as root, and keeps its owner and permissions."
        confirmLabel="Save with sudo"
        onConfirm={() => save({ sudo: true, force: question.force })}
        onCancel={() => setQuestion(null)}
      />
      <ConfirmDialog
        open={question?.kind === 'discard'}
        title="Close without saving?"
        serverName={server.name}
        target={file.path}
        message="Your changes will be lost."
        confirmLabel="Discard changes"
        onConfirm={onClose}
        onCancel={() => setQuestion(null)}
      />
    </>
  )
}
