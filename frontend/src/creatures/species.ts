export interface Species { id: string; name: string; trait: string; skins: [body: string, belly: string, accent: string][] }

/** Keep ids in step with backend/src/creatures/presets.ts */
export const SPECIES: Species[] = [
  { id: 'blobbo', name: 'Blobbo', trait: 'Sturdy and cheerful. Mostly water, entirely friendly.',
    skins: [['#5ec8f2', '#b9ecff', '#2a94cc'], ['#ff8fb3', '#ffd3e0', '#e0557f'], ['#8fdc74', '#d6f7c4', '#4fa83c'], ['#b39bff', '#e2d8ff', '#7a5be0'], ['#ffc35a', '#ffeab8', '#e08f1f']] },
  { id: 'fuzzling', name: 'Fuzzling', trait: 'Tough as a boot and just as fast. Hard to push around.',
    skins: [['#c98a5b', '#ffe0bd', '#7f4d2b'], ['#ff9a6b', '#ffe3cc', '#c2542b'], ['#8d99ae', '#e9eef7', '#4c5870'], ['#d67ac0', '#fbdcf3', '#8f3d7c'], ['#5fb89d', '#d9f5ea', '#2b7a62']] },
  { id: 'snorkle', name: 'Snorkle', trait: 'Quick on land, quicker to call it theirs.',
    skins: [['#6cc070', '#e2f6b8', '#3a8a48'], ['#4fb8a8', '#d3f5e4', '#22796e'], ['#a3c644', '#f3f9bf', '#688a1c'], ['#ef8f62', '#ffe3c4', '#b3502a'], ['#7c93e8', '#dfe6ff', '#4458b0']] },
  { id: 'zipplet', name: 'Zipplet', trait: 'The fastest feet around, with very little padding.',
    skins: [['#ffd84a', '#fff6c2', '#f08a24'], ['#6fe0ff', '#e2faff', '#2f86e0'], ['#ff8d6b', '#ffe2d1', '#d63f52'], ['#c6f05a', '#f6ffd2', '#5da02a'], ['#d6a3ff', '#f4e6ff', '#8a48d6']] },
  { id: 'gloomp', name: 'Gloomp', trait: 'Deep pockets and a green thumb. Is also partly a thumb.',
    skins: [['#8ccf6b', '#e6f8cf', '#3f8f45'], ['#c9b57a', '#f7efcf', '#4f9a4c'], ['#7fc9b0', '#dcf7ec', '#e76f8a'], ['#e8a26a', '#ffe7cc', '#5d9c3c'], ['#a9a1d8', '#eae6ff', '#5fb36a']] },
  { id: 'wobblo', name: 'Wobblo', trait: 'Eight arms, so it carries twice the building materials.',
    skins: [['#ff7f6e', '#ffd6c9', '#d1473c'], ['#f7a13d', '#ffe6bd', '#c96a10'], ['#54b8d8', '#d2f2fb', '#1f7ea3'], ['#b57ce8', '#ecd9ff', '#7b3fb8'], ['#6fc48a', '#dbf6e2', '#368a55']] },
  { id: 'squidlet', name: 'Squidlet', trait: 'Boundless energy. Leaves colour wherever it goes.',
    skins: [['#ff9ec4', '#ffe1ee', '#d9538b'], ['#ff7a90', '#ffd7dd', '#c93355'], ['#7fb2ff', '#deebff', '#3f6fd1'], ['#7edbc8', '#dcfaf3', '#2f9c88'], ['#ffc06b', '#ffedcf', '#dd8420']] },
  { id: 'boomba', name: 'Boomba', trait: 'Built like a cannonball, with the fuse to match.',
    skins: [['#4d5470', '#8088a8', '#ff7b3a'], ['#8a3c4e', '#c97585', '#ffc93a'], ['#3f6d6a', '#7eb0aa', '#ff6f61'], ['#5b4a8c', '#988ac6', '#5fe0ff'], ['#6b5644', '#aa927c', '#a6e04a']] },
  { id: 'fluffnik', name: 'Fluffnik', trait: 'Bouncy, well fed and impossible to dislike.',
    skins: [['#fff3e6', '#ffffff', '#ff9fb0'], ['#d9b38c', '#fbeedd', '#e08a8a'], ['#ffc9dc', '#fff0f6', '#ee7aa0'], ['#b9c4d9', '#f0f4fb', '#e79bb0'], ['#8b7a78', '#d8cbc8', '#f0a3a3']] },
  { id: 'crinkle', name: 'Crinkle', trait: 'Energy to spare for the strangest ideas.',
    skins: [['#5fd0a5', '#d9f9e6', '#ff8f5a'], ['#f28fb8', '#ffe0ee', '#6a7fe8'], ['#f5c04a', '#fff0c4', '#3fae9c'], ['#8ea4ff', '#e2e8ff', '#ff7fa8'], ['#3fc1c9', '#d2f6f5', '#f9d44c']] },
  { id: 'plonker', name: 'Plonker', trait: 'Always finds a snack. Always.',
    skins: [['#93cf4e', '#f0f9c5', '#4d8f22'], ['#5fc7a1', '#e0f9e8', '#268263'], ['#f0a24f', '#ffecc9', '#b96414'], ['#e67f9d', '#ffe0e4', '#ad3f63'], ['#7aa8e6', '#e4efff', '#3a67b0']] },
  { id: 'zazzle', name: 'Zazzle', trait: 'A bit of everything, plus sparkles.',
    skins: [['#ffd35c', '#fff4c9', '#f59a23'], ['#ffb09c', '#ffeae0', '#ee6352'], ['#a5e6ff', '#ebfaff', '#4aa9dd'], ['#d9b3ff', '#f6eaff', '#9a5be0'], ['#b8f0a0', '#effcdf', '#5fb545']] },
];
export const speciesOf = (id: string) => SPECIES.find((s) => s.id === id) ?? SPECIES[0];
