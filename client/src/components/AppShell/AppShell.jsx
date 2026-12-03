import Head from 'next/head';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import NotificationsDrawer from './NotificationsDrawer';
import SocketBridge from './SocketBridge';

/** `fullBleed` drops the centered max-width container (used by the canvas editor). */
export default function AppShell({ title, children, fullBleed = false }) {
  return (
    <>
      <Head>
        <title>{title ? `${title} · Agentflow` : 'Agentflow'}</title>
      </Head>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:shadow-card"
      >
        Skip to content
      </a>
      <SocketBridge />
      <NotificationsDrawer />
      <div className="min-h-screen bg-page dark:bg-[#131209]">
        <Sidebar />
        <div className="lg:pl-64">
          <Topbar title={title} />
          {fullBleed ? (
            <main id="main" className="h-[calc(100vh-4rem)]">
              {children}
            </main>
          ) : (
            <main id="main" className="mx-auto max-w-7xl px-4 pb-12 pt-6 sm:px-6 lg:px-8">
              {children}
            </main>
          )}
        </div>
      </div>
    </>
  );
}
