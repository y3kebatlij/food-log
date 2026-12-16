import { Icon } from '../components/Icon'
import { useToast } from '../components/Toast'
import { amountLabel } from '../lib/portions'
import { useStore } from '../lib/store'

const STEP = 0.25
const MIN = 0.5
const MAX = 6

// USDA has no "bowl", so a bowl is this many cups of whatever food is in it.
export function BowlCard() {
  const { data, setBowlCups } = useStore()
  const toast = useToast()
  const change = (by: number) => {
    setBowlCups(Math.min(MAX, Math.max(MIN, data.bowlCups + by))).catch(() => toast("Couldn't save. Try again."))
  }

  return (
    <section className="card" aria-labelledby="bowl-title">
      <h3 id="bowl-title" className="card-title">
        My bowl
      </h3>
      <p className="meta bowl-help">How much your usual bowl holds. To check, fill it with water using a measuring cup.</p>
      <div className="stepper bowl-stepper">
        <button type="button" className="step-btn pressable" aria-label="Smaller bowl" disabled={data.bowlCups <= MIN} onClick={() => change(-STEP)}>
          <Icon name="minus" size={20} />
        </button>
        <output className="bowl-size">{amountLabel(data.bowlCups, 'cup')}</output>
        <button type="button" className="step-btn pressable" aria-label="Bigger bowl" disabled={data.bowlCups >= MAX} onClick={() => change(STEP)}>
          <Icon name="plus" size={20} />
        </button>
      </div>
    </section>
  )
}
