import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

// Short message above the tab bar ("Saved"), one at a time, hides after ~3 s.
// An optional action (e.g. Undo) is shown as a button.

interface ToastMessage {
  id: number
  text: string
  action?: { label: string; run: () => void }
}

const ToastContext = createContext<(text: string, action?: ToastMessage['action']) => void>(() => undefined)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const nextId = useRef(1)

  const show = useCallback((text: string, action?: ToastMessage['action']) => {
    setToast({ id: nextId.current++, text, action })
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), toast.action ? 5000 : 3000)
    return () => window.clearTimeout(timer)
  }, [toast])

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {toast && (
          <div key={toast.id} className="toast">
            <span>{toast.text}</span>
            {toast.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  toast.action?.run()
                  setToast(null)
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  )
}

export const useToast = () => useContext(ToastContext)
