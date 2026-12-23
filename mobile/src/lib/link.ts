import { currentUser } from './api';

/** The open live link, for small signs such as "typing" and "read". */
const link: { socket: WebSocket | null } = { socket: null };
export const setLink = (socket: WebSocket | null) => {
  link.socket = socket;
};
/** False if there is no live link at the moment. */
export function signal(message: object) {
  if (link.socket?.readyState !== 1) return false;
  link.socket.send(JSON.stringify(message));
  return true;
}

/** Where this person's conversations are. */
export const inbox = () => (currentUser()?.role === 'driver' ? '/messages' : '/inbox') as '/messages' | '/inbox';
