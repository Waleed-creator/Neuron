import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The desktop and the phone are one product: their Light and Dark looks share these colours.
// The desktop's are in src/styles.css, the phone's in neuron/lib/src/look.dart; the backgrounds
// are also in main.js (window colour, plain start-up picture) and in the phone's Android splash.
const repo = path.join(__dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(repo, file), 'utf8');

// '--name:#RRGGBB' pairs of one CSS rule.
function cssBlock(css: string, selector: string) {
  const start = css.indexOf(selector + '{');
  const body = css.slice(start + selector.length + 1, css.indexOf('}', start));
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):(#[0-9A-Fa-f]{6})\b/g)].map(([, name, hex]) => [name, hex.toUpperCase()]));
}

// 'name: Color(0xFFRRGGBB)' pairs of one Dart constant, as '#RRGGBB'.
function dartConst(dart: string, name: string) {
  const start = dart.indexOf(`const ${name} = `);
  expect(start, name).toBeGreaterThanOrEqual(0);
  const body = dart.slice(start, dart.indexOf(');', start));
  return Object.fromEntries([...body.matchAll(/(\w+): Color\(0xFF([0-9A-Fa-f]{6})\)/g)].map(([, field, hex]) => [field, '#' + hex.toUpperCase()]));
}

const shared: [css: string, dart: string][] = [
  ['--bg', 'bg'],
  ['--surface', 'surface'],
  ['--tx', 'text'],
  ['--mu', 'muted'],
  ['--acc', 'accent'],
  ['--button', 'button'],
  ['--holo', 'holo'],
  ['--on-acc', 'onAccent'],
  ['--on-btn', 'onButton'],
  ['--ok', 'good'],
  ['--warn', 'warn'],
  ['--er', 'bad'],
];

describe('Light and Dark on the desktop and the phone', () => {
  const css = read('src/styles.css');
  const dark = cssBlock(css, ':root');
  const desktop = { dark, light: { ...dark, ...cssBlock(css, ':root[data-theme=light]') } };
  const dart = read('neuron/lib/src/look.dart');

  for (const look of ['dark', 'light'] as const) {
    it(`${look}: the same background, text, accent and status colours`, () => {
      const phone = dartConst(dart, `${look}Look`);
      for (const [cssName, dartName] of shared) {
        expect(desktop[look][cssName]).toMatch(/^#[0-9A-F]{6}$/);
        expect(phone[dartName]).toBe(desktop[look][cssName]);
      }
    });
  }

  it("the window, the plain start-up picture and the phone's Android splash have each look's background", () => {
    const colours = read('main.js').match(/LOOK_COLOURS = \{ light: '(#\w{6})', dark: '(#\w{6})' \}/);
    expect(colours?.slice(1).map((c) => c.toUpperCase())).toEqual([desktop.light['--bg'], desktop.dark['--bg']]);
    const splash = (folder: string) => read(`neuron/android/app/src/main/res/${folder}/colors.xml`).match(/name="splash_background">(#\w{6})</)?.[1].toUpperCase();
    expect([splash('values'), splash('values-night')]).toEqual([desktop.light['--bg'], desktop.dark['--bg']]);
  });
});
