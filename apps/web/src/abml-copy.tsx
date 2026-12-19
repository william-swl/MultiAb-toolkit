import { Icon } from './ui';
import { useState } from 'react';
import { portableSource } from '@multiab/core';
import { useWorkbenchText } from './sequence-import-language';
export function AbmlCopy({ source }: { source: string }) {
  const t = useWorkbenchText();
  const [feedback, set] = useState('');
  return (
    <button
      type="button"
      className="ia-copy"
      title={t('copyAbml')}
      draggable={false}
      disabled={!source}
      aria-label={t('copyAbml')}
      onMouseDown={(e) => e.stopPropagation()}
      onDragStart={(e) => e.preventDefault()}
      onClick={async (e) => {
        e.stopPropagation();
        e.preventDefault();
        try {
          await navigator.clipboard.writeText(portableSource(source));
          set(t('iaCopy'));
        } catch {
          set(t('iaBlocked'));
          window.prompt(t('iaFallback'), portableSource(source));
        }
        setTimeout(() => set(''), 1800);
      }}
    >
      {feedback || <Icon name="copy"/>}
    </button>
  );
}
