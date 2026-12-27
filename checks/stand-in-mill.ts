import type { OpenSocket } from '@metal-made/mill-link';

const FOLDER = '/files/';
interface Message {
  id: string;
  command?: string;
  name?: string;
  index?: number;
  user?: string;
  password?: string;
  [place: number]: string | number | boolean;
}

/** Answers the way the mill's own server does, for as far as its public code shows. It is not the real controller. */
export class StandInMill {
  files = new Map<string, string>();
  /** Every command that could change something, in order. */
  commands: string[] = [];
  opened: string[] = [];
  /** Host that answers; others don't. Null for a mill that is off. */
  host: string | null = 'mill';
  ready = true;
  password = 'default';
  /** Ways to go wrong. */
  fault: 'cut-short' | 'refuse-open' | 'drop-upload' | 'start-during-upload' | null = null;
  state: Record<string, unknown> = {
    task_state: 4,
    task_mode: 1,
    interp_state: 1,
    task_paused: 0,
    homed: [1, 1, 1, 1, 1, 0, 0, 0, 0],
    linear_units: 1 / 25.4,
    file: '',
    motion_line: 0,
    actual_position: [1, 0, -2, 45, 90, 0, 0, 0, 0],
    tool_in_spindle: 0,
    error: '',
    current_version: 'v4.8.1',
  };
  /** Number, X, Y and Z offset. The first place is the spindle. */
  tools = [
    [0, 0, 0, 0],
    [2, 0, 0, 3],
    [1, 0, 0, 2.5],
    [-1, 0, 0, 0],
  ];
  private upload = '';
  private hangUps = new Set<() => void>();

  hangUp() {
    for (const h of [...this.hangUps]) h();
  }

  open: OpenSocket = async (host) => {
    this.opened.push(host);
    if (host !== this.host) throw new Error('no answer');
    let receive = (_: string) => {};
    let closed = () => {};
    let user = false;
    const hangUp = () => {
      this.hangUps.delete(hangUp);
      closed();
    };
    this.hangUps.add(hangUp);
    return {
      onText: (r) => (receive = r),
      onClose: (c) => (closed = c),
      close: hangUp,
      send: (text) => {
        const message = JSON.parse(text) as Message;
        if (!user) {
          user = message.user === 'default' && message.password === this.password;
          return void setTimeout(() => receive(JSON.stringify({ code: user ? '?OK' : '?User not logged in', id: message.id })));
        }
        if (this.fault === 'drop-upload' && message.name === 'program_upload_chunk') return hangUp();
        const answer = this.answer(message);
        setTimeout(() => receive(JSON.stringify({ ...answer, id: message.id })));
      },
    };
  };

  private answer(m: Message): { code: string; data?: unknown } {
    const name = m.name!;
    if (m.command === 'get') {
      if (!this.ready) return { code: '?LinuxCNC is not running' };
      if (name === 'tool_table') return m.index! < this.tools.length ? { code: '?OK', data: this.tools[m.index!] } : { code: '?Invalid Index' };
      return name in this.state ? { code: '?OK', data: this.state[name] } : { code: '?Status Item Not Found' };
    }
    this.commands.push(name);
    const running = this.state.interp_state !== 1;
    const loaded = () => this.files.get(String(this.state.file).slice(FOLDER.length)) ?? '';
    if (name === 'program_upload_chunk') {
      const [file, data, start, end, replace] = [m[0], m[1], m[2], m[3], m[4]] as [string, string, boolean, boolean, boolean];
      if (start && !replace && this.files.has(file)) return { code: '?OK', data: 'occupied' };
      this.upload = start ? data : this.upload + data;
      if (!end) return { code: '?OK' };
      this.files.set(file, this.fault === 'cut-short' ? this.upload.slice(0, -1) : this.upload);
      if (this.fault === 'start-during-upload') this.state.interp_state = 2;
      return { code: '?OK', data: FOLDER + file };
    }
    if (name === 'mode' && !running) this.state.task_mode = { MODE_AUTO: 2, MODE_MDI: 3 }[m[0] as string];
    if (name === 'program_open') {
      if (this.fault === 'refuse-open') this.state.error = { id: 7, type: 'error', text: "can't open" };
      else if (this.state.task_mode === 2 && !running) this.state.file = m[0];
    }
    if (name === 'program_get_size') return { code: '?OK', data: loaded().length };
    if (name === 'program_download_chunk') return { code: '?OK', data: loaded().slice(m[0] as number, (m[0] as number) + (m[1] as number)) };
    return { code: '?OK' };
  }
}
