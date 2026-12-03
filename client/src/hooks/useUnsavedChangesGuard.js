import { useEffect, useRef } from 'react';
import { useRouter } from 'next/router';

const LEAVE_MESSAGE = 'You have unsaved changes. Leave without saving?';

/** Blocks in-app navigation and tab close while `dirty` is true. */
export function useUnsavedChangesGuard(dirty) {
  const router = useRouter();
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const onRouteChangeStart = (url) => {
      if (!dirtyRef.current || url === router.asPath) return;
      // eslint-disable-next-line no-alert
      if (!window.confirm(LEAVE_MESSAGE)) {
        router.events.emit('routeChangeError');
        // Aborting a Next.js route change requires throwing.
        throw 'Route change aborted: unsaved changes'; // eslint-disable-line no-throw-literal
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    router.events.on('routeChangeStart', onRouteChangeStart);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      router.events.off('routeChangeStart', onRouteChangeStart);
    };
  }, [router]);
}
