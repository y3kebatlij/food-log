// The nutrients Food Log tracks (brief, story 2), in the same keys the Worker returns.
//
// kind: 'more' = get enough of it (FDA "get more of")
//       'less' = stay under it (FDA "get less of"): over the limit shows a warning + text
//       'neutral' = a reference amount, no warning either way

export type NutrientKey =
  | 'calories'
  | 'protein'
  | 'fiber'
  | 'carbs'
  | 'fat'
  | 'saturatedFat'
  | 'sodium'
  | 'addedSugars'
  | 'vitaminD'
  | 'calcium'
  | 'iron'
  | 'potassium'

export interface NutrientDef {
  key: Exclude<NutrientKey, 'calories'>
  label: string
  unit: 'g' | 'mg' | 'µg'
  kind: 'more' | 'less' | 'neutral'
  group: 'main' | 'more' // 'more' = behind the "More nutrients" button
}

export const NUTRIENTS: NutrientDef[] = [
  { key: 'protein', label: 'Protein', unit: 'g', kind: 'more', group: 'main' },
  { key: 'fiber', label: 'Fiber', unit: 'g', kind: 'more', group: 'main' },
  { key: 'carbs', label: 'Carbs', unit: 'g', kind: 'neutral', group: 'main' },
  { key: 'fat', label: 'Fat', unit: 'g', kind: 'neutral', group: 'main' },
  { key: 'saturatedFat', label: 'Saturated fat', unit: 'g', kind: 'less', group: 'main' },
  { key: 'sodium', label: 'Sodium', unit: 'mg', kind: 'less', group: 'main' },
  { key: 'addedSugars', label: 'Added sugars', unit: 'g', kind: 'less', group: 'main' },
  { key: 'vitaminD', label: 'Vitamin D', unit: 'µg', kind: 'more', group: 'more' },
  { key: 'calcium', label: 'Calcium', unit: 'mg', kind: 'more', group: 'more' },
  { key: 'iron', label: 'Iron', unit: 'mg', kind: 'more', group: 'more' },
  { key: 'potassium', label: 'Potassium', unit: 'mg', kind: 'more', group: 'more' },
]

export type Targets = Record<NutrientKey, number>
