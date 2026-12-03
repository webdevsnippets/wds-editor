import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __WDS_VERSION__: JSON.stringify('test') },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.ts']
  }
});
