import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  build: {
    target: 'es2022',
    minify: 'esbuild',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('/node_modules/')) {
            if (norm.includes('/@livekit/krisp-noise-filter/')) return 'vendor-krisp';
            if (norm.includes('/livekit-client/') || norm.includes('/@livekit/')) return 'vendor-livekit';
            if (norm.includes('/@supabase/')) return 'vendor-supabase';
            if (norm.includes('/motion/') || norm.includes('/framer-motion/') || norm.includes('/@number-flow/')) return 'vendor-motion';
            if (norm.includes('/@radix-ui/')) return 'vendor-radix';
            if (norm.includes('/lucide-react/')) return 'vendor-icons';
            if (norm.includes('/@tanstack/') || norm.includes('/cmdk/')) return 'vendor-virtual';
            if (norm.includes('/react/') || norm.includes('/react-dom/') || norm.includes('/scheduler/')) return 'vendor-react';
          }
          if (norm.includes('/src/features/cosmetics/')) return 'feat-cosmetics';
          if (norm.includes('/src/features/settings/')) return 'feat-settings';
          return undefined;
        },
      },
    },
  },
});
