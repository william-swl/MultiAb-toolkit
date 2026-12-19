import { Icon } from './ui';
import { useState, useEffect, useRef } from 'react';
import { portableSource } from '@multiab/core';
import { useWorkbenchText } from './sequence-import-language';
export function AbmlCopy({ source }: { source: string }) {
  const t = useWorkbenchText();
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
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
        const button = e.currentTarget;
        try {
          await navigator.clipboard.writeText(portableSource(source));
          if (!button.isConnected) return;
          set(t('iaCopy'));
        } catch {
          if (!button.isConnected) return;
          set(t('iaBlocked'));
          window.prompt(t('iaFallback'), portableSource(source));
        }
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => set(''), 1800);
      }}
    >
      <span aria-live="polite">{feedback || <Icon name="copy"/>}</span>
    </button>
  );
}
