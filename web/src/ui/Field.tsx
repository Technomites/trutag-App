'use client';
import {
  useEffect, useId, useRef, useState,
  type ChangeEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import { checkPassword } from '@/lib/password';
import { Button, IconButton } from './Button';
import { InfoTip } from './Tooltip';
import { Icon } from './Icon';
import { Logo } from './Logo';
import s from './ui.module.css';

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

/* ------------------------------------------------------------------ Field */

export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  required?: boolean;
}

export interface FieldProps {
  label: ReactNode;
  /** Small muted text under the control. */
  hint?: ReactNode;
  /** Error message (exact copy from docs/06). Sets aria-invalid on the control. */
  error?: string | null;
  /** Shows "(optional)" after the label. */
  optional?: boolean;
  required?: boolean;
  /** Something right-aligned on the label row, e.g. a "Forgot password?" link. */
  labelAction?: ReactNode;
  /** Short explanation shown in a tooltip from a small ⓘ after the label. */
  tip?: string;
  /** Extra content rendered under the hint/error (e.g. the password checklist). */
  footer?: ReactNode;
  id?: string;
  className?: string;
  /** Hide the label visually (keep it for screen readers). */
  hideLabel?: boolean;
  children: (p: FieldControlProps) => ReactNode;
}

/** Label above, control, hint and error below; wires id / aria-describedby / aria-invalid. */
export function Field({ label, hint, error, optional, required, labelAction, tip, footer, id, className, hideLabel, children }: FieldProps) {
  const auto = useId();
  const cid = id || `f${auto.replace(/:/g, '')}`;
  const hintId = hint ? `${cid}-hint` : undefined;
  const errId = error ? `${cid}-err` : undefined;
  const describedby = [errId, hintId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cx(s.field, className)}>
      <div className={cx(s.labelRow, hideLabel && 'visually-hidden')}>
        <span className={s.labelWithTip}>
          <label htmlFor={cid} className={s.label}>
            {label}
            {optional ? <span className={s.optional}> (optional)</span> : null}
          </label>
          {tip ? <InfoTip tip={tip} label={typeof label === 'string' ? label : undefined} /> : null}
        </span>
        {labelAction}
      </div>
      {children({ id: cid, 'aria-describedby': describedby, 'aria-invalid': error ? true : undefined, required })}
      {error ? (
        <p id={errId} className={s.error}>
          <Icon name="alert" size={14} strokeWidth={2} />
          <span>{error}</span>
        </p>
      ) : null}
      {hint ? <p id={hintId} className={s.hint}>{hint}</p> : null}
      {footer}
    </div>
  );
}

type Common = {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  labelAction?: ReactNode;
  /** Tooltip text for a small ⓘ after the label. */
  tip?: string;
  hideLabel?: boolean;
  fieldClassName?: string;
  /** Called with the new string value (in addition to onChange). */
  onValueChange?: (value: string) => void;
  size?: 'md' | 'lg';
};

/* -------------------------------------------------------------- TextInput */

export type TextInputProps = Common & Omit<InputHTMLAttributes<HTMLInputElement>, 'size'>;

/** text / email / tel / number / url input with label, hint and error. */
export function TextInput({ label, hint, error, optional, labelAction, tip, hideLabel, fieldClassName, onValueChange, onChange, size, className, id, required, ...rest }: TextInputProps) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional} labelAction={labelAction} tip={tip} hideLabel={hideLabel} className={fieldClassName} id={id} required={required}>
      {(p) => (
        <input
          type="text"
          {...rest}
          {...p}
          className={cx(s.control, size === 'lg' && s.controlLg, className)}
          onChange={(e) => { onChange?.(e); onValueChange?.(e.target.value); }}
        />
      )}
    </Field>
  );
}

/* --------------------------------------------------------------- Textarea */

export type TextareaProps = Omit<Common, 'size'> & TextareaHTMLAttributes<HTMLTextAreaElement>;

export function Textarea({ label, hint, error, optional, labelAction, tip, hideLabel, fieldClassName, onValueChange, onChange, className, id, required, ...rest }: TextareaProps) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional} labelAction={labelAction} tip={tip} hideLabel={hideLabel} className={fieldClassName} id={id} required={required}>
      {(p) => <textarea {...rest} {...p} className={cx(s.control, className)} onChange={(e) => { onChange?.(e); onValueChange?.(e.target.value); }} />}
    </Field>
  );
}

/* ---------------------------------------------------------- PasswordInput */

export interface PasswordInputProps extends TextInputProps {
  /** Show the live rule checklist (new-password fields). */
  showRules?: boolean;
}

