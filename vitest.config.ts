import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __WDS_VERSION__: JSON.stringify('test'), __WDS_LITE__: 'false' },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.ts']
  }
});
