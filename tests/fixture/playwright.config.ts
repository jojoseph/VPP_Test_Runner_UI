import { defineConfig } from '@playwright/test';

if (!process.env.TEST_ENV) throw new Error('TEST_ENV is missing');

export default defineConfig({
  testDir: './specs',
  outputDir: '../../test-results',
  reporter: 'list',
});
