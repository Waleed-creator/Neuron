import { buildCore } from '../build.mjs';

// Bundles the core once before any test file runs, so test files running in parallel
// never start a bundle that another one is still writing.
export default async function setup(): Promise<void> {
  await buildCore();
}
