import { useEffect, useState } from 'react'
import { HardDriveDownload } from 'lucide-react'
import { call } from '../../app/api.js'
import { Button, Dialog, IconButton, Input, useToast } from '../../ui/index.js'
import { termiusSummary } from './termiusSummary.js'

/**
 * The "Import from Termius" button. It appears only when Termius's data is on this
 * computer. CSC reads the key from the system key store on its own; if it cannot, the
 * person pastes the key from Keychain Access into the dialog.
 */
export function TermiusImport({ onImported }) {
  const toast = useToast()
  const [found, setFound] = useState(false)
  const [busy, setBusy] = useState(false)
  const [summary, setSummary] = useState(null)
  const [keyOpen, setKeyOpen] = useState(false)
  const [key, setKey] = useState('')
  const [rejected, setRejected] = useState(false)

  useEffect(() => {
    let live = true
    call('termius:detect')
      .then((result) => live && setFound(result.found))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  async function run(pastedKey) {
    setBusy(true)
    try {
      const result = await call('termius:import', pastedKey ? { key: pastedKey } : undefined)
      if (result.needsKey) {
        setRejected(Boolean(result.keyRejected))
        setKeyOpen(true)
        return
      }
      await onImported()
      setKeyOpen(false)
      setKey('')
      setSummary(termiusSummary(result))
    } catch (failure) {
      toast.error(failure.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {found && (
        <IconButton
          icon={HardDriveDownload}
          label="Import from Termius"
          disabled={busy}
          onClick={() => run()}
        />
      )}

      <Dialog
        open={keyOpen}
        title="Import from Termius"
        onClose={() => setKeyOpen(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setKeyOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy || !key.trim()} onClick={() => run(key.trim())}>
              Import
            </Button>
          </>
        }
      >
        <p>
          {rejected
            ? 'That key did not fit the Termius data. Copy the current one and try again.'
            : 'CSC could not read the Termius key from your keychain. Paste it in to continue.'}
        </p>
        <ol className="help">
          <li>Open Keychain Access and search for “Termius”.</li>
          <li>Double-click the “localKey” entry and tick “Show password”.</li>
          <li>Copy the value and paste it below.</li>
        </ol>
        <Input
          label="Termius key"
          value={key}
          autoFocus
          onChange={(event) => setKey(event.target.value)}
        />
      </Dialog>

      <Dialog
        open={summary !== null}
        title="Import from Termius"
        onClose={() => setSummary(null)}
        actions={<Button onClick={() => setSummary(null)}>Close</Button>}
      >
        {summary?.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </Dialog>
    </>
  )
}
