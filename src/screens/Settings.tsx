import { ScreenHeader } from '../components/ScreenHeader'
import { OfflineBanner } from '../components/Banners'
import { ProfileForm } from '../settings/ProfileForm'
import { TargetsCard } from '../settings/TargetsCard'
import { NutrientToggles } from '../settings/NutrientToggles'
import { WeightHistory } from '../settings/WeightHistory'
import { ConnectionCard } from '../settings/ConnectionCard'
import { AppearanceCard } from '../settings/AppearanceCard'
import { BowlCard } from '../settings/BowlCard'
import { BackupCard } from '../backup/BackupCard'
import { useStore } from '../lib/store'

// Story 1 (profile and goals) and story 8 (backup).
export function Settings() {
  const { data } = useStore()
  return (
    <>
      <ScreenHeader title="Settings" subtitle="Profile, goals and backup">
        <OfflineBanner />
      </ScreenHeader>

      <h2 className="section-title">Profile</h2>
      <ProfileForm />

      {data.profile && (
        <>
          <h2 className="section-title">Goals</h2>
          <div className="stack">
            <TargetsCard />
            <NutrientToggles />
            <WeightHistory />
          </div>
        </>
      )}

      <h2 className="section-title">Portions</h2>
      <BowlCard />

      <h2 className="section-title">Backup</h2>
      <BackupCard />

      <h2 className="section-title">App</h2>
      <div className="stack">
        <ConnectionCard />
        <AppearanceCard />
      </div>
    </>
  )
}
