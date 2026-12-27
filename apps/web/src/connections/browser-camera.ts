import { CameraError, type CameraConnection, type CameraFeed, type Focus, type Frame } from '@metal-made/connections';

/** Focus settings that browsers know but TypeScript's list lacks. */
interface FocusSettings {
  focusMode?: string;
  focusDistance?: number;
}
const askFor = (focus: FocusSettings) => ({ advanced: [focus as MediaTrackConstraintSet] });
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

interface Options {
  picture: [width: number, height: number];
  /** Milliseconds between live pictures. */
  liveInterval: number;
  /** How long a camera gets to focus, in milliseconds. */
  focusTime: number;
}

/** Cameras this browser can use, such as one on USB. */
export function browserCamera({ picture: [idealWidth, idealHeight], liveInterval, focusTime }: Options): CameraConnection {
  return {
    async list() {
      const devices = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
      return devices.filter((d) => d.kind === 'videoinput').map((d) => ({ id: d.deviceId, label: d.label }));
    },

    async open(id): Promise<CameraFeed> {
      if (!navigator.mediaDevices) throw new CameraError('not-allowed'); // only secure pages get cameras
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { ...(id && { deviceId: { exact: id } }), width: { ideal: idealWidth }, height: { ideal: idealHeight } },
        });
      } catch (error) {
        const { name } = error as DOMException;
        throw new CameraError(name === 'NotFoundError' || name === 'OverconstrainedError' ? 'not-found' : name === 'NotReadableError' ? 'in-use' : 'not-allowed');
      }
      const track = stream.getVideoTracks()[0]!;
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await video.play();
      const { videoWidth: width, videoHeight: height } = video;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      const grab = (): Frame => {
        context.drawImage(video, 0, 0, width, height);
        return { width, height, data: context.getImageData(0, 0, width, height).data, takenAt: Date.now() };
      };

      const modes = () => (track.getCapabilities?.() as { focusMode?: string[] } | undefined)?.focusMode;
      const distanceNow = () => (track.getSettings() as FocusSettings).focusDistance;
      const holdFocus = async (distance = distanceNow()): Promise<Focus> => {
        const known = modes();
        if (!known) return { held: null, distance: null };
        if (!known.includes('manual')) return { held: false, distance: null };
        try {
          await track.applyConstraints(askFor({ focusMode: 'manual', ...(distance !== undefined && { focusDistance: distance }) }));
          return { held: true, distance: distance ?? null };
        } catch {
          return { held: false, distance: null };
        }
      };
      return {
        key: `${track.label} ${width}x${height}`,
        id: track.getSettings().deviceId ?? '',
        label: track.label,
        width,
        height,
        holdFocus,
        async refocus() {
          await track.applyConstraints(askFor({ focusMode: 'continuous' })).catch(() => {});
          await wait(focusTime);
          return holdFocus();
        },
        onEnd: (ended) => track.addEventListener('ended', ended),
        grab: async () => grab(),
        watch(onFrame) {
          const timer = setInterval(() => onFrame(grab()), liveInterval);
          return () => clearInterval(timer);
        },
        close: () => track.stop(),
      };
    },
  };
}
