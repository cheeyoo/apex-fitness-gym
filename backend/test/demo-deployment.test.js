const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

test('Vercel demo entrypoint enables simulation even when inherited payment settings are disabled', () => {
  const deployment = require('../../vercel.json');
  assert.equal(deployment.services.backend.entrypoint, 'demo-app.js');
  const result = spawnSync(process.execPath, ['-e', `
    const app = require('./demo-app');
    const mode = require('./utils/maya').config();
    if (typeof app !== 'function' || !mode.demo || !mode.available || mode.mode !== 'demo') process.exit(1);
  `], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, NODE_ENV: 'production', PAYMENT_DEMO_MODE: 'false' },
    encoding: 'utf8', timeout: 10000,
  });
  assert.equal(result.status, 0, result.stderr);
});
