import { io } from 'socket.io-client';
import { getToken, refresh } from './api';

/** One connection for the whole visit; anonymous until you sign in. */
export const socket = io({
  auth: (send) => send({ token: getToken() }),
  transports: ['websocket', 'polling'],
});

socket.on('auth:expired', async () => {
  if (await refresh()) reconnect();
});

/** The token travels in the handshake, so signing in or out needs a new one. */
export const reconnect = () => void socket.disconnect().connect();
