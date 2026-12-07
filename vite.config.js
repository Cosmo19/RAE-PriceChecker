import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths so dist/index.html works from any folder or file share.
  base: './',
  test: {
    include: ['tests/**/*.test.js'],
  },
});
