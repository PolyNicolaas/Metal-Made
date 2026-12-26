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
 * A mill can always be given files. The optional parts exist only where the app can really do them,
 * so a screen shows a button only when its function is there.
 */
export interface MillConnection {
  /** Web: saves the files on this computer. Desktop: sends them to the mill. */
  deliver(files: GcodeFile[]): Promise<void>;
  watchStatus?(onStatus: (status: MillStatus) => void): () => void;
  /** Asks the running program to stop. An extra, never a replacement for the emergency stop. */
  requestStop?(reason: string): Promise<void>;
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
  mill: MillConnection;
  camera: CameraConnection;
}
