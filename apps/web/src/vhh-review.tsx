import type { ClassificationReviewGroup } from '@multiab/core';
import { sequenceImportText } from './sequence-import-language';
import type { SequenceImportLanguage } from './sequence-import-language';

const evidenceLabel = {
  alpaca: 'reviewAlpaca',
  contextual: 'vhhReviewContextual',
  topology: 'vhhReviewTopology',
  constant_junction: 'vhhReviewConstant',
} as const;

export function VhhReview({ group, language, disabled, inline, onResolve }: {
  group: ClassificationReviewGroup;
  language: SequenceImportLanguage;
  disabled: boolean;
  inline?: boolean;
  onResolve: (action: 'keep' | 'switch') => void;
}) {
  const t = sequenceImportText(language);
  const label = t('vhhReviewDomain', { type: group.current, ids: group.domainIds.join(language === 'zh' ? '、' : ', ') });
  return <div className={inline ? 'vhh-review-inline' : 'vhh-banner-item'} role="group" aria-label={label}>
    <span className="vhh-review-label"><strong>{label}</strong> · {t(evidenceLabel[group.rule])}</span>
    <span className="vhh-review-actions">
      <button type="button" className="vhh-review-btn" data-primary="true" disabled={disabled}
        onClick={() => onResolve('keep')}>{t('vhhReviewKeep', { type: group.current })}</button>
      <button type="button" className="vhh-review-btn" disabled={disabled}
        onClick={() => onResolve('switch')}>{t('vhhReviewSwitch', { type: group.alternate })}</button>
    </span>
  </div>;
}
