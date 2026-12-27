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

/** The design file being worked on, kept to open it again after a reload. */
export interface KeptPart {
  name: string;
  bytes: Uint8Array;
  /** Unit the person chose for a file that doesn't say. */
  unit: string;
}
export interface PartStore {
  read(): Promise<KeptPart | null>;
  write(part: KeptPart): Promise<void>;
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

/** Measuring needs a focus that stays the same, because refocusing changes sizes in the picture. */
export interface Focus {
  /** Whether the camera keeps its focus. Null when it doesn't say. */
  held: boolean | null;
  /** The camera's own number for the distance, to set the same focus next time. */
  distance: number | null;
}

export interface CameraFeed {
  /** Tells this camera and picture size from others, also the next time it is opened. */
  key: string;
  id: string;
  label: string;
  width: number;
  height: number;
  /** Stops the camera from refocusing by itself, at a given distance or where it is now. */
  holdFocus(distance?: number): Promise<Focus>;
  /** Lets the camera focus once, then holds it there. */
  refocus(): Promise<Focus>;
  /** Calls back when the camera is unplugged. */
  onEnd(ended: () => void): void;
  grab(): Promise<Frame>;
  /** Calls back with new pictures until the returned function is called. Used to watch a cut. */
  watch(onFrame: (frame: Frame) => void): () => void;
  close(): void;
}

export interface CameraConnection {
  list(): Promise<{ id: string; label: string }[]>;
  /** Fails with a CameraError when there is no usable camera. */
  open(id?: string): Promise<CameraFeed>;
}

export type CameraErrorCode = 'not-found' | 'in-use' | 'not-allowed';
export class CameraError extends Error {
  constructor(readonly code: CameraErrorCode) {
    super(code);
  }
}

/** A picture kept from a cut. */
export interface CutPicture {
  takenAt: number;
  reason: 'start' | 'timed' | 'end' | 'by-hand';
  jpeg: Uint8Array<ArrayBuffer>;
  /** Whether the camera had moved since the blank was checked. Null when that can't be told. */
  bumped: boolean | null;
}
export interface PictureStore {
  /** Oldest first. */
  list(): Promise<CutPicture[]>;
  add(picture: CutPicture): Promise<void>;
  remove(takenAt: number): Promise<void>;
  clear(): Promise<void>;
}

export interface Connections {
  storage: Storage;
  part: PartStore;
  /** Null where the app cannot reach a mill. Everything that needs one is then shown grayed out. */
  mill: MillLink | null;
  camera: CameraConnection;
  pictures: PictureStore;
}
