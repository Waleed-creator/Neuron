import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// session/boot-picture.sh runs before GNOME Shell at every login (neuron-boot-picture.service).
const script = path.join(__dirname, '../../session/boot-picture.sh');
const run = (dataHome: string) => spawnSync('sh', [script], { env: { ...process.env, XDG_DATA_HOME: dataHome } });

describe.skipIf(process.platform === 'win32')('boot picture at login', () => {
  it('replaces the last live picture with the start-up picture', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-boot-'));
    const dir = path.join(home, 'neuron');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'boot-background.jpg'), 'start-up screen');
    fs.writeFileSync(path.join(dir, 'desktop-background.jpg'), 'dashboard of the last session');

    expect(run(home).status).toBe(0);
    expect(fs.readFileSync(path.join(dir, 'desktop-background.jpg'), 'utf8')).toBe('start-up screen');
    expect(fs.readdirSync(dir).sort()).toEqual(['boot-background.jpg', 'desktop-background.jpg']);
  });

  it('leaves the wallpaper alone when there is no start-up picture yet', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-boot-'));
    const dir = path.join(home, 'neuron');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'desktop-background.jpg'), 'last live picture');

    expect(run(home).status).toBe(0);
    expect(fs.readFileSync(path.join(dir, 'desktop-background.jpg'), 'utf8')).toBe('last live picture');
  });
});
