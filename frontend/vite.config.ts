import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Creature World',
        short_name: 'CreatureWorld',
        description: 'Raise one small creature in an endless shared world',
        theme_color: '#35bfd0',
        background_color: '#35bfd0',
        display: 'standalone',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,woff2}'],
        globIgnores: ['**/*Loader*', '**/draco/**', '**/importer*'],
        maximumFileSizeToCacheInBytes: 4_000_000,
        navigateFallbackDenylist: [/^\/api/, /^\/socket\.io/],
      },
    }),
  ],
  // File readers load on demand; without this the dev server reloads the page on the first upload
  optimizeDeps: {
    include: [
      'meshoptimizer',
      'occt-import-js',
      'three/examples/jsm/exporters/GLTFExporter.js',
      'three/examples/jsm/libs/fflate.module.js',
      'three/examples/jsm/libs/meshopt_decoder.module.js',
      'three/examples/jsm/loaders/3MFLoader.js',
      'three/examples/jsm/loaders/AMFLoader.js',
      'three/examples/jsm/loaders/ColladaLoader.js',
      'three/examples/jsm/loaders/DRACOLoader.js',
      'three/examples/jsm/loaders/FBXLoader.js',
      'three/examples/jsm/loaders/GLTFLoader.js',
      'three/examples/jsm/loaders/MTLLoader.js',
      'three/examples/jsm/loaders/OBJLoader.js',
      'three/examples/jsm/loaders/PLYLoader.js',
      'three/examples/jsm/loaders/STLLoader.js',
      'three/examples/jsm/loaders/TDSLoader.js',
      'three/examples/jsm/loaders/USDLoader.js',
      'three/examples/jsm/loaders/VOXLoader.js',
      'three/examples/jsm/loaders/VRMLLoader.js',
      'three/examples/jsm/utils/BufferGeometryUtils.js',
    ],
  },
  server: {
    port: 3001,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
      '/c/': { target: 'http://localhost:4000', rewrite: (p) => p.replace(/^\/c\/([\w-]+).*/, '/api/plots/s/$1/share') },
      '/socket.io': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          react: ['react', 'react-dom'],
        },
      },
    },
  },
});
