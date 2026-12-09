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
    server: {
      // Dev server port for `npm run dev`. Uses its own port so it doesn't clash
      // with other projects on the default 5173. To use a different one:
      //   set DESKTOP_DEV_PORT=6000 && npm run dev      (Command Prompt)
      //   $env:DESKTOP_DEV_PORT=6000; npm run dev       (PowerShell)
      port: Number(process.env.DESKTOP_DEV_PORT) || 5197,
      // If that port is taken anyway, stop with a clear error instead of
      // silently picking another one.
      strictPort: true,
    },
    resolve: {
      alias: { '@renderer': resolve('src/renderer/src') },
    },
    plugins: [react()],
  },
});
