import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { KeyIcon, ShieldCheckIcon, ShieldWarningIcon, SparkleIcon } from '@phosphor-icons/react';
import AppShell from '@/components/AppShell/AppShell';
import ProtectedRoute from '@/components/ProtectedRoute/ProtectedRoute';
import IntegrationCard from '@/components/IntegrationCard/IntegrationCard';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import { ConfirmModal } from '@/components/ui/Modal';
import { integrationApi, OAUTH_ERROR_MESSAGES } from '@/services/integrationApi';
import { getErrorMessage } from '@/services/api';
import { toast } from '@/store/uiStore';

const LABELS = { gmail: 'Gmail', 'google-sheets': 'Google Sheets', slack: 'Slack', discord: 'Discord', google: 'Google' };

function Integrations() {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState({}); // provider -> action
  const [toDisconnect, setToDisconnect] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await integrationApi.list());
      setError('');
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Result of the OAuth redirect: ?connected=gmail or ?error=CODE&provider=gmail
  const handledRedirect = useRef(null);
  useEffect(() => {
    if (!router.isReady) return;
    const { connected, error: oauthError, provider } = router.query;
    if (!connected && !oauthError) return;
    // Handle each redirect once (effects can run twice in development).
    const key = `${connected}|${oauthError}|${provider}`;
    if (handledRedirect.current === key) return;
    handledRedirect.current = key;
    if (connected) toast.success(`${LABELS[connected] || connected} connected`);
    if (oauthError) {
      const msg = OAUTH_ERROR_MESSAGES[oauthError] || `Connection failed (${oauthError})`;
      toast.error(`${LABELS[provider] || 'Integration'}: ${msg}`);
    }
    router.replace('/integrations', undefined, { shallow: true });
    load();
  }, [router.isReady, router.query, router, load]);

  const run = async (provider, action, fn) => {
    setBusy((b) => ({ ...b, [provider]: action }));
    try {
      return await fn();
    } catch (err) {
      toast.error(getErrorMessage(err));
      return null;
    } finally {
      setBusy((b) => ({ ...b, [provider]: null }));
    }
  };

  const connect = (provider) =>
    run(provider, 'connect', async () => {
      const { url } = await integrationApi.startOAuth(provider);
      window.location.assign(url);
    });

  const test = (i) =>
    run(i.provider, 'test', async () => {
      const result = await integrationApi.test(i.provider);
      if (result.ok) toast.success(`${i.label} is working${result.accountLabel ? ` (${result.accountLabel})` : ''}`);
      else toast.error(`${i.label} test failed: ${result.error?.message}`);
      await load();
    });

  const toggle = (i, enabled) =>
    run(i.provider, 'toggle', async () => {
      await integrationApi.setEnabled(i.provider, enabled);
      toast.info(`${i.label} ${enabled ? 'enabled' : 'disabled'}`);
      await load();
    });

  const disconnect = async () => {
    const i = toDisconnect;
    await run(i.provider, 'disconnect', async () => {
      await integrationApi.disconnect(i.provider);
      toast.success(`${i.label} disconnected`);
      await load();
    });
    setToDisconnect(null);
  };

  const card = 'rounded-2xl border border-peach bg-white shadow-card p-5 dark:border-stone-800 dark:bg-stone-900';

  return (
    <AppShell title="Integrations">
      <p className="max-w-2xl text-sm text-stone-600 dark:text-stone-400">
        Connect the tools your workflows act on. Tokens are encrypted at rest and only decrypted when a workflow step runs.
      </p>

      {data && !data.encryptionConfigured && (
        <div role="alert" className="mt-4 flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
          <ShieldWarningIcon className="mt-0.5 h-4 w-4 shrink-0" />
          CREDENTIAL_ENCRYPTION_KEY is missing or invalid on the server, so new connections are blocked. Set a 64-character hex key in server/.env.
        </div>
      )}

      <div className="mt-6">
        {error ? (
          <EmptyState icon={KeyIcon} title="Could not load integrations" message={error} action={<Button variant="secondary" onClick={load}>Try again</Button>} />
        ) : !data ? (
          <div className="grid gap-4 md:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-52 rounded-2xl" />)}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {data.integrations.map((i) => (
              <IntegrationCard
                key={i.provider}
                integration={i}
                busy={busy[i.provider]}
                onConnect={() => connect(i.provider)}
                onTest={() => test(i)}
                onToggle={(enabled) => toggle(i, enabled)}
                onDisconnect={() => setToDisconnect(i)}
              />
            ))}
          </div>
        )}
      </div>

      {data && (
        <section className={`${card} mt-6`}>
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <SparkleIcon className="h-4 w-4 text-brand-700" /> AI providers
          </h3>
          <p className="mt-1 text-xs text-stone-500">Set server-wide in server/.env. Workflow generation and AI steps try OpenRouter first, then Gemini.</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {[
              ['OpenRouter', 'OPENROUTER_API_KEY', data.ai.openrouter],
              ['Google Gemini', 'GEMINI_API_KEY', data.ai.gemini],
            ].map(([name, envVar, on]) => (
              <li key={name} className="flex items-center gap-2 rounded-lg bg-stone-50 px-3 py-2 text-sm dark:bg-stone-800/60">
                {on ? <ShieldCheckIcon className="h-4 w-4 text-emerald-600" /> : <KeyIcon className="h-4 w-4 text-stone-400" />}
                <span className="font-medium">{name}</span>
                <span className="ml-auto text-xs text-stone-500">{on ? 'Configured' : <>Set <code className="font-mono">{envVar}</code></>}</span>
              </li>
            ))}
          </ul>
          {!data.ai.openrouter && !data.ai.gemini && (
            <p className="mt-2 text-xs text-stone-500">Without a key, generation uses the rule-based builder and AI steps use an offline stand-in.</p>
          )}
        </section>
      )}

      <ConfirmModal
        open={Boolean(toDisconnect)}
        title={`Disconnect ${toDisconnect?.label}?`}
        message={`Stored tokens are deleted and access is revoked. Workflow steps that use ${toDisconnect?.label} will fail until you connect again.`}
        confirmLabel="Disconnect"
        danger
        loading={busy[toDisconnect?.provider] === 'disconnect'}
        onConfirm={disconnect}
        onClose={() => setToDisconnect(null)}
      />
    </AppShell>
  );
}

export default function IntegrationsPage() {
  return (
    <ProtectedRoute>
      <Integrations />
    </ProtectedRoute>
  );
}
