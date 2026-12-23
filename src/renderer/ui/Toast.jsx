import { useCallback, useMemo, useRef, useState } from 'react'
import { CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { ToastContext } from './useToast.js'

const ICONS = { success: CircleCheck, danger: TriangleAlert, info: Info }

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const nextId = useRef(0)

  const dismiss = useCallback((id) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id))
  }, [])

  const show = useCallback(
    (tone, message) => {
      const id = (nextId.current += 1)
      setToasts((previous) => [...previous.slice(-3), { id, tone, message }])
      // Errors stay until closed.
      if (tone !== 'danger') setTimeout(() => dismiss(id), 4000)
    },
    [dismiss],
  )

  const api = useMemo(
    () => ({
      success: (message) => show('success', message),
      error: (message) => show('danger', message),
      info: (message) => show('info', message),
    }),
    [show],
  )

  return (
    <ToastContext value={api}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((toast) => {
          const Icon = ICONS[toast.tone]
          return (
            <div key={toast.id} className={`toast toast-${toast.tone}`}>
              <Icon size={16} aria-hidden />
              <span dir="auto">{toast.message}</span>
              <button type="button" aria-label="Dismiss" onClick={() => dismiss(toast.id)}>
                <X size={14} aria-hidden />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext>
  )
}
