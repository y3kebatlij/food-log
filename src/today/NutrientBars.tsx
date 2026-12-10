import { useState } from 'react'
import { Icon } from '../components/Icon'
import { formatAmount, type Totals } from '../lib/entries'
import { NUTRIENTS, type NutrientDef, type NutrientKey, type Targets } from '../lib/nutrients'
import { readSetting, writeSetting } from '../lib/platform'
import { ProgressBar } from './ProgressBar'

// Story 2: progress bars for the main nutrients, and "More nutrients" vs the FDA Daily Value.
export function NutrientBars({ totals, targets, hidden }: { totals: Totals; targets: Targets; hidden: NutrientKey[] }) {
  const [showMore, setShowMore] = useState(() => readSetting('showMoreNutrients') === '1')
  const visible = NUTRIENTS.filter((n) => !hidden.includes(n.key))
  const main = visible.filter((n) => n.group === 'main')
  const more = visible.filter((n) => n.group === 'more')

  const toggle = () => {
    writeSetting('showMoreNutrients', showMore ? '0' : '1')
    setShowMore(!showMore)
  }

  return (
    <section className="card" aria-labelledby="nutrients-today-title">
      <h2 id="nutrients-today-title" className="visually-hidden">
        Nutrients
      </h2>
      {main.length > 0 && (
        <ul className="nutrient-list">
          {main.map((n) => (
            <NutrientRow key={n.key} def={n} total={totals[n.key]} target={targets[n.key]} />
          ))}
        </ul>
      )}
      {more.length > 0 && (
        <>
          <button type="button" className="more-toggle pressable" aria-expanded={showMore} aria-controls="more-nutrients" onClick={toggle}>
            {showMore ? 'Fewer nutrients' : 'More nutrients'}
            <span className={`chevron${showMore ? ' is-open' : ''}`}>
              <Icon name="chevronRight" size={18} />
            </span>
          </button>
          {showMore && (
            <ul id="more-nutrients" className="nutrient-list">
              {more.map((n) => (
                <NutrientRow key={n.key} def={n} total={totals[n.key]} target={targets[n.key]} showDv />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}

function NutrientRow({
  def,
  total,
  target,
  showDv,
}: {
  def: NutrientDef
  total: Totals[NutrientKey]
  target: number
  showDv?: boolean
}) {
  const noData = total.count > 0 && total.missing === total.count
  const value = total.value
  const over = def.kind === 'less' && value > target
  const unit = def.unit

  let status: { text: string; tone: 'over' | 'done' | 'muted' } | null = null
  if (noData) status = null
  else if (over) status = { text: `Over by ${formatAmount(value - target)} ${unit}`, tone: 'over' }
  else if (def.kind === 'less') status = { text: `${formatAmount(target - value)} ${unit} left`, tone: 'muted' }
  else if (def.kind === 'more' && value >= target) status = { text: 'Goal met', tone: 'done' }
  else if (def.kind === 'more') status = { text: `${formatAmount(target - value)} ${unit} to go`, tone: 'muted' }

  return (
    <li className="nutrient">
      <div className="nutrient-head">
        <span className="nutrient-label">
          {def.label}
          {def.kind === 'less' && <span className="meta"> · limit</span>}
        </span>
        <span className="nutrient-value">
          {noData ? (
            <span className="muted">Not available</span>
          ) : (
            <>
              {formatAmount(value)}
              <span className="muted">
                {' '}
                / {formatAmount(target)} {unit}
              </span>
            </>
          )}
        </span>
      </div>
      <ProgressBar value={noData ? 0 : value} max={target} over={over} />
      {(status || (showDv && !noData) || (!noData && total.missing > 0)) && (
        <div className="nutrient-foot">
          {status && (
            <span className={`status status-${status.tone}`}>
              {status.tone === 'over' && <Icon name="alert" size={16} />}
              {status.text}
            </span>
          )}
          {showDv && !noData && <span className="meta">{Math.round((value / target) * 100)}% DV</span>}
          {!noData && total.missing > 0 && (
            <span className="meta">
              {total.missing} {total.missing === 1 ? 'food' : 'foods'} without data
            </span>
          )}
        </div>
      )}
    </li>
  )
}
