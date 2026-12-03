import { useEffect, useRef } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowRightIcon, CaretDownIcon } from '@phosphor-icons/react';
import LandingNav from '@/components/landing/LandingNav';
import HeroTriptych from '@/components/landing/HeroTriptych';
import TaglineReveal from '@/components/landing/TaglineReveal';
import Logo from '@/components/Logo/Logo';
import { useAuthStore, useAuthHydrated } from '@/store/authStore';
import { useReveal } from '@/hooks/useReveal';

const PROOF = ['20 node types', 'Gmail, Slack, Discord, Sheets', '5 cooperating agents', 'Runs with no API key'];

const BENEFITS = [
  {
    n: '01',
    title: 'From sentence to workflow in seconds',
    text: 'Write what should happen. OpenRouter or Gemini drafts the graph, and a rule based builder covers you when no AI key is set.',
  },
  {
    n: '02',
    title: 'Failures that handle themselves',
    text: 'Rate limits and timeouts retry after 1, 2 and 4 seconds. Expired logins and missing fields escalate at once, with a clear reason.',
  },
  {
    n: '03',
    title: 'Every decision on the record',
    text: 'Each run keeps a timeline of what the planner chose, what validation caught and why recovery retried. Nothing happens silently.',
  },
  {
    n: '04',
    title: 'Connections you can trust',
    text: 'OAuth for Gmail, Sheets, Slack and Discord. Tokens are encrypted at rest and refreshed before they expire.',
  },
];

const STEPS = [
  { n: '1', title: 'Connect your tools', text: 'Sign in to Gmail, Google Sheets, Slack or Discord once. Agentflow stores the tokens encrypted.' },
  { n: '2', title: 'Describe the automation', text: 'Type it in plain English or drag nodes onto the canvas. Edit any step before you save.' },
  { n: '3', title: 'Run it and watch', text: 'Press Run or set a schedule. Every agent step streams to a live timeline as it happens.' },
];

const AGENTS = [
  { key: 'planner', name: 'Planner', does: 'Orders the steps from the trigger and scores how likely the run is to succeed.', event: 'plan.created · 6 steps · confidence 92%' },
  { key: 'validation', name: 'Validation', does: 'Checks every input before a step runs and every output after it.', event: 'validation.failed · missing spreadsheetId' },
  { key: 'execution', name: 'Execution', does: 'Runs each step against your connected tools or an AI model.', event: 'node.completed · Send email · 412 ms' },
  { key: 'recovery', name: 'Recovery', does: 'Retries what is temporary and escalates what needs a person.', event: 'recovery.retry · RATE_LIMIT · next in 2s' },
  { key: 'monitoring', name: 'Monitoring', does: 'Streams every event to your timeline and sends a notification when a run ends.', event: 'execution.completed · 3 steps ran' },
];

const AGENT_DOT = {
  planner: 'bg-violet-500',
  validation: 'bg-amber-500',
  execution: 'bg-sky-500',
  recovery: 'bg-red-500',
  monitoring: 'bg-emerald-500',
};

const FAQ = [
  {
    q: 'Do I need an OpenAI, OpenRouter or Gemini key?',
    a: 'No. Without a key, a rule based builder turns your prompt into a workflow and AI steps use a clearly labelled offline stand in. Add OPENROUTER_API_KEY or GEMINI_API_KEY to use a real model.',
  },
  {
    q: 'Which apps can it connect to?',
    a: 'Gmail, Google Sheets, Slack and Discord today, plus an HTTP request step that can call any public API.',
  },
  {
    q: 'What happens when a step fails?',
    a: 'The recovery agent classifies the error. Rate limits and temporary outages retry up to three times with growing waits. Expired logins, missing fields and permission errors stop the run and notify you with the reason.',
  },
  {
    q: 'Can I change a workflow the AI generated?',
    a: 'Yes. Generated workflows open on the same canvas as hand built ones. Move, delete or configure any node, then save a new version.',
  },
  {
    q: 'Can workflows run on a schedule?',
    a: 'Yes. Use a schedule trigger with a cron expression and a timezone, set the workflow to active, and it runs on time.',
  },
  {
    q: 'How are my credentials stored?',
    a: 'OAuth tokens are encrypted with AES 256 GCM before they reach the database and are only decrypted inside the server when a step runs. They are never returned to the browser or written to logs.',
  },
  {
    q: 'Can I pause or stop a run?',
    a: 'Yes. Pause stops before the next step and Resume continues without repeating finished steps. Cancel ends the run, and Retry starts it again from the same version.',
  },
  {
    q: 'How is this different from n8n?',
    a: 'n8n has far more integrations. Agentflow focuses on what happens after you press Run: a planner, validation before and after every step, automatic recovery, and a timeline that explains each decision.',
  },
];