/** Password with eye toggle (aria-pressed). `showRules` adds the 5-rule checklist. */
export function PasswordInput({ showRules, value, autoComplete, label, hint, error, optional, labelAction, tip, hideLabel, fieldClassName, onValueChange, onChange, size, className, id, required, ...rest }: PasswordInputProps) {
  const [shown, setShown] = useState(false);
  const pw = typeof value === 'string' ? value : '';
  const rules = showRules ? checkPassword(pw).results : null;
  return (
    <Field
      label={label} hint={hint} error={error} optional={optional} labelAction={labelAction} tip={tip} hideLabel={hideLabel} className={fieldClassName} id={id} required={required}
      footer={rules ? <PasswordChecklist password={pw} /> : null}
    >
      {(p) => (
        <div className={s.inputWrap}>
          <input
            {...rest}
            {...p}
            value={value}
            type={shown ? 'text' : 'password'}
            autoComplete={autoComplete || (showRules ? 'new-password' : 'current-password')}
            autoCapitalize="off"
            spellCheck={false}
            className={cx(s.control, size === 'lg' && s.controlLg, className)}
            onChange={(e) => { onChange?.(e); onValueChange?.(e.target.value); }}
          />
          <IconButton
            className={s.adornEnd}
            icon={shown ? 'eye-off' : 'eye'}
            label={shown ? 'Hide password' : 'Show password'}
            aria-pressed={shown}
            onClick={() => setShown((x) => !x)}
          />
        </div>
      )}
    </Field>
  );
}

/** The 5-rule checklist (At least 12 characters · upper · lower · number · symbol). */
export function PasswordChecklist({ password, id }: { password: string; id?: string }) {
  const { results } = checkPassword(password);
  return (
    <ul className={s.checklist} id={id} aria-label="Password rules">
      {results.map((r) => (
        <li key={r.id} className={r.met ? s.ruleMet : undefined}>
          <span className={s.ruleDot} aria-hidden="true">{r.met ? <Icon name="check" size={10} strokeWidth={3} /> : null}</span>
          <span>{r.label}<span className="visually-hidden">{r.met ? ': done' : ': not yet'}</span></span>
        </li>
      ))}
    </ul>
  );
}

/* -------------------------------------------------------------- CodeInput */

/** "123456" → "123 456" */
export const formatCode = (raw: string) => {
  const d = raw.replace(/\D/g, '').slice(0, 6);
  return d.length > 3 ? `${d.slice(0, 3)} ${d.slice(3)}` : d;
};

export interface CodeInputProps extends Omit<Common, 'onValueChange'>, Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'value' | 'onChange'> {
  /** Digits only ("123456"). */
  value: string;
  onValueChange: (digits: string) => void;
}

/** One 6-digit field shown as "000 000"; accepts pasted "123 456". `value` is digits only. */
export function CodeInput({ value, onValueChange, label, hint, error, optional, labelAction, tip, hideLabel, fieldClassName, className, id, required, size: _size, ...rest }: CodeInputProps) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional} labelAction={labelAction} tip={tip} hideLabel={hideLabel} className={fieldClassName} id={id} required={required}>
      {(p) => (
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000 000"
          maxLength={7}
          {...rest}
          {...p}
          value={formatCode(value)}
          className={cx(s.control, s.code, className)}
          onChange={(e: ChangeEvent<HTMLInputElement>) => onValueChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
          onPaste={(e) => {
            const t = e.clipboardData.getData('text');
            if (t) { e.preventDefault(); onValueChange(t.replace(/\D/g, '').slice(0, 6)); }
          }}
        />
      )}
    </Field>
  );
}

/* ----------------------------------------------------------------- Select */

export interface SelectOption { value: string; label: string; disabled?: boolean }
export type SelectProps = Common & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> & {
  options: SelectOption[];
  /** Adds a first empty option with this text (e.g. "All statuses"). */
  placeholder?: string;
};

/** Native select styled to match. */
export function Select({ options, placeholder, label, hint, error, optional, labelAction, tip, hideLabel, fieldClassName, onValueChange, onChange, size, className, id, required, ...rest }: SelectProps) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional} labelAction={labelAction} tip={tip} hideLabel={hideLabel} className={fieldClassName} id={id} required={required}>
      {(p) => (
        <select {...rest} {...p} className={cx(s.control, size === 'lg' && s.controlLg, className)} onChange={(e) => { onChange?.(e); onValueChange?.(e.target.value); }}>
          {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
          {options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
        </select>
      )}
    </Field>
  );
}

/* -------------------------------------------------------------- DateInput */

