import { useId } from 'react';
import { jsonFieldError } from '@/utils/graph';

const base =
  'block w-full rounded-lg border bg-white px-3 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 dark:bg-stone-900 dark:text-stone-100';
const ok = 'border-stone-200 focus:border-brand-500 focus:ring-brand-500/20 dark:border-stone-700';
const bad = 'border-amber-400 focus:border-amber-500 focus:ring-amber-500/20';

/** Renders one config field from a node's configSchema. */
export default function FieldRenderer({ field, value, onChange, missing }) {
  const id = useId();
  const jsonError = field.type === 'json' ? jsonFieldError(value) : null;
  const invalid = missing || Boolean(jsonError);
  const cls = `${base} ${invalid ? bad : ok}`;
  const v = value ?? '';

  let control;
  switch (field.type) {
    case 'textarea':
    case 'json':
      control = (
        <textarea
          id={id}
          rows={field.type === 'json' ? 4 : 4}
          value={v}
          placeholder={field.placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={`${cls} py-2 ${field.type === 'json' ? 'font-mono text-xs' : ''}`}
          spellCheck={field.type !== 'json'}
        />
      );
      break;
    case 'number':
      control = (
        <input
          id={id}
          type="number"
          value={v}
          placeholder={field.placeholder}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
          className={`${cls} h-9`}
        />
      );
      break;
    case 'select':
      control = (
        <select id={id} value={v} onChange={(e) => onChange(e.target.value)} className={`${cls} h-9`}>
          {!field.required && <option value="">—</option>}
          {field.required && v === '' && <option value="">Select…</option>}
          {field.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
      break;
    case 'boolean':
      control = (
        <input id={id} type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 rounded border-stone-300 text-brand-700" />
      );
      break;
    default:
      control = (
        <input
          id={id}
          type="text"
          inputMode={field.type === 'email' ? 'email' : undefined}
          value={v}
          placeholder={field.placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={`${cls} h-9 ${field.type === 'cron' ? 'font-mono' : ''}`}
        />
      );
  }

  return (
    <div>
      <label htmlFor={id} className="mb-1 flex items-center gap-1 text-xs font-medium text-stone-700 dark:text-stone-300">
        {field.label}
        {field.required && <span className="text-red-500" aria-label="required">*</span>}
      </label>
      {control}
      {jsonError && <p className="mt-1 text-xs text-amber-600">{jsonError}</p>}
      {!jsonError && missing && <p className="mt-1 text-xs text-amber-600">Required</p>}
      {field.type === 'cron' && !missing && <p className="mt-1 text-[11px] text-stone-500">minute hour day month weekday</p>}
    </div>
  );
}
