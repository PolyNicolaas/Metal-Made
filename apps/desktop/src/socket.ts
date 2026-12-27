import type { OpenSocket } from '@metal-made/mill-link';

/** A socket from the app itself, not from the page. The mill refuses pages that it didn't serve. */
export const openSocket: OpenSocket = (host, port, path, within) =>
  new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://${host}:${port}${path}`);
    const fail = () => {
      clearTimeout(timer);
      socket.close();
      reject(new Error('no answer'));
    };
    const timer = setTimeout(fail, within);
    socket.onerror = fail;
    socket.onclose = fail;
    socket.onopen = () => {
      clearTimeout(timer);
      let closed = () => {};
      socket.onerror = null;
      socket.onclose = () => closed();
      resolve({
        send: (text) => socket.send(text),
        onText: (received) => (socket.onmessage = ({ data }) => typeof data === 'string' && received(data)),
        onClose: (c) => (closed = c),
        close: () => socket.close(),
      });
    };
  });
