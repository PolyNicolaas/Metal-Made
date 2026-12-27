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
  /** Offline: no answer. Starting: the mill is on, but its controller is not ready yet. */
  state: 'offline' | 'starting' | 'emergency-stop' | 'off' | 'idle' | 'running' | 'paused';
  /** Version of the mill's own software. Null when it doesn't say. */
  version: string | null;
  /** Whether this app knows how to send files to that version. */
  canSend: boolean;
  homed: boolean | null;
  /** Millimetres and degrees, as the mill counts them. */
  position: { x: number; y: number; z: number; a: number; b: number } | null;
  /** Name of the loaded file, and the line it is at. */
  file: string | null;
  line: number | null;
  /** Tool in the spindle, if the mill keeps track. */
  tool: number | null;
  /** The mill's own list of tool length offsets, in millimetres. */
  tools: { number: number; offset: number }[];
  /** The last thing the mill reported as wrong, in its own words. */
  message: string | null;
}

export type MillErrorCode =
  | 'offline'
  | 'login'
  | 'starting'
  | 'unknown-version'
  | 'busy'
  | 'exists'
  | 'refused'
  | 'not-loaded'
  | 'not-the-same'
  | 'file-name'
  | 'file-empty'
  | 'file-characters'
  | 'file-too-large'
  | 'file-long-line'
  | 'file-units'
  | 'file-end';
export class MillError extends Error {
  /** `detail` is for the message, such as a line number or the mill's own words. */
  constructor(
    readonly code: MillErrorCode,
    readonly detail = '',
  ) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

/**
 * A direct link to a mill. It can read, and send a file. Nothing here makes the mill move.
 * Commands differ between versions of a mill's software, so they come from the catalog.
 */
export interface MillLink {
  /** Connects, keeps trying, and calls back with every change until the returned function is called. */
  watch(onStatus: (status: MillStatus) => void): () => void;
  /** Uploads a file, loads it and reads it back. Fails with a MillError. It never starts the cut. */
  send(file: GcodeFile, options?: { replace?: boolean; onProgress?: (share: number) => void }): Promise<void>;
}

/** Makes links to mills, by the id of a mill whose catalog file describes its server. */
export type MillLinks = (millId: string) => MillLink;

/** What the desktop app puts on the page. Only plain data passes, so an error comes back as its code. */
export interface DesktopBridge {
  watchMill(millId: string, onStatus: (status: MillStatus) => void): () => void;
  sendToMill(millId: string, file: GcodeFile, replace: boolean, onProgress: (share: number) => void): Promise<{ code: MillErrorCode; detail: string } | null>;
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
  /** Null where the app cannot reach mills. Everything that needs one is then shown grayed out. */
  mill: MillLinks | null;
  camera: CameraConnection;
  pictures: PictureStore;
}
