import { useWorkbenchText } from './sequence-import-language';
import { useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { HintButton, Icon } from './ui';

export type EditOption = {
  label: string;
  warnings: readonly string[];
  preview: () => string[];
  apply: () => void;
};
export type ConfirmMutation = (option: EditOption) => void;

export function ScopeButton({ options, confirmMutation, fields, hint, disabled, children, ...props }: ComponentProps<typeof HintButton> & {
  options: EditOption[]; confirmMutation: ConfirmMutation; fields?: ReactNode;
}) {
  const t = useWorkbenchText();
  const id = useId();
  const pinned = useRef(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement>();
  const [index, setIndex] = useState(0);
  const popup = useRef<HTMLDivElement>(null);
  const timeout = useRef<number>(undefined);
  const focusFirst = useRef(false);
  const multi = options.length > 1 || !!fields;
  const unavailable = disabled || !options.length;
  const active = options[index] ?? options[0];
  const keep = () => window.clearTimeout(timeout.current);
  function close() { pinned.current = false; focusFirst.current = false; keep(); setAnchor(undefined); setIndex(0); }
  useLayoutEffect(close, [confirmMutation]);
  function leave() {
    if (pinned.current) return;
    keep();
    if (popup.current?.contains(document.activeElement)) return;
    timeout.current = window.setTimeout(() => {
      if (!popup.current?.contains(document.activeElement)) close();
    }, 200);
  }
  function open(button: HTMLButtonElement) { keep(); if (!unavailable) setAnchor(button); }
  function run(option: EditOption) { anchor?.focus({ preventScroll: true }); close(); confirmMutation(option); }
  useLayoutEffect(() => {
    const box = popup.current;
    if (!anchor || !box) return;
    const trigger = anchor;
    const panel = box;
    box.showPopover();
    if (focusFirst.current) box.querySelector<HTMLElement>('select, button')?.focus();
    focusFirst.current = false;
    function outside(event: Event) {
      if (!panel.contains(event.target as Node) && event.target !== anchor) close();
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      trigger.focus({ preventScroll: true });
      close();
    }
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      keep();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [anchor, unavailable]);
  useLayoutEffect(() => {
    const box = popup.current;
    if (!anchor || !box) return;
    const position = () => {
      const rect = anchor.getBoundingClientRect();
      const x = multi ? rect.left - box.offsetWidth - 6 : -1;
      box.style.left = Math.max(6, x >= 6 ? x : Math.min(rect.right, innerWidth - 6) - box.offsetWidth) + 'px';
      const y = x >= 6 ? rect.top : rect.bottom + 5 + box.offsetHeight < innerHeight ? rect.bottom + 5 : rect.top - box.offsetHeight - 5;
      box.style.top = Math.max(6, Math.min(y, innerHeight - box.offsetHeight - 6)) + 'px';
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(box);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [anchor, multi, unavailable]);
  return <>
    <HintButton {...props} data-hint-suppress={unavailable ? undefined : ''} disabled={unavailable} hint={unavailable ? hint : undefined}
      aria-describedby={!multi && anchor ? id : undefined} aria-haspopup={multi ? 'dialog' : undefined} aria-controls={multi && anchor ? id : undefined}
      aria-expanded={multi ? !!anchor : undefined} data-scopes={multi || undefined}
      onMouseEnter={e => open(e.currentTarget)} onMouseLeave={leave} onFocus={e => { if (!multi) open(e.currentTarget); }}
      onClick={e => {
        if (!multi) return run(options[0]!);
        if (anchor && pinned.current) return close();
        pinned.current = true;
        open(e.currentTarget);
        if (popup.current) popup.current.querySelector<HTMLElement>('select, button')?.focus();
        else focusFirst.current = true;
      }}>{children}{multi && <Icon name="expand" size={14}/>}</HintButton>
    {anchor && !unavailable && active && <div id={id} role={multi ? "dialog" : "tooltip"} aria-label={anchor.getAttribute("aria-label") || anchor.textContent || t('previewAnnotation')} className="mutation-scope" data-hint-suppress="" popover="manual" ref={popup} data-preview-only={!multi || undefined}
      onMouseEnter={keep} onMouseLeave={leave} onFocus={keep}
      onKeyDown={event => {
        if (!(event.target instanceof HTMLButtonElement) || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault();
        const buttons = event.currentTarget.querySelectorAll('button');
        buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
      }}>
      {fields && <div onChange={() => setIndex(options.length - 1)}>{fields}</div>}
      {multi && options.map((option, i) => <button type="button" key={i} data-active={option === active}
        onMouseEnter={() => setIndex(i)} onFocus={() => setIndex(i)} onClick={() => run(option)}>{option.label}</button>)}
      <div className="mutation-preview" aria-live="polite">{active.preview().join('\n') || t('previewAnnotation')}</div>
    </div>}
  </>;
}
