import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { productApi } from './server/product-api';

export default defineConfig(({ mode }) => {
  // Load every variable in .env (not only VITE_*), for the server side only.
  // Nothing here is exposed to the browser: Vite only exposes VITE_* variables.
  const env = loadEnv(mode, process.cwd(), '');
  return {
    // Relative asset paths so the built files work from any sub-folder.
    base: './',
    plugins: [tailwindcss(), productApi(env)],
    test: {
      include: ['tests/**/*.test.ts'],
    },
  };
});
