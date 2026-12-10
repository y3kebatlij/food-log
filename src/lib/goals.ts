// Story 1: BMI and suggested daily targets. General estimates, not medical advice.
//
// Sources
// - BMI = 703 x lb / in², adult categories: CDC "About Adult BMI".
// - Calories: Mifflin-St Jeor resting energy x activity factor, then the goal adjustment.
// - Protein: 1.6 g per kg (about 0.7 g per lb), inside the 1.2-2.0 g/kg range for active adults
//   (Academy of Nutrition and Dietetics / Dietitians of Canada / ACSM joint position, 2016).
// - Fiber: 14 g per 1,000 kcal (Dietary Guidelines for Americans).
// - Everything else: FDA Daily Values (based on 2,000 kcal), scaled to your calories where the
//   DV is calorie-based (carbs, fat, saturated fat, added sugars); fixed amounts otherwise.

import type { Targets } from './nutrients'

export type Sex = 'male' | 'female'
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active' | 'extra'
export type Goal = 'lose' | 'maintain' | 'gain'

export interface Profile {
  age: number
  sex: Sex
  heightIn: number // total inches
  activity: Activity
  goal: Goal
}

export interface TargetOverrides {
  calories?: number
  protein?: number
  fiber?: number
}

export const ACTIVITY: Record<Activity, { label: string; hint: string; factor: number }> = {
  sedentary: { label: 'Mostly sitting', hint: 'Little or no exercise', factor: 1.2 },
  light: { label: 'Lightly active', hint: 'Exercise 1-3 days a week', factor: 1.375 },
  moderate: { label: 'Moderately active', hint: 'Exercise 3-5 days a week', factor: 1.55 },
  active: { label: 'Very active', hint: 'Hard exercise 6-7 days a week', factor: 1.725 },
  extra: { label: 'Extra active', hint: 'Physical job plus training', factor: 1.9 },
}

export const GOALS: Record<Goal, { label: string; adjust: number; hint: string }> = {
  lose: { label: 'Lose', adjust: -500, hint: 'About 1 lb a week' },
  maintain: { label: 'Maintain', adjust: 0, hint: 'Stay where you are' },
  gain: { label: 'Gain', adjust: 300, hint: 'Slow, lean gain' },
}

const LB_PER_KG = 2.20462
const CM_PER_IN = 2.54

export function bmi(weightLb: number, heightIn: number): number {
  return Math.round(((703 * weightLb) / (heightIn * heightIn)) * 10) / 10
}

export function bmiCategory(value: number): string {
  if (value < 18.5) return 'Underweight'
  if (value < 25) return 'Healthy weight'
  if (value < 30) return 'Overweight'
  return 'Obesity'
}

export function suggestedCalories(p: Profile, weightLb: number): number {
  const kg = weightLb / LB_PER_KG
  const cm = p.heightIn * CM_PER_IN
  const resting = 10 * kg + 6.25 * cm - 5 * p.age + (p.sex === 'male' ? 5 : -161)
  const total = resting * ACTIVITY[p.activity].factor + GOALS[p.goal].adjust
  // Common safety floor for self-set targets without medical supervision.
  const floor = p.sex === 'male' ? 1500 : 1200
  return Math.round(Math.max(total, floor) / 10) * 10
}

export const suggestedProtein = (weightLb: number) => Math.round((weightLb / LB_PER_KG) * 1.6)
export const suggestedFiber = (calories: number) => Math.round((calories / 1000) * 14)

export interface Suggestions {
  calories: number
  protein: number
  fiber: number
}

export function suggestions(p: Profile, weightLb: number, overrides: TargetOverrides): Suggestions {
  const calories = suggestedCalories(p, weightLb)
  // Fiber follows the calories you actually use, so a custom calorie target updates it too.
  return { calories, protein: suggestedProtein(weightLb), fiber: suggestedFiber(overrides.calories ?? calories) }
}

export function dailyTargets(p: Profile, weightLb: number, overrides: TargetOverrides): Targets {
  const s = suggestions(p, weightLb, overrides)
  const calories = overrides.calories ?? s.calories
  const scale = calories / 2000
  return {
    calories,
    protein: overrides.protein ?? s.protein,
    fiber: overrides.fiber ?? s.fiber,
    carbs: Math.round(275 * scale),
    fat: Math.round(78 * scale),
    saturatedFat: Math.round(20 * scale),
    addedSugars: Math.round(50 * scale),
    sodium: 2300,
    vitaminD: 20,
    calcium: 1300,
    iron: 18,
    potassium: 4700,
  }
}

export const formatHeight = (inches: number) => `${Math.floor(inches / 12)} ft ${Math.round(inches % 12)} in`
