export const MUTATION_CATEGORIES = [
  { id: 'fr', label: 'FR', color: '#0E7C7B' },
  { id: 'disulfide', label: 'Disulfide', color: '#184F95' },
  { id: 'fcrn', label: 'FcRn', color: '#B54A20' },
  { id: 'effector', label: 'Effector function', color: '#6250D6' },
  { id: 'kih', label: 'KiH / Heterodimerization', color: '#A6347A' },
  { id: 'other', label: 'Others', color: '#1B7F3A' },
] as const;

export type MutationCategory = typeof MUTATION_CATEGORIES[number]['id'];
