import Head from 'next/head';
import Link from 'next/link';
import Logo from '@/components/Logo/Logo';

export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <>
      <Head>
        <title>{`${title} · Agentflow`}</title>
      </Head>
      <main className="flex min-h-screen items-center justify-center bg-page px-4 py-12 dark:bg-[#131209]">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-8 flex justify-center" aria-label="Agentflow home">
            <Logo size="h-9 w-9" />
          </Link>
          <div className="rounded-2xl border border-peach bg-white p-6 shadow-card dark:border-stone-800 dark:bg-stone-900 sm:p-8">
            <h1 className="heading-6">{title}</h1>
            <p className="body-6 mt-1 text-stone-500">{subtitle}</p>
            <div className="mt-6">{children}</div>
          </div>
          <p className="body-6 mt-6 text-center text-stone-500">{footer}</p>
        </div>
      </main>
    </>
  );
}
