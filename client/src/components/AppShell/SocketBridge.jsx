import { useEffect } from 'react';
import { useSocket } from '@/hooks/useSocket';
import { useNotificationStore } from '@/store/notificationStore';
import { toast } from '@/store/uiStore';

/** Loads notifications once and pushes live `notification:new` events into the store + a toast. */
export default function SocketBridge() {
  const { socket } = useSocket();
  const { load, add, loaded } = useNotificationStore();

  useEffect(() => {
    if (!loaded) load();
  }, [loaded, load]);

  useEffect(() => {
    if (!socket) return undefined;
    const onNotification = (n) => {
      add(n);
      const msg = n.title;
      if (n.type === 'execution.completed') toast.success(msg);
      else if (n.type === 'execution.failed' || n.type === 'execution.escalated' || n.type === 'integration.expired') toast.error(msg);
      else toast.info(msg);
    };
    // Reload after reconnecting in case something arrived while offline.
    const onReconnect = () => load();
    socket.on('notification:new', onNotification);
    socket.io.on('reconnect', onReconnect);
    return () => {
      socket.off('notification:new', onNotification);
      socket.io.off('reconnect', onReconnect);
    };
  }, [socket, add, load]);

  return null;
}