function PrimaryCta({ className = '' }) {
  return (
    <Link
      href="/register"
      className={`button-md inline-flex items-center gap-2 rounded-xl bg-stone-900 px-6 py-3 text-white shadow-lift transition duration-300 ease-out hover:-translate-y-0.5 hover:bg-stone-800 active:translate-y-0 active:scale-[0.98] ${className}`}
    >
      Start building free <ArrowRightIcon className="h-4 w-4" />
    </Link>
  );
}

export default function Landing() {
  const router = useRouter();
  const token = useAuthStore((s) => s.token);
  const hasHydrated = useAuthHydrated();
  const pageRef = useRef(null);
  useReveal(pageRef);

  useEffect(() => {
    if (hasHydrated && token) router.replace('/dashboard');
  }, [hasHydrated, token, router]);

  return (
    <>
      <Head>
        <title>Agentflow · AI workflow automation that recovers on its own</title>
        <meta
          name="description"
          content="Describe an automation in plain English. Agentflow builds the workflow across Gmail, Slack, Discord and Google Sheets, then runs it with agents that plan, check and recover every step."
        />
        <meta property="og:title" content="Agentflow · AI workflow automation that recovers on its own" />
        <meta property="og:description" content="Plain English to a running workflow, with planner, validation and recovery agents and a live timeline." />
        <meta property="og:type" content="website" />
      </Head>

      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:shadow-card">
        Skip to content
      </a>

      <div ref={pageRef} className="min-h-screen bg-page text-stone-900">
        <LandingNav />

        <main id="main">
          {/* Hero */}
          <section className="px-4 pb-24 pt-40 sm:px-6">
            <div className="mx-auto max-w-[680px] text-center">
              <p className="caption-4 inline-flex items-center gap-2 rounded-full border border-peach bg-white px-3 py-1 text-stone-600 shadow-card">
                <span className="h-1.5 w-1.5 rounded-full bg-brand-500" aria-hidden="true" />
                AI workflow automation
              </p>
              <h1 className="heading-3 text-hero-gradient mt-6 sm:heading-1">
                Automations that
                <br />
                recover on their own.
              </h1>
              <p className="body-3 mx-auto mt-6 max-w-[680px] text-stone-600 sm:text-lg sm:leading-7">
                Describe the work in plain English. Agentflow builds the workflow across Gmail, Slack, Discord and Google
                Sheets, then runs every step through agents that plan, check, retry and explain.
              </p>
              <div className="mt-8 flex flex-col items-center gap-3">
                <PrimaryCta />
                <p className="caption-5 text-stone-500">Free to run locally. No API key needed to start.</p>
              </div>
            </div>

            <ul className="mx-auto mt-12 flex max-w-3xl flex-wrap justify-center gap-x-6 gap-y-2" aria-label="At a glance">
              {PROOF.map((p) => (
                <li key={p} className="caption-4 flex items-center gap-2 text-stone-500">
                  <span className="h-1 w-1 rounded-full bg-stone-400" aria-hidden="true" />
                  {p}
                </li>
              ))}
            </ul>

            <div className="mt-16">
              <HeroTriptych />
            </div>
          </section>

          {/* Tagline reveal */}
          <section className="px-4 py-24 sm:px-6" aria-label="Why Agentflow">
            <TaglineReveal
              lines={['Most automations fail quietly.', 'Agentflow checks every step', 'and tells you what broke and why.']}
            />
          </section>

          {/* Benefits */}
          <section className="px-4 py-24 sm:px-6" aria-labelledby="benefits-heading">
            <div className="mx-auto max-w-5xl">
              <div className="reveal max-w-[680px]">
                <p className="caption-3 uppercase tracking-wider text-brand-700">Why teams switch</p>
                <h2 id="benefits-heading" className="heading-4 mt-3 sm:heading-3">
                  Less babysitting, more automations that just finish.
                </h2>
              </div>
              <div className="mt-12 grid gap-4 sm:grid-cols-2">
                {BENEFITS.map((b) => (
                  <article key={b.n} className="reveal rounded-2xl border border-peach bg-white p-8 shadow-card">
                    <span className="caption-3 font-mono text-brand-700">{b.n}</span>
                    <h3 className="heading-6 mt-4">{b.title}</h3>
                    <p className="body-6 mt-2 text-stone-600">{b.text}</p>
                  </article>
                ))}
              </div>
            </div>
          </section>

          {/* How it works */}
          <section id="how-it-works" className="scroll-mt-24 px-4 py-24 sm:px-6" aria-labelledby="how-heading">
            <div className="mx-auto max-w-5xl">
              <div className="reveal max-w-[680px]">
                <p className="caption-3 uppercase tracking-wider text-brand-700">How it works</p>
                <h2 id="how-heading" className="heading-4 mt-3 sm:heading-3">
                  Three steps from idea to a running workflow.
                </h2>
              </div>
              <ol className="mt-12 grid gap-4 md:grid-cols-3">
                {STEPS.map((st) => (
                  <li key={st.n} className="reveal rounded-2xl border border-peach bg-white p-8 shadow-card">
                    <span className="title-4 flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-brand-800">{st.n}</span>
                    <h3 className="heading-6 mt-6">{st.title}</h3>
                    <p className="body-6 mt-2 text-stone-600">{st.text}</p>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          {/* Agents */}
          <section id="agents" className="scroll-mt-24 px-4 py-24 sm:px-6" aria-labelledby="agents-heading">
            <div className="mx-auto grid max-w-5xl gap-12 lg:grid-cols-[2fr_3fr]">
              <div className="reveal">
                <p className="caption-3 uppercase tracking-wider text-brand-700">Under the hood</p>
                <h2 id="agents-heading" className="heading-4 mt-3 sm:heading-3">
                  Five agents behind every run.
                </h2>
                <p className="body-3 mt-4 text-stone-600">
                  Each one has a single job, and each one writes to the timeline, so you can read back exactly how a run
                  went.
                </p>
              </div>
              <ol className="reveal divide-y divide-stone-100 overflow-hidden rounded-2xl border border-peach bg-white shadow-card">
                {AGENTS.map((ag) => (
                  <li key={ag.key} className="p-6">
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${AGENT_DOT[ag.key]}`} aria-hidden="true" />
                      <h3 className="title-3">{ag.name}</h3>
                    </div>
                    <p className="body-6 mt-1 text-stone-600">{ag.does}</p>
                    <p className="caption-5 mt-3 inline-block rounded-lg bg-stone-50 px-2 py-1 font-mono text-stone-500">{ag.event}</p>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          {/* FAQ */}
          <section id="faq" className="scroll-mt-24 px-4 py-24 sm:px-6" aria-labelledby="faq-heading">
            <div className="mx-auto max-w-3xl">
              <div className="reveal text-center">
                <p className="caption-3 uppercase tracking-wider text-brand-700">FAQ</p>
                <h2 id="faq-heading" className="heading-4 mt-3 sm:heading-3">
                  Questions before you start
                </h2>
              </div>
              <div className="reveal mt-12 divide-y divide-stone-100 overflow-hidden rounded-2xl border border-peach bg-white shadow-card">
                {FAQ.map((f) => (
                  <details key={f.q} className="group">
                    <summary className="title-3 flex cursor-pointer list-none items-center justify-between gap-4 px-6 py-4 transition duration-300 ease-out hover:bg-stone-50 [&::-webkit-details-marker]:hidden">
                      {f.q}
                      <CaretDownIcon className="h-4 w-4 shrink-0 text-stone-400 transition-transform duration-500 ease-out group-open:rotate-180" />
                    </summary>
                    <p className="body-6 px-6 pb-6 text-stone-600">{f.a}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>

          {/* Final CTA */}
          <section className="px-4 pb-24 pt-12 sm:px-6">
            <div className="reveal mx-auto max-w-5xl rounded-3xl border border-peach bg-white px-6 py-16 text-center shadow-lift sm:px-12">
              <h2 className="heading-4 mx-auto max-w-[680px] sm:heading-3">
                Your next automation
                <br />
                is one sentence away.
              </h2>
              <p className="body-3 mx-auto mt-4 max-w-[680px] text-stone-600">
                Describe it, check the graph, press Run. Agentflow handles the retries.
              </p>
              <div className="mt-8 flex flex-col items-center gap-3">
                <PrimaryCta />
                <p className="caption-5 text-stone-500">Free to run locally. No API key needed to start.</p>
              </div>
            </div>
          </section>
        </main>

        <footer className="px-4 pb-12 sm:px-6">
          <div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-6 border-t border-stone-200 pt-8 sm:flex-row sm:items-center">
            <div>
              <Logo tone="light" />
              <p className="caption-5 mt-2 text-stone-500">AI workflow automation with agents that plan, check and recover.</p>
            </div>
            <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
              <a href="#how-it-works" className="body-6 text-stone-600 hover:text-stone-900">How it works</a>
              <a href="#faq" className="body-6 text-stone-600 hover:text-stone-900">FAQ</a>
              <Link href="/login" className="body-6 text-stone-600 hover:text-stone-900">Log in</Link>
              <Link href="/register" className="body-6 text-stone-600 hover:text-stone-900">Create account</Link>
            </nav>
          </div>
        </footer>
      </div>
    </>
  );
}
