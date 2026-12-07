import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

// electron-vite builds the three parts of an Electron app:
//   main     – the Node.js process that creates windows and touches the file system
//   preload  – a small bridge that exposes safe functions to the UI
//   renderer – the UI itself (React), which runs like a web page
export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    resolve: {
      alias: { '@renderer': resolve('src/renderer/src') },
    },
    plugins: [react()],
  },
});
