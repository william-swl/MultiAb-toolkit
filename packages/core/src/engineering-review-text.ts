/** Formats read-only review copy without changing the scientific evidence or default English output. */
export type EngineeringReviewText = (key: string, fallback: string, ...values: (number | string)[]) => string;

export const englishReviewText: EngineeringReviewText = (_key, fallback, ...values) =>
  fallback.replace(/{{(\d+)}}/g, (_, index: string) => String(values[Number(index)] ?? ''));
