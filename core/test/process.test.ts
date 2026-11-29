import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { migrations } from '../src/migrations';
import { coreDataDir, exitCode, health, killCores, startCore, tempSocket, waitForHealth } from './helpers';

const { version } = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));

// Unix sockets: the core runs on Linux (macOS behaves the same); Windows comes later.
describe.skipIf(process.platform === 'win32')('core process', () => {
  afterEach(killCores);

  it('serves health on its socket and stops cleanly on SIGTERM', async () => {
    const socket = tempSocket();
    const core = startCore(socket);
    expect(await waitForHealth(socket)).toMatchObject({ status: 'ok', version, schemaVersion: migrations.length });
    expect(fs.existsSync(path.join(coreDataDir(socket), 'neuron.db'))).toBe(true);

    core.kill('SIGTERM');
    expect(await exitCode(core)).toBe(0);
    expect(fs.existsSync(socket)).toBe(false);
  });

  it('replaces a socket file left by a core that died', async () => {
    const socket = tempSocket();
    fs.writeFileSync(socket, '');
    startCore(socket);
    expect(await waitForHealth(socket)).toMatchObject({ status: 'ok' });
  });

  it('refuses to start while another core serves the socket', async () => {
    const socket = tempSocket();
    startCore(socket);
    await waitForHealth(socket);

    const second = startCore(socket);
    expect(await exitCode(second)).toBe(1);
    expect(await health(socket)).toMatchObject({ status: 'ok' });
  });
});
