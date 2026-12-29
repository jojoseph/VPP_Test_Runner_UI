import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('DEMO_001: passes', { tag: ['@positive', '@AC-01'] }, () => {});

test('DEMO_002: fails and mentions a launch link', { tag: '@AC-02' }, () => {
  expect('https://game.example/start?launchToken=secret-value').toBe('something else');
});

test('DEMO_003: is skipped', { tag: '@AC-02' }, () => {
  test.skip();
});

test('DEMO_004: passes on the second attempt', { tag: '@AC-03' }, ({}, testInfo) => {
  expect(testInfo.retry).toBe(1);
});

test.describe('a group (with "special" $characters)', () => {
  test('DEMO_1000: passes inside a group', { tag: ['@positive', '@AC-03'] }, () => {});
});

test('DEMO_005: starts another program and never ends', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
  writeFileSync(process.env.CHILD_PID_FILE!, String(child.pid));
  await new Promise(() => {});
});

test('DEMO_006: receives the settings', () => {
  expect(process.env.TEST_ENV).toBe('qa');
  expect(process.env.PLAYER_ID).toBe('42');
});

test('has no ID', () => {});