/** Native date input (value "YYYY-MM-DD"); color-scheme follows the theme. */
export function DateInput(props: TextInputProps) {
  return <TextInput {...props} type="date" />;
}

/* --------------------------------------------------------------- Checkbox */

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  label: ReactNode;
  /** Muted line under the label. */
  description?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  indeterminate?: boolean;
  error?: string | null;
  /** Render as a switch (role="switch"). */
  switch?: boolean;
  hideLabel?: boolean;
}

/** 20 px checkbox; the whole row is the hit area. */
export function Checkbox({ label, description, checked, onCheckedChange, indeterminate, error, switch: asSwitch, hideLabel, disabled, className, id, ...rest }: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  const auto = useId();
  const cid = id || `c${auto.replace(/:/g, '')}`;
  useEffect(() => { if (ref.current) ref.current.indeterminate = !!indeterminate; }, [indeterminate]);
  const descId = description ? `${cid}-d` : undefined;
  const errId = error ? `${cid}-e` : undefined;
  return (
    <div className={cx(s.field, className)}>
      <label className={cx(s.check, disabled && s.checkDisabled)} htmlFor={cid}>
        <input
          ref={ref}
          id={cid}
          type="checkbox"
          role={asSwitch ? 'switch' : undefined}
          className={asSwitch ? s.switch : s.box}
          checked={checked}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={[errId, descId].filter(Boolean).join(' ') || undefined}
          onChange={(e) => onCheckedChange(e.target.checked)}
          {...rest}
        />
        <span className={hideLabel ? 'visually-hidden' : undefined}>
          <span>{label}</span>
          {description ? <span id={descId} className={s.hint}>{description}</span> : null}
        </span>
      </label>
      {error ? <p id={errId} className={s.error}><Icon name="alert" size={14} strokeWidth={2} /><span>{error}</span></p> : null}
    </div>
  );
}

/* ------------------------------------------------------------- RadioCards */

export interface RadioCardOption { value: string; title: ReactNode; description?: ReactNode; disabled?: boolean }
export interface RadioCardsProps {
  legend: ReactNode;
  name: string;
  value: string;
  onValueChange: (value: string) => void;
  options: RadioCardOption[];
  error?: string | null;
  hint?: ReactNode;
  className?: string;
}

/** Radio cards (role picker: name + what they can do). Native radios: arrow keys work. */
export function RadioCards({ legend, name, value, onValueChange, options, error, hint, className }: RadioCardsProps) {
  const auto = useId().replace(/:/g, '');
  const errId = error ? `${auto}-e` : undefined;
  const hintId = hint ? `${auto}-h` : undefined;
  return (
    <div className={cx(s.field, className)}>
      <fieldset className={s.radioCards} aria-describedby={[errId, hintId].filter(Boolean).join(' ') || undefined}>
        <legend className={s.label}>{legend}</legend>
        {options.map((o) => (
          <label key={o.value} className={s.radioCard}>
            <input
              type="radio"
              className={cx(s.box, s.radio)}
              name={name}
              value={o.value}
              checked={value === o.value}
              disabled={o.disabled}
              aria-invalid={error ? true : undefined}
              onChange={() => onValueChange(o.value)}
            />
            <span className={s.radioCardText}>
              <span className={s.radioCardTitle}>{o.title}</span>
              {o.description ? <span className={s.radioCardDesc}>{o.description}</span> : null}
            </span>
          </label>
        ))}
      </fieldset>
      {error ? <p id={errId} className={s.error}><Icon name="alert" size={14} strokeWidth={2} /><span>{error}</span></p> : null}
      {hint ? <p id={hintId} className={s.hint}>{hint}</p> : null}
    </div>
  );
}

/* ------------------------------------------------------------- ColorInput */

export const HEX_RE = /^#[0-9a-fA-F]{6}$/;
export interface ColorInputProps {
  label: ReactNode;
  /** "#66B846" */
  value: string;
  onValueChange: (hex: string) => void;
  hint?: ReactNode;
  /** External error (e.g. from server). The invalid-hex error is built in. */
  error?: string | null;
  disabled?: boolean;
}

