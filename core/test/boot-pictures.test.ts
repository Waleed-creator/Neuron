import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bootPictures } from '../../boot-pictures.js';

// boot-pictures.js: one start-up picture per look; boot-background.jpg is the look on screen.
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-looks-'));
const read = (dir: string, name: string) => fs.readFileSync(path.join(dir, name), 'utf8');
const plain = () => Buffer.from('plain colour');

describe('start-up picture per look', () => {
  it('keeps a captured start-up screen for its look and puts it in use', () => {
    const dir = folder();
    bootPictures(dir).save('light', Buffer.from('light start-up'));
    expect(read(dir, 'boot-background-light.jpg')).toBe('light start-up');
    expect(read(dir, 'boot-background.jpg')).toBe('light start-up');
    expect(fs.readdirSync(dir).sort()).toEqual(['boot-background-light.jpg', 'boot-background.jpg']);
  });

  it('a change of look puts that look\'s own picture in use', () => {
    const dir = folder();
    const pictures = bootPictures(dir);
    pictures.save('dark', Buffer.from('dark start-up'));
    pictures.save('light', Buffer.from('light start-up'));
    pictures.show('dark', plain);
    expect(read(dir, 'boot-background.jpg')).toBe('dark start-up');
    pictures.show('light', plain);
    expect(read(dir, 'boot-background.jpg')).toBe('light start-up');
  });

  it('a look NEURON has not started in yet shows a plain picture, not the other look', () => {
    const dir = folder();
    const pictures = bootPictures(dir);
    pictures.save('dark', Buffer.from('dark start-up'));
    pictures.show('light', plain);
    expect(read(dir, 'boot-background.jpg')).toBe('plain colour');
    expect(fs.existsSync(path.join(dir, 'boot-background-light.jpg'))).toBe(false);
    expect(read(dir, 'boot-background-dark.jpg')).toBe('dark start-up');
  });
});
