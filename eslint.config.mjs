// Lint: `npm run lint`, and CI. TypeScript checks the types; this catches what it cannot see:
// mistakes in the plain JavaScript (Electron's main process and preload, the GNOME extension,
// the e2e tests), React hooks used wrongly, and leftovers such as unused variables.
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// What GNOME Shell's JavaScript (GJS) provides besides the language itself.
const gjs = {
  global: 'readonly',
  log: 'readonly',
  logError: 'readonly',
  print: 'readonly',
  printerr: 'readonly',
  console: 'readonly',
  TextDecoder: 'readonly',
  TextEncoder: 'readonly',
};

export default defineConfig(
  { ignores: ['node_modules/', 'renderer-dist/', 'core/dist/', 'release/', 'build/', 'neuron/'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      // A name starting with _ is unused on purpose (a parameter a signature needs).
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
    },
  },
  // The page (React).
  { files: ['src/**/*.{ts,tsx}'], ...reactHooks.configs.flat.recommended, languageOptions: { globals: globals.browser } },
  // The core, its build and the power-cut test run on Node.
  { files: ['core/**/*.{ts,mjs}', 'e2e/power-cut/**', 'e2e/gnome/*.mjs', 'vite.config.ts'], languageOptions: { globals: globals.node } },
  // Electron's main process, preload and the sign-in e2e test: CommonJS.
  {
    files: ['*.js', 'e2e/signin/**/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    // A module's own `const crypto = require('node:crypto')` shadows the global; it is not a redeclaration.
    rules: { '@typescript-eslint/no-require-imports': 'off', 'no-redeclare': ['error', { builtinGlobals: false }] },
  },
  // The GNOME Shell extensions.
  { files: ['gnome-extension/**/*.js', 'e2e/gnome/**/*.js'], languageOptions: { globals: gjs } },
);
