import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactElement, ReactNode, Ref, RefObject } from 'react';
import type { AbmlDomainType } from '@multiab/core';
import { sequenceImportText, useWorkbenchText } from './sequence-import-language';
import type { SequenceImportLanguage } from './sequence-import-language';

const PATHS = {
  language: 'M3 5h12M9 3v2m4 0c0 5-4 9-9 12m2-9c2 3 4 5 7 6m0 6 4-10 4 10m-6.4-4h4.8',
  download: 'M12 4v12m-5-5 5 5 5-5M4 20h16',
  expand: 'm5 10 7 7 7-7',
  collapse: 'm5 14 7-7 7 7',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zm10-14 4 4',
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'm15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  reset: 'M3 12a9 9 0 1 1 2.6 6.4M3 5v7h7',
  plus: 'M12 5v14M5 12h14',
  sequences: 'M4 6h2m4 0h10M4 12h2m4 0h10M4 18h2m4 0h10',
  addDomain: 'M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M17 3v8m-4-4h8',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  copy: 'M9 9h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2zM5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5',
  image: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3.5 16l5-5 4 4 2.5-2.5 5.5 5.5M15.5 9.5h.01',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  close: 'M6 6l12 12M18 6 6 18',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.6 9.2a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.5M12 17h.01',
  panelLeft: 'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM9 4v16',
  panelRight: 'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM15 4v16',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  warning: 'M12 3.5 2.5 20h19L12 3.5zM12 10v4.5M12 17.5h.01',
  error: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15 9l-6 6M9 9l6 6',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5m0-8h.01',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d={PATHS[name]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement>; 'data-hint'?: string | undefined };

export function DisabledHintWrapper({ children, hint, multiline, labelledBy }: {
  children: ReactNode; hint: string; multiline?: boolean | undefined; labelledBy?: string | undefined;
}): ReactElement {
  return <span className="disabled-hint-wrapper" role="group" tabIndex={0} aria-labelledby={labelledBy}
    data-hint={hint} data-hint-multiline={multiline || undefined} data-hint-on-tap>{children}</span>;
}

export function HintButton({ hint, multiline, disabled, id, type = 'button', title, 'data-hint': dataHint, ...props }: ButtonProps & {
  hint?: string | undefined; multiline?: boolean | undefined;
}): ReactElement {
  const generatedId = useId();
  const text = hint ?? dataHint ?? title;
  if (disabled && text) {
    const buttonId = id ?? generatedId;
    return <DisabledHintWrapper hint={text} multiline={multiline} labelledBy={buttonId}>
      <button {...props} id={buttonId} type={type} disabled data-hint={text} data-hint-multiline={multiline || undefined}/>
    </DisabledHintWrapper>;
  }
  return <button {...props} id={id} type={type} disabled={disabled} data-hint={text} data-hint-multiline={multiline || undefined}/>;
}

/** Icon-only button. The label is the accessible name and default hint. */
export function IconButton({ icon, label, title, 'data-hint': hint, ...props }: ButtonProps & { icon: IconName; label: string }) {
  return <HintButton type="button" className="icon-button" aria-label={label} hint={hint ?? title ?? label} {...props}><Icon name={icon}/></HintButton>;
}

export interface ConfirmRequest {
  title: string;
  body: ReactNode;
  confirmLabel?: string;
  alternative?: { label: string; choose: () => void };
  danger?: boolean;
}

interface PendingConfirmation {
  request: ConfirmRequest;
  opener: Element | null;
  resolve: (accepted: boolean) => void;
}

export function useConfirmDialog(): {
  confirm: (request: ConfirmRequest) => Promise<boolean>;
  confirmDialog: ReactElement | null;
} {
  const t = useWorkbenchText();
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const active = useRef<PendingConfirmation | null>(null);
  const mounted = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();

  const confirm = useCallback((request: ConfirmRequest) => {
    if (!mounted.current || active.current) return Promise.resolve(false);
    const opener = document.activeElement;
    return new Promise<boolean>(resolve => {
      const confirmation = { request, opener, resolve };
      active.current = confirmation;
      setPending(confirmation);
    });
  }, []);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current?.resolve(false);
      active.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!pending || !dialog) return;
    dialog.showModal();
    if (pending.request.alternative) dialog.querySelector<HTMLButtonElement>('button.primary')?.focus();
    else cancelRef.current?.focus();
    return () => {
      if (dialog.open) {
        dialog.close();
        restoreConfirmationFocus(pending.opener);
      }
    };
  }, [pending]);

  function finish(accepted: boolean): void {
    if (!pending || active.current !== pending) return;
    active.current = null;
    setPending(null);
    dialogRef.current?.close();
    restoreConfirmationFocus(pending.opener);
    pending.resolve(accepted);
  }

  const confirmDialog = pending && <dialog className="sequence-dialog confirm-dialog" ref={dialogRef}
    aria-labelledby={titleId} aria-describedby={bodyId}
    onCancel={event => { event.preventDefault(); finish(false); }}
    onClose={event => { if (!event.currentTarget.open) finish(false); }}>
    <header><h2 id={titleId}>{pending.request.title}</h2></header>
    <div className="confirm-dialog-body" id={bodyId}>{pending.request.body}</div>
    <footer className="row wrap end">
      <button type="button" ref={cancelRef} onClick={() => finish(false)}>{t('cancel')}</button>
      {pending.request.alternative && <button type="button" onClick={() => {
        pending.request.alternative?.choose();
        finish(true);
      }}>{pending.request.alternative.label}</button>}
      <button type="button" className={pending.request.danger ? 'danger' : 'primary'} onClick={() => finish(true)}>
        {pending.request.confirmLabel ?? t('confirm')}
      </button>
    </footer>
  </dialog>;

  return { confirm, confirmDialog };
}

