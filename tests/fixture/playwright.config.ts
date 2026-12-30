import { defineConfig } from '@playwright/test';

if (!process.env.TEST_ENV) throw new Error('TEST_ENV is missing');

export default defineConfig({
  testDir: './specs',
  outputDir: '../../test-results',
  // The app sets the folder of the report with an environment variable.
  reporter: [['list'], ['html', { open: 'never' }]],
  // As in the automation project: every chosen language is a project of its own.
  projects: process.env.LANGUAGES
    ? process.env.LANGUAGES.split(',').map((name) => ({ name }))
    : undefined,
});
