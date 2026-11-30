import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionToken as managerToken, verifySessionToken as verifyManager, AUTH_COOKIE_NAME as managerCookie } from '../src/lib/manager-auth-shared.ts';
import { createSessionToken as adminToken, verifySessionToken as verifyAdmin, AUTH_COOKIE_NAME as adminCookie } from '../src/lib/auth-shared.ts';

const manager = { sub: '012345678901234567890123', username: 'manager', role: 'manager', authVersion: 0 };
test('manager tokens use a separate cookie and reject admin sessions', async () => {
  assert.notEqual(managerCookie, adminCookie);
  assert.equal(await verifyAdmin(await managerToken(manager)), null);
  assert.equal((await verifyManager(await managerToken(manager)))?.role, 'manager');
  assert.equal(await verifyManager(await adminToken({ ...manager, role: 'admin' })), null);
  assert.equal(await verifyManager(await managerToken({ ...manager, role: 'admin' })), null);
  assert.equal(await verifyManager('invalid.token'), null);
});
test('existing admin sessions still verify', async () => {
  assert.equal((await verifyAdmin(await adminToken({ ...manager, role: 'admin' })))?.role, 'admin');
});
