declare module 'occt-import-js' {
  interface Mesh {
    name?: string;
    attributes: { position: { array: number[] } };
    index: { array: number[] };
  }
  interface Reader {
    ReadStepFile(
      bytes: Uint8Array,
      options: {
        linearUnit: 'millimeter';
        linearDeflectionType: 'absolute_value';
        linearDeflection: number;
        angularDeflection: number;
      },
    ): { success: boolean; meshes?: Mesh[] };
  }
  export default function load(options: { locateFile: () => string }): Promise<Reader>;
}