function restoreConfirmationFocus(opener: Element | null): void {
  if ((opener instanceof HTMLElement || opener instanceof SVGElement) && opener.isConnected) {
    opener.focus({ preventScroll: true });
  }
}

export interface ToastNotification {
  message: string | ((language: SequenceImportLanguage) => string);
  tone: 'info' | 'success' | 'warning' | 'error';
  action?: () => void;
  actionLabel?: 'undo' | 'exportSession' | 'iaVisit';
}

export function Toast({ message, tone, action, actionLabel = 'undo', language, onDismiss }: ToastNotification & {
  language: SequenceImportLanguage;
  onDismiss: () => void;
}): ReactElement {
  const t = sequenceImportText(language);
  const announcement = typeof message === 'string' ? message : message(language);
  const duration = action ? 8000 : tone === 'warning' || tone === 'error' ? 7000 : 3500;
  const remaining = useRef(duration);
  const toast = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;

  useEffect(() => {
    // Allow assistive technology to discover the live region before announcing.
    const frame = window.requestAnimationFrame(() => {
      setText(announcement);
      setHovered(Boolean(toast.current?.matches(':hover')));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [announcement]);

  useEffect(() => {
    if (paused) return;
    const start = performance.now();
    const timeout = window.setTimeout(onDismiss, remaining.current);
    return () => {
      remaining.current = Math.max(0, remaining.current - (performance.now() - start));
      window.clearTimeout(timeout);
    };
  }, [onDismiss, paused]);

  return <div className="toast" ref={toast} data-tone={tone} data-paused={paused || undefined}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={event => {
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setFocused(false);
    }}>
    <Icon name={tone === 'success' ? 'check' : tone}/>
    <div className="toast-message" role={tone === 'error' ? 'alert' : 'status'} aria-atomic="true">{text}</div>
    {action && <button type="button" className="toast-action" onClick={action}>{t(actionLabel)}</button>}
    <IconButton className="icon-button toast-dismiss" icon="close" label={t('dismissToast')} onClick={() => onDismiss()}/>
    <div className="toast-progress" aria-hidden="true" style={{ animationDuration: `${duration}ms` }}/>
  </div>;
}

const LIGHT = new Set(['VL', 'CL']);
const OTHER = new Set(['L', 'H', 'X', 'C', 'J']);

/** Matches the outline colour each domain type gets in the rendered diagram. */
export function domainFamily(type: string): 'heavy' | 'light' | 'other' {
  if (LIGHT.has(type)) return 'light';
  return OTHER.has(type) ? 'other' : 'heavy';
}

const domainKeys = {
  VH: 'domainVh', VL: 'domainVl', VHH: 'domainVhh', H: 'domainH', CHS: 'domainChs',
  CL: 'domainCl', L: 'domainL', X: 'domainX', C: 'domainC', J: 'domainJ',
} as const;

export function domainDisplayName(t: ReturnType<typeof sequenceImportText>, type: string): string {
  if (/^CH[1-5]$/.test(type)) return t('constantHeavy', { number: Number(type[2]) });
  const key = domainKeys[type as keyof typeof domainKeys];
  return key ? t(key) : type;
}

export function DomainChip({ domain, domainId, split, glyph, title, 'data-hint': hint, ...props }: Omit<ButtonProps, 'type' | 'id'> & {
  domain: AbmlDomainType | string; domainId?: number | undefined; split?: number | undefined; glyph?: ReactNode;
}) {
  const t = useWorkbenchText();
  return <HintButton type="button" className="domain-chip" data-family={domainFamily(domain)} data-split={split}
    data-glyph-chip={glyph ? '' : undefined} data-hint={hint ?? title ?? (glyph ? undefined : domainDisplayName(t, domain))} {...props}>
    {glyph}{domainId !== undefined && <small>{domainId}</small>}{domain}
  </HintButton>;
}

export function Panel({ title, actions, children, className = '', help }: {
  title: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; help?: ReactNode;
}) {
  const t = useWorkbenchText();
  const id = useId();
  return <section className={`panel-section ${className}`}>
    <header className="panel-section-head"><h3>{title}</h3>{(actions || help) && <div className="row">
      {actions}
      {help && <IconButton icon="info" label={typeof title === 'string' ? t('panelAbout', { title }) : t('info')} popoverTarget={id} aria-controls={id}/>}
    </div>}</header>
    {help && <div className="help-note" id={id} popover="auto">{help}</div>}
    {children}
  </section>;
}

const HINT_TARGET = '[data-hint], [data-domain-hint], [data-node][data-domain-mutations], [data-node][data-domain-comments]';

function multilineHint(element: Element): boolean {
  return element.hasAttribute('data-hint-multiline') || element.hasAttribute('data-domain-hint') ||
    element.hasAttribute('data-domain-mutations') || element.hasAttribute('data-domain-comments');
}

function hintText(element: Element): string {
  const domainText = ['data-domain-hint', 'data-domain-mutations', 'data-domain-comments']
    .map(attribute => element.getAttribute(attribute)?.trim()).filter(Boolean).join('\n');
  if (domainText) return domainText;
  return element.getAttribute('data-hint')?.trim() ?? '';
}

/** Shared hover and keyboard hints for explicitly described controls. */
export function ButtonHints({ root }: { root: RefObject<HTMLElement | null> }): ReactElement {
  const hintRef = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const editor = root.current;
    const hint = hintRef.current;
    if (!editor || !hint || typeof hint.showPopover !== 'function') return;
    let target: Element | undefined;
    let timer: number | undefined;
    const control = (node: EventTarget | null): Element | null => node instanceof Element
      ? node.closest(HINT_TARGET) : null;
    function dismiss(): void {
      window.clearTimeout(timer);
      if (hint?.matches(':popover-open')) hint.hidePopover();
      const descriptionIds = target?.getAttribute('aria-describedby')?.split(/\s+/);
      if (descriptionIds?.includes(id)) {
        const remaining = descriptionIds.filter(descriptionId => descriptionId !== id).join(' ');
        if (remaining) target?.setAttribute('aria-describedby', remaining);
        else target?.removeAttribute('aria-describedby');
      }
      target = undefined;
    }
    function present(button: Element): void {
      if (!hint || button.closest('[data-hint-suppress]') || !button.getClientRects().length) return;
      const text = hintText(button);
      if (!text) return;
      const multiline = multilineHint(button);
      hint.toggleAttribute('data-hint-multiline', multiline);
      hint.toggleAttribute('data-domain-comments', button.hasAttribute('data-domain-comments'));
      hint.textContent = !multiline && text.length > 240 ? `${text.slice(0, 239).trimEnd()}…` : text;
      hint.showPopover();
      const { left, right, top, bottom } = button.getBoundingClientRect();
      const { width, height } = hint.getBoundingClientRect();
      hint.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, (left + right - width) / 2))}px`;
      const above = button.closest('.source-head') && top >= height + 14;
      hint.style.top = `${above || bottom + height + 8 > window.innerHeight ? Math.max(8, top - height - 6) : bottom + 6}px`;
      const describedBy = button.getAttribute('aria-describedby')?.trim();
      button.setAttribute('aria-describedby', describedBy ? `${describedBy} ${id}` : id);
    }
    const over = (event: PointerEvent): void => {
      const button = control(event.target);
      if (!button || event.pointerType === 'touch' || button === control(event.relatedTarget) || button.getAttribute('title')) return;
      dismiss();
      target = button;
      timer = window.setTimeout(() => present(button), multilineHint(button) ? 150 : 450);
    };
    const out = (event: PointerEvent): void => {
      if (event.pointerType !== 'touch' && target === control(event.target) && target !== control(event.relatedTarget) && !target?.matches(':focus-visible')) dismiss();
    };
    const focus = (event: FocusEvent): void => {
      const button = control(event.target);
      if (button === target && button.hasAttribute('data-hint-on-tap') && hint.matches(':popover-open')) return;
      dismiss();
      if (button?.matches(':focus-visible')) {
        target = button;
        present(button);
      }
    };
    const tap = (event: PointerEvent): void => {
      const button = control(event.target);
      if (event.pointerType !== 'touch' || !button?.hasAttribute('data-hint-on-tap')) return;
      dismiss();
      target = button;
      present(button);
    };
    const key = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      if (hint.matches(':popover-open') && !document.querySelector('dialog[open]')) event.preventDefault();
      dismiss();
    };
    const listeners = new AbortController();
    const options = { signal: listeners.signal, capture: true };
    editor.addEventListener('pointerover', over, options);
    editor.addEventListener('pointerout', out, options);
    editor.addEventListener('pointerdown', dismiss, options);
    editor.addEventListener('paste', dismiss, options);
    editor.addEventListener('pointerup', tap, options);
    editor.addEventListener('focusin', focus, options);
    editor.addEventListener('focusout', dismiss, options);
    window.addEventListener('keydown', key, options);
    window.addEventListener('scroll', event => {
      if (!(event.target instanceof Element) || (target && event.target.contains(target))) dismiss();
    }, options);
    window.addEventListener('resize', dismiss, options);
    return () => { dismiss(); listeners.abort(); };
  }, [id, root]);
  return <div className="button-hint" id={id} ref={hintRef} role="tooltip" popover="manual"/>;
}

export interface ResizeHandleProps {
  label: string;
  orientation: 'vertical' | 'horizontal';
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  direction?: 1 | -1;
  onChange: (value: number) => void;
  onResizing?: (resizing: boolean) => void;
}

export function ResizeHandle({ label, orientation, value, min, max, defaultValue, direction = 1, onChange, onResizing }: ResizeHandleProps): ReactElement {
  const endDrag = useRef<(() => void) | null>(null);
  const vertical = orientation === 'vertical';
  const clamp = (size: number): number => Math.min(max, Math.max(min, Math.round(size)));
  const position = (event: Pick<PointerEvent, 'clientX' | 'clientY'>): number => vertical ? event.clientX : event.clientY;

  useEffect(() => () => endDrag.current?.(), []);

  function startDrag(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || endDrag.current) return;
    const handle = event.currentTarget;
    const id = event.pointerId;
    const start = position(event);
    let latest = value;
    const listeners = new AbortController();
    const options = { signal: listeners.signal, capture: true };
    const finish = (): void => {
      listeners.abort();
      endDrag.current = null;
      if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
      onResizing?.(false);
    };
    const move = (pointer: PointerEvent): void => {
      if (pointer.pointerId !== id) return;
      const next = clamp(value + (position(pointer) - start) * direction);
      if (next !== latest) {
        latest = next;
        onChange(next);
      }
    };
    event.preventDefault();
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(id);
    endDrag.current = finish;
    // Listen at the window while dragging so the gesture ends even if capture is lost.
    window.addEventListener('pointermove', move, options);
    window.addEventListener('pointerup', pointer => { if (pointer.pointerId === id) { move(pointer); finish(); } }, options);
    window.addEventListener('pointercancel', pointer => { if (pointer.pointerId === id) finish(); }, options);
    window.addEventListener('blur', finish, { signal: listeners.signal });
    onResizing?.(true);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    const step = (event.shiftKey ? 48 : 16) * direction;
    let nextValue: number;
    if (event.key === (vertical ? 'ArrowRight' : 'ArrowDown')) nextValue = value + step;
    else if (event.key === (vertical ? 'ArrowLeft' : 'ArrowUp')) nextValue = value - step;
    else if (event.key === 'Home') nextValue = min;
    else if (event.key === 'End') nextValue = max;
    else return;
    event.preventDefault();
    if (!endDrag.current) onChange(clamp(nextValue));
  }

  return <div className="resize-handle" role="separator" tabIndex={0} aria-label={label} aria-orientation={orientation}
    aria-valuenow={value} aria-valuemin={min} aria-valuemax={max}
    onPointerDown={startDrag} onDoubleClick={() => onChange(clamp(defaultValue))} onKeyDown={onKeyDown}/>;
}

export type WorkspaceMode = 'editor' | 'assemble' | 'collection';

interface TopBarProps {
  mode: WorkspaceMode;
  language: SequenceImportLanguage;
  onLanguageChange: (language: SequenceImportLanguage) => void;
  onMode: (mode: WorkspaceMode) => void;
  sessions?: ReactNode;
  actionsRef: Ref<HTMLDivElement>;
}

export function SegmentedControl<Value extends string>({ label, value, options, onChange, compact = false, disabled = false, navigation = false }: {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string; hint?: string }[];
  onChange: (value: Value) => void;
  compact?: boolean;
  disabled?: boolean;
  navigation?: boolean;
}) {
  const Group = navigation ? 'nav' : 'div';
  return <Group className={`sliding-segmented${compact ? ' small' : ''}`} role={navigation ? undefined : 'group'}
    style={{gridTemplateColumns:'repeat('+options.length+',minmax(0,1fr))'}} aria-label={label} onKeyDown={e => {
      if (!navigation || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
      const i = (buttons.indexOf(e.target as HTMLButtonElement) + (e.key === 'ArrowLeft' ? -1 : 1) + buttons.length) % buttons.length;
      buttons[i]?.focus();
      buttons[i]?.click();
    }}>
    <span style={{width:'calc((100% - 6px) / '+options.length+')',transform:'translateX('+100*Math.max(0,options.findIndex(o=>o.value===value))+'%)'}} className="sliding-thumb" aria-hidden="true"/>
    {options.map(option => <button type="button" key={option.value} aria-current={navigation && value === option.value ? 'page' : undefined} aria-pressed={navigation ? undefined : value === option.value}
      disabled={disabled} data-hint={option.hint} onClick={() => onChange(option.value)}>{option.label}</button>)}
  </Group>;
}

declare const __RELEASE_TAG__: string;
const releaseTag = typeof __RELEASE_TAG__ === 'string' ? __RELEASE_TAG__ : '';

export function TopBar({ mode, language, onLanguageChange, onMode, actionsRef, sessions }: TopBarProps) {
  const header = useRef<HTMLElement>(null);
  const t = sequenceImportText(language);
  return <header className="topbar" ref={header}>
    <ButtonHints root={header}/>
    <div className="brand">
      <div className="brand-badge" aria-hidden="true">
        <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
          <path d="M16 18v10" stroke="var(--heavy)" strokeWidth="3.2" strokeLinecap="round"/>
          <path d="M16 18 8 6" stroke="var(--heavy)" strokeWidth="3.2" strokeLinecap="round"/>
          <path d="M16 18l8-12" stroke="var(--heavy)" strokeWidth="3.2" strokeLinecap="round"/>
          <path d="M6.5 13 3 7.5M25.5 13 29 7.5" stroke="var(--light)" strokeWidth="3.2" strokeLinecap="round"/>
        </svg>
      </div>
      <div className="brand-copy">
        <h1>MultiAb-toolkit{releaseTag && <small> {releaseTag}</small>}</h1>
      </div>
    </div>
    <SegmentedControl label={t('workspace')} value={mode} onChange={onMode} navigation
      options={[{ value: 'editor', label: t('iaEditor') }, { value:'assemble',label:t('bdDesign') },{value:'collection',label:t('bdParse')}]}/>
    <div className="topbar-actions">
      <div className="workspace-actions" ref={actionsRef}/>{sessions}
      <button type="button" aria-label={t('switchLanguage')} data-hint={t('switchLanguage')} onClick={() => onLanguageChange(language === 'en' ? 'zh' : 'en')}><Icon name="language"/>{language === 'en' ? 'EN' : '中文'}</button>
    </div>
  </header>;
}
