/// <reference types="vite/client" />
declare module '@fontsource-variable/fredoka';
declare module '@fontsource-variable/nunito';
declare module 'occt-import-js' {
  interface Mesh { attributes: { position: { array: number[] }; normal?: { array: number[] } }; index: { array: number[] }; color?: [number, number, number] }
  type Read = (bytes: Uint8Array, options: object) => { success: boolean; meshes: Mesh[] };
  const start: (o: { locateFile: () => string }) => Promise<{ ReadStepFile: Read; ReadIgesFile: Read; ReadBrepFile: Read }>;
  export default start;
}
