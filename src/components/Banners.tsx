import { useEffect, useState } from 'react'
import { Icon } from './Icon'
import { isStandalone, isIos, readSetting, writeSetting } from '../lib/platform'

// "You're offline" strip: the app keeps working from data saved on the phone.
export function OfflineBanner() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  if (online) return null
  return (
    <div className="banner" role="status">
      <Icon name="cloudOff" size={18} />
      <span className="grow">You're offline. Showing saved data.</span>
    </div>
  )
}

// One-time tip in Safari: how to install to the home screen (story 9).
export function InstallTip() {
  const [show, setShow] = useState(() => isIos() && !isStandalone() && !readSetting('installTipDismissed'))
  if (!show) return null
  const dismiss = () => {
    writeSetting('installTipDismissed', '1')
    setShow(false)
  }
  return (
    <div className="banner" role="note">
      <Icon name="share" size={18} />
      <span className="grow">Install: tap Share, then Add to Home Screen.</span>
      <button type="button" className="icon-btn" aria-label="Dismiss install tip" onClick={dismiss}>
        <Icon name="close" size={18} />
      </button>
    </div>
  )
}
