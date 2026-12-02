export const MUTATION_CATEGORIES = [
  { id: 'fr', label: 'FR', light: '#0E7C7B', dark: '#2EC4B6' },
  { id: 'disulfide', label: 'Disulfide', light: '#184F95', dark: '#4C9AFF' },
  { id: 'fcrn', label: 'FcRn', light: '#B54A20', dark: '#E67E45' },
  { id: 'effector', label: 'Effector function', light: '#6250D6', dark: '#9C8EFF' },
  { id: 'kih', label: 'KiH / Heterodimerization', light: '#A6347A', dark: '#E06CB0' },
  { id: 'other', label: 'Others', light: '#1B7F3A', dark: '#3EC764' },
] as const;

export type MutationCategory = typeof MUTATION_CATEGORIES[number]['id'];
