import { useEffect } from 'react';
import Head from 'next/head';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { useUiStore } from '@/store/uiStore';
import Toaster from '@/components/ui/Toast';
import '@xyflow/react/style.css';
import '@/styles/globals.css';

export default function App({ Component, pageProps }) {
  const theme = useUiStore((s) => s.theme);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Expose the font variables on <html> too, so body text and portals use Geist.
  useEffect(() => {
    document.documentElement.classList.add(GeistSans.variable, GeistMono.variable);
  }, []);

  return (
    <div className={`${GeistSans.variable} ${GeistMono.variable} font-sans`}>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#f0f0f0" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <title>Agentflow AI</title>
      </Head>
      <Component {...pageProps} />
      <Toaster />
    </div>
  );
}
