# NEURON — Desktop UI (React + TypeScript + Framer Motion)

Solar Electric light-tech auth + pairing UI for the NEURON master desktop app. All 8 screens, real flow state, mock API seam.

## Run
```
npm install
npm run dev          # browser preview on http://127.0.0.1:5173
npm run typecheck    # TypeScript check
npm run lint         # ESLint: the plain JavaScript, React hooks, leftovers (no warnings allowed)
npm run build        # production bundle in renderer-dist/ (relative Electron file:// paths)
npm start            # build and launch the Electron desktop app
npm run dist          # build and package a Linux .deb in release/
npm test             # unit tests (core and page)
npm run e2e          # sign in and the home, in a hidden NEURON window with a real core
npm run e2e:gnome    # the GNOME extension (Activities, Show Apps) in a headless GNOME Shell 50
                     # of its own: own D-Bus, settings and NEURON; the real session is untouched
npm run e2e:power-cut  # the core's database survives power cuts: a VM is killed mid-write, 10 times
                       # (needs KVM, qemu-system-x86, qemu-utils, xorriso, ovmf; see e2e/power-cut/run.mjs)
```

## Drop into your Electron + React project
1. Copy `src/` (components, screens, lib, styles.css, App.tsx) into your renderer.
2. Install the project dependencies with `npm install`.
3. Mount `<App/>` in your renderer entry and import `./styles.css`.
4. Space Grotesk, Manrope, and IBM Plex Mono are bundled under `assets/fonts/` and work offline.

## Structure
- CSS variables at the top of `styles.css` — NEURON design tokens (dark hologram theme)
- `components/SolarBackground.tsx` — solar light, technical grid, circuit traces with data packets, cursor-snapped crosshair, pulse on click / pairing success
- `components/ui.tsx` — Glass (3D tilt + spotlight), Btn (magnetic), Field (floating label, sanitised paste), Logo, Decrypt, TrustChain, etc.
- `screens/` — Welcome, Auth (Register + SignIn), Verify, Pair (QR + mobile simulator), Success, Dashboard
- `lib/mockApi.ts` — **every function is a backend seam**; each line is annotated with the ASP.NET endpoint to implement
- `App.tsx` — flow state + AnimatePresence screen transitions (DEV jump-nav appears only in Vite development mode)

## Next stage (real backend)
Replace `mockApi.ts` with: Firebase Auth SDK (register/signIn/verify), ASP.NET Core calls with the Firebase ID token,
`/pairing/challenges` (one-time nonce, 120s TTL), SignalR/polling for status, and the Flutter app for scan + biometric-signed approval.
The QR currently drawn is MOCK; swap `makeQR` for the `qrcode` package encoding `{challengeId, nonce, apiOrigin}` only.

