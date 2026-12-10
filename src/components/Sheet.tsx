import { useEffect, useId, useRef, type ReactNode, type Ref, type TouchEvent } from 'react'
import { Icon } from './Icon'

// Bottom sheet (house style): slides up, grab handle, dimmed backdrop. Closes with the backdrop,
// a swipe down on the handle/header, the close button or Esc.
// It stays in the page while closed (inert, off-screen) so the meal box can be focused in the
// same tap that opens it: iPhone only shows the keyboard for a focus that happens during a tap.

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  full,
  rootRef,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
  full?: boolean
  rootRef?: Ref<HTMLDivElement>
}) {
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const drag = useRef<{ startY: number; dy: number } | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.classList.add('sheet-open')
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.classList.remove('sheet-open')
    }
  }, [open, onClose])

  const onTouchStart = (e: TouchEvent) => {
    drag.current = { startY: e.touches[0].clientY, dy: 0 }
  }
  const onTouchMove = (e: TouchEvent) => {
    if (!drag.current || !panel.current) return
    drag.current.dy = Math.max(0, e.touches[0].clientY - drag.current.startY)
    panel.current.style.transform = `translateY(${drag.current.dy}px)`
  }
  const onTouchEnd = () => {
    if (!drag.current || !panel.current) return
    const closing = drag.current.dy > 80
    panel.current.style.transform = ''
    drag.current = null
    if (closing) onClose()
  }

  return (
    <div ref={rootRef} className={`sheet-root${open ? ' is-open' : ''}`} inert={!open} aria-hidden={!open}>
      <div className="sheet-backdrop" onClick={onClose} />
      <div
        ref={panel}
        className={`sheet${full ? ' sheet-full' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="sheet-top" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
          <span className="sheet-handle" aria-hidden="true" />
          <div className="sheet-header">
            <h2 id={titleId} className="sheet-title">
              {title}
            </h2>
            <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
              <Icon name="close" size={22} />
            </button>
          </div>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-footer">{footer}</div>}
      </div>
    </div>
  )
}
