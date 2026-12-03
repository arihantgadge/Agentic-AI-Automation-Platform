import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { CircleNotchIcon } from '@phosphor-icons/react';
import { useAuthStore, useAuthHydrated } from '@/store/authStore';
import { authApi } from '@/services/authApi';

/**
 * Waits for the persisted session to load, redirects to /login when there is no token,
 * and re-validates the token against /auth/me once per mount.
 */
export default function ProtectedRoute({ children, roles }) {
  const router = useRouter();
  const { token, user, setUser, logout } = useAuthStore();
  const hasHydrated = useAuthHydrated();
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    if (!hasHydrated) return;
    if (!token) {
      router.replace(`/login?next=${encodeURIComponent(router.asPath)}`);
      return;
    }
    let cancelled = false;
    authApi
      .me()
      .then(({ user: fresh }) => {
        if (cancelled) return;
        setUser(fresh);
        setVerified(true);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.response?.status === 401) {
          logout();
        } else {
          // Server unreachable: keep the cached session so the shell still renders.
          setVerified(true);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasHydrated, token]);

  const allowed = !roles || (user && roles.includes(user.role));

  if (!hasHydrated || !token || !verified) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <CircleNotchIcon className="h-6 w-6 animate-spin text-brand-700" aria-label="Loading" />
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center">
        <div>
          <h1 className="text-lg font-semibold">Access denied</h1>
          <p className="mt-1 text-sm text-stone-500">Your role does not have access to this page.</p>
        </div>
      </div>
    );
  }

  return children;
}
