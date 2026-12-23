import { useEffect, useState } from 'react'
import { call, subscribe } from '../../app/api.js'
import { Button, Dialog, useToast } from '../../ui/index.js'
import './update.css'

const EVERY = 6 * 60 * 60 * 1000

/** The bottom of the sidebar: the version, and the new one when there is one. */
export function UpdateNotice() {
  const toast = useToast()
  const [info, setInfo] = useState(null)
  const [asking, setAsking] = useState(false)
  const [percent, setPercent] = useState(null)

  useEffect(() => {
    // Checking by itself says nothing when it fails: the computer may simply be offline.
    const check = () => call('update:check').then(setInfo, () => {})
    check()
    const timer = setInterval(check, EVERY)
    const stop = subscribe('update:progress', (event) => setPercent(event.percent))
    return () => {
      clearInterval(timer)
      stop()
    }
  }, [])

  if (!info?.packaged) return null

  async function checkNow() {
    try {
      const next = await call('update:check')
      setInfo(next)
      if (!next.available) toast.success('You have the latest version.')
    } catch (error) {
      toast.error(error.message)
    }
  }

  async function install() {
    setAsking(false)
    setPercent(0)
    try {
      await call('update:install')
    } catch (error) {
      setPercent(null)
      toast.error(error.message)
    }
  }

  return (
    <div className="update">
      {info.available && (
        <div className="update-card" role="status">
          <p>CSC {info.available} is available.</p>
          {percent !== null ? (
            <progress max="100" value={percent} aria-label="Downloading the update" />
          ) : (
            <div className="row">
              {info.canInstall ? (
                <Button compact onClick={() => setAsking(true)}>
                  Update
                </Button>
              ) : (
                <Button compact onClick={() => call('update:open')}>
                  Download
                </Button>
              )}
              {info.canInstall && (
                <Button compact variant="quiet" onClick={() => call('update:open')}>
                  What’s new
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      <button type="button" className="update-version" onClick={checkNow} data-tip="Check for updates">
        Version {info.current}
      </button>
      <Dialog
        open={asking}
        title={`Update to ${info.available}?`}
        onClose={() => setAsking(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setAsking(false)} autoFocus>
              Later
            </Button>
            <Button onClick={install}>Update and restart</Button>
          </>
        }
      >
        <p>CSC restarts, so open terminals and running deploys on your screen are closed.</p>
        <p>
          Your servers stay. If macOS asks to use “CSC Safe Storage” afterwards, type your Mac password and
          press Always Allow, so that saved passwords keep working.
        </p>
      </Dialog>
    </div>
  )
}