/** Native colour swatch + hex text kept in sync; invalid hex shows an error and keeps the old colour. */
export function ColorInput({ label, value, onValueChange, hint, error, disabled }: ColorInputProps) {
  const [text, setText] = useState(value.toUpperCase());
  const [bad, setBad] = useState(false);
  useEffect(() => { setText(value.toUpperCase()); setBad(false); }, [value]);
  const commit = (t: string) => {
    let v = t.trim();
    if (v && !v.startsWith('#')) v = '#' + v;
    if (HEX_RE.test(v)) { setBad(false); if (v.toUpperCase() !== value.toUpperCase()) onValueChange(v.toUpperCase()); }
    else setBad(true);
  };
  return (
    <Field label={label} hint={hint} error={bad ? 'Enter a colour like #66B846' : error}>
      {(p) => (
        <div className={s.colorRow}>
          <input
            type="color"
            className={s.swatch}
            value={HEX_RE.test(value) ? value : '#000000'}
            disabled={disabled}
            aria-label="Pick a colour"
            onChange={(e) => onValueChange(e.target.value.toUpperCase())}
          />
          <input
            {...p}
            type="text"
            className={cx(s.control, s.hexInput)}
            value={text}
            disabled={disabled}
            maxLength={7}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => { setText(e.target.value); if (HEX_RE.test(e.target.value.trim())) commit(e.target.value); }}
            onBlur={() => commit(text)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(text); } }}
          />
        </div>
      )}
    </Field>
  );
}

/* ------------------------------------------------------------- LogoUpload */

export interface LogoUploadProps {
  label?: ReactNode;
  /** data URL or image URL; null = iinovon logo. */
  value: string | null;
  onValueChange: (dataUrl: string | null) => void;
  /** Max bytes (server limit 512 KB). */
  maxBytes?: number;
  hint?: ReactNode;
  error?: string | null;
}

/** PNG / SVG / JPG → data URL with preview and "Use iinovon logo" reset. */
export function LogoUpload({ label = 'Logo', value, onValueChange, maxBytes = 512 * 1024, hint = 'PNG, SVG or JPG, up to 512 KB.', error }: LogoUploadProps) {
  const [localErr, setLocalErr] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|svg\+xml|jpeg)$/.test(file.type)) { setLocalErr('Choose a PNG, SVG or JPG file'); return; }
    if (file.size > maxBytes) { setLocalErr(`That file is too big. Use one under ${Math.round(maxBytes / 1024)} KB`); return; }
    const r = new FileReader();
    r.onload = () => { setLocalErr(null); onValueChange(String(r.result)); };
    r.onerror = () => setLocalErr('We couldn’t read that file. Try another one');
    r.readAsDataURL(file);
  };
  return (
    <Field label={label} hint={hint} error={localErr || error}>
      {(p) => (
        <div className={s.logoUpload}>
          <div className={s.logoPreview} aria-live="polite">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {value ? <img src={value} alt="Logo preview" /> : <Logo width={110} label="iinovon logo (default)" />}
          </div>
          <input
            ref={inputRef}
            {...p}
            type="file"
            accept="image/png,image/svg+xml,image/jpeg"
            className={s.fileInput}
            onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }}
          />
          <div className="row">
            <Button icon="upload" onClick={() => inputRef.current?.click()}>Upload logo</Button>
            {value ? <Button variant="text" onClick={() => { setLocalErr(null); onValueChange(null); }}>Use iinovon logo</Button> : null}
          </div>
        </div>
      )}
    </Field>
  );
}

/* ------------------------------------------------------------ SearchInput */

export interface SearchInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'size'> {
  value: string;
  onValueChange: (v: string) => void;
  /** Accessible name; the placeholder says what it searches ("Name or email"). */
  label?: string;
  className?: string;
}

/** Search field with leading magnifier. Debounce in the caller (useList does it). */
export function SearchInput({ value, onValueChange, label = 'Search', placeholder, className, ...rest }: SearchInputProps) {
  return (
    <label className={cx(s.search, className)}>
      <Icon name="search" size={18} />
      <span className="visually-hidden">{label}</span>
      <input
        type="search"
        autoComplete="off"
        className={s.control}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        {...rest}
      />
    </label>
  );
}

/* -------------------------------------------------------------- Segmented */

export interface SegmentedProps<V extends string> {
  label: string;
  value: V;
  onValueChange: (v: V) => void;
  options: Array<{ value: V; label: string }>;
}

/** Small radio group shown as joined buttons ("7 days · 30 days · 90 days"). */
export function Segmented<V extends string>({ label, value, onValueChange, options }: SegmentedProps<V>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const idx = options.findIndex((o) => o.value === value);
  const move = (d: number) => {
    const n = (idx + d + options.length) % options.length;
    onValueChange(options[n].value);
    refs.current[n]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className={s.segmented}>
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => { refs.current[i] = el; }}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value || (idx < 0 && i === 0) ? 0 : -1}
          className={s.segment}
          onClick={() => onValueChange(o.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); move(1); }
            if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
