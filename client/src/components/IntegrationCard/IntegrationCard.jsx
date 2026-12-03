import { useState } from 'react';
import { ArrowsClockwiseIcon, CheckCircleIcon, DiscordLogoIcon, EnvelopeSimpleIcon, LinkIcon, PlugsConnectedIcon, PlugsIcon, SlackLogoIcon, TableIcon, WarningIcon } from '@phosphor-icons/react';
import Button from '@/components/ui/Button';
import { timeAgo } from '@/utils/format';

const META = {
  gmail: { icon: EnvelopeSimpleIcon, color: 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300', description: 'Send email and read your inbox.' },
  'google-sheets': { icon: TableIcon, color: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300', description: 'Append rows and read ranges.' },
  slack: { icon: SlackLogoIcon, color: 'bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300', description: 'Post messages to channels.' },
  discord: { icon: DiscordLogoIcon, color: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300', description: 'Post bot messages to a server.' },
};

const STATUS = {
  connected: { label: 'Connected', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' },
  expired: { label: 'Expired', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' },
  error: { label: 'Error', cls: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300' },
  disconnected: { label: 'Not connected', cls: 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300' },
};

/** One provider: status, account, actions (connect / reconnect / test / enable / disconnect). */
export default function IntegrationCard({ integration, busy, onConnect, onTest, onToggle, onDisconnect }) {
  const [showScopes, setShowScopes] = useState(false);
  const meta = META[integration.provider] || { icon: PlugsConnectedIcon, color: 'bg-stone-100', description: '' };
  const Icon = meta.icon;
  const status = STATUS[integration.status] || STATUS.disconnected;
  const isLinked = integration.status !== 'disconnected';
  const needsReconnect = integration.status === 'expired' || integration.status === 'error';

  return (
    <article className="flex flex-col rounded-2xl border border-peach bg-white shadow-card p-5 dark:border-stone-800 dark:bg-stone-900">
      <div className="flex items-start gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${meta.color}`}>
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">{integration.label}</h3>
          <p className="text-xs text-stone-500">{meta.description}</p>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${status.cls}`}>{status.label}</span>
      </div>

      <div className="mt-4 flex-1 space-y-2 text-sm">
        {integration.accountLabel && (
          <p className="flex items-center gap-1.5 text-stone-700 dark:text-stone-300">
            <LinkIcon className="h-3.5 w-3.5 text-stone-400" /> {integration.accountLabel}
          </p>
        )}
        {isLinked && integration.lastCheckedAt && <p className="text-xs text-stone-500">Last checked {timeAgo(integration.lastCheckedAt)}</p>}
        {integration.connected && !integration.enabled && (
          <p className="text-xs text-amber-700 dark:text-amber-400">Disabled: workflow steps using {integration.label} will fail until you enable it.</p>
        )}
        {integration.lastError && (
          <p className="flex gap-1.5 rounded-lg bg-red-50 p-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300">
            <WarningIcon className="mt-px h-3.5 w-3.5 shrink-0" /> {integration.lastError}
          </p>
        )}
        {!integration.configured && (
          <div className="rounded-lg bg-stone-50 p-2.5 text-xs text-stone-600 dark:bg-stone-800/60 dark:text-stone-300">
            <p className="font-medium">Not set up on the server</p>
            <p className="mt-1">
              Add {integration.requiredEnv.map((v, i) => (
                <span key={v}>
                  <code className="rounded bg-white px-1 font-mono text-[11px] dark:bg-stone-900">{v}</code>
                  {i < integration.requiredEnv.length - 1 ? ', ' : ''}
                </span>
              ))}{' '}
              to <code className="font-mono text-[11px]">server/.env</code> and restart the API.
            </p>
          </div>
        )}
        {integration.scopes.length > 0 && (
          <div>
            <button type="button" onClick={() => setShowScopes((s) => !s)} className="text-xs text-stone-500 hover:text-stone-700" aria-expanded={showScopes}>
              {showScopes ? 'Hide' : 'Show'} {integration.scopes.length} permission{integration.scopes.length > 1 ? 's' : ''}
            </button>
            {showScopes && (
              <ul className="mt-1 space-y-0.5">
                {integration.scopes.map((s) => (
                  <li key={s} className="truncate font-mono text-[11px] text-stone-500" title={s}>{s}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-4 dark:border-stone-800">
        {!integration.connected && (
          <Button size="sm" onClick={onConnect} loading={busy === 'connect'} disabled={!integration.configured} title={integration.configured ? undefined : 'Configure the server first'}>
            {busy !== 'connect' && (needsReconnect ? <ArrowsClockwiseIcon className="h-4 w-4" /> : <PlugsConnectedIcon className="h-4 w-4" />)}
            {needsReconnect ? 'Reconnect' : 'Connect'}
          </Button>
        )}
        {integration.connected && (
          <>
            <Button variant="secondary" size="sm" onClick={onTest} loading={busy === 'test'}>
              {busy !== 'test' && <CheckCircleIcon className="h-4 w-4" />} Test
            </Button>
            <Button variant="ghost" size="sm" onClick={onConnect} loading={busy === 'connect'} disabled={!integration.configured}>
              {busy !== 'connect' && <ArrowsClockwiseIcon className="h-4 w-4" />} Reconnect
            </Button>
          </>
        )}
        {isLinked && (
          <div className="ml-auto flex items-center gap-2">
            {integration.connected && (
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300">
                <input
                  type="checkbox"
                  role="switch"
                  checked={integration.enabled}
                  disabled={busy === 'toggle'}
                  onChange={(e) => onToggle(e.target.checked)}
                  className="h-4 w-4 rounded border-stone-300 text-brand-700"
                />
                Enabled
              </label>
            )}
            <button
              type="button"
              onClick={onDisconnect}
              className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10"
              aria-label={`Disconnect ${integration.label}`}
              title="Disconnect"
            >
              <PlugsIcon className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
