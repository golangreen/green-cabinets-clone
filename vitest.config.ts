import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
import fs from 'fs';

const PLANS = path.resolve(__dirname, './supabase/functions/_shared/plans');
const REAL_RATES = path.join(PLANS, 'rates.ts');

/**
 * The real pricing rates (rates.ts) are not in git. Without them (CI, a fresh clone) every
 * import of rates.ts gets the example rates instead; the calibration tests skip themselves then.
 */
const ratesFallback = {
  name: 'plans-rates-fallback',
  enforce: 'pre' as const,
  resolveId(source: string, importer?: string) {
    if (!source.endsWith('rates.ts')) return null;
    const file = source.startsWith('@plans/') ? path.join(PLANS, source.slice('@plans/'.length)) : importer ? path.resolve(path.dirname(importer), source) : null;
    if (file !== REAL_RATES || fs.existsSync(REAL_RATES)) return null;
    return path.join(PLANS, 'rates.example.ts');
  },
};

export default defineConfig({
  plugins: [ratesFallback, react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: true,
    // the 3D and every-size tests are heavy: they need room when all files run at once
    testTimeout: 30000,
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      'e2e/**',
      'supabase/functions/**',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      exclude: [
        'node_modules/',
        'src/test/',
        '**/*.d.ts',
        '**/*.config.*',
        '**/mockData',
        'dist/',
        '.github/',
      ],
      thresholds: {
        lines: 45,
        functions: 38,
        branches: 28,
        statements: 43,
      },
    },
    mockReset: true,
    restoreMocks: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@plans': path.resolve(__dirname, './supabase/functions/_shared/plans'),
      // the server's validator imports zod by its Deno URL; tests use the same zod from npm
      'https://deno.land/x/zod@v3.22.4/mod.ts': 'zod',
    },
  },
});
