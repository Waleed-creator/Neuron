// Bundles the core into one file that NEURON's own Node (its Electron binary run as Node)
// can start without a node_modules folder.
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const here = (file) => fileURLToPath(new URL(file, import.meta.url));
const { version } = JSON.parse(readFileSync(here('../package.json'), 'utf8'));

export const outfile = here('./dist/neuron-core.js');

export function buildCore() {
  return build({
    entryPoints: [here('./src/main.ts')],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    outfile,
    define: { NEURON_VERSION: JSON.stringify(version) },
    logLevel: 'warning',
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await buildCore();
