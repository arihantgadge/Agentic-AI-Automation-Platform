import { io } from 'socket.io-client';

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:5000';

let socket = null;
let currentToken = null;

/** One shared, JWT-authenticated connection per browser tab. */
export function getSocket(token) {
  if (typeof window === 'undefined' || !token) return null;
  if (socket && currentToken === token) return socket;
  if (socket) socket.disconnect();
  currentToken = token;
  socket = io(SOCKET_URL, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });
  return socket;
}

export function disconnectSocket() {
  if (socket) socket.disconnect();
  socket = null;
  currentToken = null;
}

export const AGENT_EVENTS = ['planner', 'execution', 'validation', 'recovery', 'monitoring'].map((a) => `agent:${a}`);
