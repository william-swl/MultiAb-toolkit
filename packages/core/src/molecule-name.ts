export const MAX_MOLECULE_NAME_LENGTH = 80;

export function normalizeMoleculeName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim()
    .slice(0, MAX_MOLECULE_NAME_LENGTH).trimEnd().toWellFormed().replace(/[\ufffe\uffff]/g, '�');
}
