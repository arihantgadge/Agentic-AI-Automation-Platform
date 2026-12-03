import { useEffect, useState } from 'react';
import Link from 'next/link';
import Logo from '@/components/Logo/Logo';

const LINKS = [
  { href: '#how-it-works', label: 'How it works' },
  { href: '#agents', label: 'Agents' },
  { href: '#faq', label: 'FAQ' },
];

/** Floating, content-sized nav with a translucent blurred surface and a full-height mobile menu. */
export default function LandingNav() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <>
      <header className="fixed inset-x-0 top-4 z-50 flex justify-center px-4">
        <nav
          aria-label="Main"
          className="flex w-full max-w-3xl items-center gap-2 rounded-2xl border border-white/60 bg-white/70 py-2 pl-4 pr-2 shadow-card backdrop-blur-md"
        >
          <Link href="/" aria-label="Agentflow home" className="mr-auto rounded-lg">
            <Logo tone="light" />
          </Link>
          <ul className="hidden items-center gap-1 md:flex">
            {LINKS.map((l) => (
              <li key={l.href}>
                <a href={l.href} className="title-4 rounded-lg px-3 py-2 text-stone-600 transition duration-300 ease-out hover:bg-stone-900/5 hover:text-stone-900">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
          <Link href="/login" className="button-sm hidden rounded-lg px-3 py-2 text-stone-700 transition duration-300 ease-out hover:bg-stone-900/5 sm:block">
            Log in
          </Link>
          <Link
            href="/register"
            className="button-sm hidden rounded-lg bg-stone-900 px-3 py-2 text-white shadow-sm transition duration-300 ease-out hover:bg-stone-800 active:scale-[0.98] sm:block"
          >
            Start free
          </Link>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? 'Close menu' : 'Open menu'}
            className="relative h-10 w-10 rounded-lg transition duration-300 ease-out hover:bg-stone-900/5 md:hidden"
          >
            {/* Two lines that rotate into an X. */}
            <span
              className={`absolute left-3 right-3 top-1/2 h-0.5 rounded-full bg-stone-900 transition-transform duration-500 ease-out ${open ? 'rotate-45' : '-translate-y-1'}`}
            />
            <span
              className={`absolute left-3 right-3 top-1/2 h-0.5 rounded-full bg-stone-900 transition-transform duration-500 ease-out ${open ? '-rotate-45' : 'translate-y-1'}`}
            />
          </button>
        </nav>
      </header>

      <div
        id="mobile-menu"
        className={`fixed inset-0 z-40 bg-page/95 px-6 pt-24 backdrop-blur-xl transition-opacity duration-300 ease-out md:hidden ${
          open ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        aria-hidden={!open}
      >
        <ul className="space-y-2">
          {[...LINKS, { href: '/login', label: 'Log in' }, { href: '/register', label: 'Start free' }].map((l, i) => (
            <li
              key={l.href}
              className="transition duration-500 ease-out"
              style={{
                opacity: open ? 1 : 0,
                transform: open ? 'none' : 'translateY(24px)',
                transitionDelay: open ? `${Math.min(i * 60, 340)}ms` : '0ms',
              }}
            >
              <Link href={l.href} onClick={() => setOpen(false)} className="heading-5 block py-3 text-stone-900" tabIndex={open ? 0 : -1}>
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
