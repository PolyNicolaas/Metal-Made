declare module 'js-aruco2' {
  interface Marker {
    id: number;
    /** Top left first, then clockwise, as printed. */
    corners: { x: number; y: number }[];
  }
  export const AR: {
    Detector: new (options: { dictionaryName: string; maxHammingDistance: number }) => {
      detect(picture: { width: number; height: number; data: Uint8ClampedArray }): Marker[];
    };
    /** Each code is a text of ones (white) and zeros (black), row by row. */
    Dictionary: new (name: string) => { codeList: string[]; markSize: number };
  };
}
