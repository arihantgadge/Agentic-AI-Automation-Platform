import { useEffect, useState } from 'react';
import { useAuthStore } from '@/store/authStore';
import { disconnectSocket, getSocket } from '@/services/socket';

/** The shared Socket.IO connection for the logged-in user, plus its connection state. */
export function useSocket() {
  const token = useAuthStore((s) => s.token);
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!token) {
      disconnectSocket();
      setSocket(null);
      setConnected(false);
      return undefined;
    }
    const s = getSocket(token);
    setSocket(s);
    setConnected(s.connected);
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('connect_error', onDisconnect);
    return () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off('connect_error', onDisconnect);
    };
  }, [token]);

  return { socket, connected };
}
