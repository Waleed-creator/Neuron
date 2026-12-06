import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../src/db';
import { buildServer } from '../src/server';

// The core's API is written down once (api.ts): Fastify checks what comes in against it and
// sends only what it lists. Here sign in answers more than the API says, as a mistake in the
// code might, and a device id comes longer than any device's.
vi.mock('../src/auth', async (importOriginal) => {
  const auth = await importOriginal<typeof import('../src/auth')>();
  return {
    ...auth,
    login: async (...args: Parameters<typeof auth.login>) => {
      const done = await auth.login(...args);
      return { ...done, user: { ...done.user, passwordHash: 'NOT FOR THE WIRE' }, sessionSecret: 'NOR THIS' };
    },
  };
});

const OWNER = { name: 'Waleed', username: 'waleed', password: 'correct horse 1!' };

function setup() {
  const db = openDatabase(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-api-')), 'neuron.db'));
  const app = buildServer({ version: '9.9.9', db });
  const call = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object, token?: string) =>
    app.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { call };
}

describe('the API', () => {
  it('sends only what it lists, whatever the code puts in an answer', async () => {
    const { call } = setup();
    await call('POST', '/v1/household/setup', OWNER);
    const res = await call('POST', '/v1/auth/login', { username: OWNER.username, password: OWNER.password });

    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('NOT FOR THE WIRE');
    expect(res.body).not.toContain('NOR THIS');
    expect(res.json()).toEqual({
      user: { id: 1, username: 'waleed', name: 'Waleed', role: 'owner', recoveryKeyConfirmed: false },
      token: expect.any(String),
    });
  });

  it("checks a device id in the address before the route sees it", async () => {
    const { call } = setup();
    const { token } = (await call('POST', '/v1/household/setup', OWNER)).json();

    const tooLong = await call('DELETE', `/v1/devices/${'x'.repeat(65)}`, undefined, token);
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.json().error).toBe('bad_request');
    // An id of a usable length reaches the route, which knows no such device.
    expect((await call('DELETE', `/v1/devices/${'x'.repeat(64)}`, undefined, token)).statusCode).toBe(404);
  });
});
