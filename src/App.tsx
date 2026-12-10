import { useLayoutEffect, useRef, useState } from 'react'
import { TabBar, type Tab } from './components/TabBar'
import { Icon } from './components/Icon'
import { Today } from './screens/Today'
import { Settings } from './screens/Settings'
import { LogMealSheet, type LogMealHandle } from './log/LogMealSheet'
import { readSetting, writeSetting } from './lib/platform'

export default function App() {
  const [tab, setTab] = useState<Tab>(() => (readSetting('tab') === 'settings' ? 'settings' : 'today'))
  // Remember each tab's scroll position, so switching back lands where you were.
  const scrollByTab = useRef<Record<Tab, number>>({ today: 0, settings: 0 })
  const logMeal = useRef<LogMealHandle>(null)

  const switchTab = (next: Tab) => {
    if (next === tab) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    scrollByTab.current[tab] = window.scrollY
    writeSetting('tab', next)
    setTab(next)
  }

  useLayoutEffect(() => {
    window.scrollTo(0, scrollByTab.current[tab])
  }, [tab])

  return (
    <>
      <main key={tab} className="screen screen-fade">
        {tab === 'today' ? <Today onOpenSettings={() => switchTab('settings')} /> : <Settings />}
      </main>

      {tab === 'today' && (
        <button type="button" className="fab pressable" aria-label="Log a meal" onClick={() => logMeal.current?.open()}>
          <Icon name="plus" size={28} />
        </button>
      )}

      <TabBar current={tab} onChange={switchTab} />
      <LogMealSheet handleRef={logMeal} onNeedsPasscode={() => switchTab('settings')} />
    </>
  )
}
