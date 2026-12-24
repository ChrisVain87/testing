/** Everything the file picker accepts. Conversion happens here in the browser; the server only ever sees GLB. */
export const FORMATS = ['glb', 'gltf', 'obj', 'fbx', 'stl', 'ply', 'dae', '3mf', '3ds', 'usdz', 'usda', 'usdc', 'vox', 'wrl', 'amf', 'step', 'stp', 'iges', 'igs', 'brep', 'zip'];
/** Files that belong to a model: materials, buffers and textures */
export const COMPANIONS = ['mtl', 'bin', 'png', 'jpg', 'jpeg', 'webp', 'tga', 'bmp'];
export const ACCEPT = [...FORMATS, ...COMPANIONS].map((f) => `.${f}`).join(',');
