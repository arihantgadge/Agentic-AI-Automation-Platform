import { MagicWandIcon, SparkleIcon } from '@phosphor-icons/react';
import Button from '@/components/ui/Button';

const MAX = 2000;

export const EXAMPLE_PROMPTS = [
  'Send an email to me@example.com',
  'When a new invoice email arrives, extract the amount and append it to my Invoices sheet, then post a summary to #finance on Slack',
  'Every weekday at 9am summarize https://example.com/news and email the summary to me@example.com',
  'When a new Slack message is posted in #support, classify it as urgent or normal',
  'Post "Deploy finished" to #releases on Slack',
];

/** Prompt box + example chips for the AI builder. */
export default function PromptInputPanel({ prompt, onChange, onGenerate, loading, hasResult }) {
  const tooShort = prompt.trim().length < 3;

  const onKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !tooShort && !loading) {
      e.preventDefault();
      onGenerate();
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="automation-prompt" className="flex items-center gap-2 text-sm font-semibold">
          <SparkleIcon className="h-4 w-4 text-brand-700" /> Describe your automation
        </label>
        <p className="mt-0.5 text-xs text-stone-500">Plain English. Mention tools, emails, #channels and when it should run.</p>
      </div>

      <div className="relative">
        <textarea
          id="automation-prompt"
          rows={5}
          maxLength={MAX}
          value={prompt}
          disabled={loading}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="When a new invoice email arrives, extract the amount and add it to my sheet…"
          className="block w-full resize-none rounded-xl border border-stone-200 bg-white px-3 py-2.5 text-sm placeholder:text-stone-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:opacity-60 dark:border-stone-700 dark:bg-stone-900"
        />
        <span className="pointer-events-none absolute bottom-2 right-3 text-[11px] text-stone-400">
          {prompt.length}/{MAX}
        </span>
      </div>

      <Button className="w-full" onClick={onGenerate} loading={loading} disabled={tooShort}>
        {!loading && <MagicWandIcon className="h-4 w-4" />}
        {loading ? 'Generating…' : hasResult ? 'Regenerate' : 'Generate workflow'}
      </Button>
      <p className="text-center text-[11px] text-stone-400">Ctrl + Enter to generate</p>

      <div>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-stone-400">Try an example</p>
        <div className="flex flex-col gap-1.5">
          {EXAMPLE_PROMPTS.map((ex) => (
            <button
              key={ex}
              type="button"
              disabled={loading}
              onClick={() => onChange(ex)}
              className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-left text-xs text-stone-600 hover:border-brand-300 hover:bg-brand-50 disabled:opacity-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-brand-500/10"
            >
              {ex}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
