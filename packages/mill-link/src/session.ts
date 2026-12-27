import type { LinkSettings } from '@metal-made/catalog';
import { MillError } from '@metal-made/connections';
import rules from './rules.json';

/** A connection that carries text both ways. The app brings it, because it differs between browsers and desktops. */
export interface Socket {
  send(text: string): void;
  onText(received: (text: string) => void): void;
  onClose(closed: () => void): void;
  close(): void;
}
/** Fails when nothing answers within the time, in milliseconds. */
export type OpenSocket = (host: string, port: number, path: string, within: number) => Promise<Socket>;
/** Timers, which also differ between platforms. */
export type Later = (action: () => void, after: number) => () => void;

interface Reply {
  code: string;
  data: unknown;
}
const OK = '?OK';
const NOT_READY = '?LinuxCNC is not running';

/** One logged-in connection. It matches every answer to its question. */
export class Session {
  private waiting = new Map<string, (reply: Reply | null) => void>();
  private asked = 0;
  closed = false;

  private constructor(
    private readonly socket: Socket,
    private readonly later: Later,
  ) {
    socket.onText((text) => {
      let reply: (Reply & { id?: unknown }) | null = null;
      try {
        reply = JSON.parse(text) as Reply & { id?: unknown };
      } catch {
        return;
      }
      this.waiting.get(String(reply?.id))?.(reply);
    });
    socket.onClose(() => this.end());
  }

  /** Tries each host in turn, because the mill's address depends on the computer it is plugged into. */
  static async open(hosts: string[], link: LinkSettings, openSocket: OpenSocket, later: Later): Promise<Session> {
    for (const host of hosts) {
      let socket: Socket;
      try {
        socket = await openSocket(host, link.port, link.path, rules.connectWithin);
      } catch {
        continue;
      }
      const session = new Session(socket, later);
      const { code } = await session.ask({ ...link.login });
      if (code === OK) return session;
      session.end();
      throw new MillError('login');
    }
    throw new MillError('offline');
  }

  /** A value of the mill's state, or null when this mill doesn't have it. */
  async get(name: string, index?: number): Promise<unknown> {
    const { code, data } = await this.ask({ command: 'get', name, ...(index !== undefined && { index }) });
    if (code === NOT_READY) throw new MillError('starting');
    return code === OK ? data : null;
  }

  async put(name: string, ...values: (string | number | boolean)[]): Promise<unknown> {
    const { code, data } = await this.ask({ command: 'put', name, ...Object.fromEntries(values.entries()) });
    if (code !== OK) throw new MillError('refused', code.replace(/^\?/, ''));
    return data;
  }

  end(): void {
    if (this.closed) return;
    this.closed = true;
    this.socket.close();
    for (const answer of [...this.waiting.values()]) answer(null);
  }

  private ask(message: object): Promise<Reply> {
    if (this.closed) return Promise.reject(new MillError('offline'));
    const id = `q${++this.asked}`;
    return new Promise((resolve, reject) => {
      const stop = this.later(() => this.end(), rules.answerWithin);
      this.waiting.set(id, (reply) => {
        this.waiting.delete(id);
        stop();
        if (reply) resolve(reply);
        else reject(new MillError('offline'));
      });
      this.socket.send(JSON.stringify({ ...message, id }));
    });
  }
}
