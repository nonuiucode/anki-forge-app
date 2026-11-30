import { useEffect, useState } from 'react';

import { Icon, type IconName } from './Icons';

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={checked ? 'switch is-on' : 'switch'}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-thumb" aria-hidden="true" />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: string; icon?: IconName }>;
  onChange: (next: T) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            className={active ? 'segmented-btn is-active' : 'segmented-btn'}
            onClick={() => onChange(opt.value)}
          >
            {opt.icon && <Icon name={opt.icon} size={16} />}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface PickerOption<T extends string> {
  value: T;
  label: string;
  shortLabel?: string;
  sub?: string;
}

export function OptionPicker<T extends string>({
  value,
  options,
  onChange,
  label,
  variant = 'field',
  title,
}: {
  value: T;
  options: PickerOption<T>[];
  onChange: (next: T) => void;
  label: string;
  variant?: 'field' | 'pill';
  title?: string;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const current = options.find((o) => o.value === value) ?? options[0];
  const displayLabel = current ? (variant === 'pill' ? (current.shortLabel ?? current.label) : current.label) : label;

  return (
    <>
      <button
        type="button"
        className={variant === 'pill' ? 'picker-trigger is-pill' : 'picker-trigger'}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen(true)}
      >
        <span className="picker-label">{displayLabel}</span>
        <Icon name="chevronDown" size={14} className="picker-caret" />
      </button>

      {open && (
        <div
          className="sheet-backdrop"
          role="presentation"
          onClick={() => setOpen(false)}
        >
          <div
            className="sheet-panel"
            role="dialog"
            aria-modal="true"
            aria-label={title ?? label}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-handle" aria-hidden="true" />
            <div className="sheet-head">
              <div className="sheet-title">{title ?? label}</div>
              <button
                type="button"
                className="icon-btn"
                aria-label="关闭"
                onClick={() => setOpen(false)}
              >
                <Icon name="x" size={18} />
              </button>
            </div>
            <div className="sheet-list" role="listbox" aria-label={label}>
              {options.map((opt) => {
                const selected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`sheet-option${selected ? ' is-selected' : ''}`}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                  >
                    <div className="sheet-option-text">
                      <span className="sheet-option-label">{opt.label}</span>
                      {opt.sub && <span className="sheet-option-sub">{opt.sub}</span>}
                    </div>
                    {selected && <Icon name="check" size={16} className="sheet-check" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
