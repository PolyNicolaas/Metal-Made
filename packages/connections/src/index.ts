/**
 * What an app must provide to the rest of the code. The web app and the desktop app each bring
 * their own versions, and nothing else needs to know which one is running.
 */

/** Small values and files kept on this device. */
export interface Storage {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface GcodeFile {
  name: string;
  text: string;
}

export interface MillStatus {
  state: 'offline' | 'idle' | 'running' | 'paused' | 'stopped';
  /** Line of the running file, if the mill reports it. */
  line: number | null;
}

/**
 * A direct link to a mill. Commands differ between versions of a mill's software, so an
 * implementation takes them from the catalog and refuses a version it does not know.
 */
export interface MillLink {
  send(file: GcodeFile): Promise<void>;
  watchStatus(onStatus: (status: MillStatus) => void): () => void;
  start(): Promise<void>;
  pause(): Promise<void>;
  /** Asks the running program to stop. An extra, never a replacement for the emergency stop button. */
  requestStop(reason: string): Promise<void>;
}

/** One picture: red, green, blue and alpha bytes, row by row. */
export interface Frame {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  /** Milliseconds since 1970. */
  takenAt: number;
}

export interface CameraFeed {
  grab(): Promise<Frame>;
  /** Calls back with new pictures until the returned function is called. Used to watch a cut. */
  watch(onFrame: (frame: Frame) => void): () => void;
  close(): void;
}

export interface CameraConnection {
  list(): Promise<{ id: string; label: string }[]>;
  open(id?: string): Promise<CameraFeed>;
}

export interface Connections {
  storage: Storage;
  /** Null where the app cannot reach a mill. Everything that needs one is then shown grayed out. */
  mill: MillLink | null;
  camera: CameraConnection;
}
