import { Sheet } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { amountWithGrams, plainUsdaName, formatAmount, MEALS, nutrientOf, type Entry } from '../lib/entries'
import { useStore } from '../lib/store'

// Tap a logged food on Today: see what was saved and delete it (with Undo, not "Are you sure?").
export function FoodDetailSheet({ entry, onClose }: { entry: Entry | null; onClose: () => void }) {
  const { removeEntries, addEntries } = useStore()
  const toast = useToast()
  if (!entry) return null

  const kcal = nutrientOf(entry, 'calories')
  const protein = nutrientOf(entry, 'protein')
  const meal = MEALS.find((m) => m.id === entry.meal)?.label ?? ''

  const remove = async () => {
    onClose()
    try {
      await removeEntries([entry.id])
      toast(`Deleted ${entry.name}`, {
        label: 'Undo',
        run: () => {
          addEntries([entry]).catch(() => toast("Couldn't undo. Try again."))
        },
      })
    } catch {
      toast("Couldn't delete. Try again.")
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={entry.name}
      footer={
        <button type="button" className="btn btn-danger btn-block" onClick={remove}>
          Delete from {meal}
        </button>
      }
    >
      <dl className="detail-list">
        <div>
          <dt className="meta">Amount</dt>
          <dd>
            {amountWithGrams(entry)}
          </dd>
        </div>
        <div>
          <dt className="meta">USDA match</dt>
          <dd>{plainUsdaName(entry.usdaDescription) || 'Not recorded'}</dd>
        </div>
        <div>
          <dt className="meta">Calories</dt>
          <dd>{kcal === null ? 'Not available' : `${Math.round(kcal)} kcal`}</dd>
        </div>
        <div>
          <dt className="meta">Protein</dt>
          <dd>{protein === null ? 'Not available' : `${formatAmount(protein)} g`}</dd>
        </div>
      </dl>
    </Sheet>
  )
}
