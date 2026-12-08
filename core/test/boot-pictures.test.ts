import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { showStartupColour } from '../../boot-pictures.js';

// boot-pictures.js: the start-up picture is a plain picture of the look on screen.
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-looks-'));
const read = (dir: string, name: string) => fs.readFileSync(path.join(dir, name), 'utf8');

describe('start-up picture', () => {
  it("is the look's plain colour, and follows a change of look", () => {
    const dir = folder();
    showStartupColour(dir, Buffer.from('plain light'));
    expect(read(dir, 'boot-background.jpg')).toBe('plain light');
    showStartupColour(dir, Buffer.from('plain dark'));
    expect(read(dir, 'boot-background.jpg')).toBe('plain dark');
    expect(fs.readdirSync(dir)).toEqual(['boot-background.jpg']);
  });

  it('the pictures of the start-up screen NEURON 1.8.0 kept are gone', () => {
    const dir = folder();
    for (const name of ['boot-background.jpg', 'boot-background-light.jpg', 'boot-background-dark.jpg']) fs.writeFileSync(path.join(dir, name), 'start-up screen');
    showStartupColour(dir, Buffer.from('plain light'));
    expect(fs.readdirSync(dir)).toEqual(['boot-background.jpg']);
    expect(read(dir, 'boot-background.jpg')).toBe('plain light');
  });
});
