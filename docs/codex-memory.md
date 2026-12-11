# NEURON project memory

## Baseline

Release baseline on 2026-12-11: `e8da761` (1.8.9, Android build 10). Ubuntu and the connected OPPO both reported 1.8.9 after installation.

## Adding features

- Start from one user action and its expected result on desktop and phone. Use the map below to trace just that path and its callers. Keep chat updates short and record new decisions or measurements once here.
- For shared Hub behaviour, reuse the API schema and business logic in the core. When the contract changes, check an older phone against the new Hub and a newer phone against the old Hub. When storage changes, test upgrading a populated database or cached snapshot.
- Measure the affected operation before and after on the same device and data. For startup, measure time to usable Home. For animation, compare frame gaps in both themes. For a Hub feature, compare request count and elapsed time.
- During development, run the tests for the changed path and one relevant failure case. Expand to both clients for shared changes and use the release suites before packaging.

## Where things live

| Area | Start here |
| --- | --- |
| Desktop startup, session, windows, wallpaper | `main.js`, `preload.js`, `src/App.tsx`, `gnome-extension/neuron-desktop@neuron/extension.js` |
| Home, avatar, theme, command panels | `src/screens/Home.tsx`, `src/components/DesktopAvatar.tsx`, `src/components/HomeGrid.tsx`, `src/lib/theme.ts`, `src/styles.css`, `src/home/modules.tsx` |
| Desktop to Hub | `core-ipc.js`, `core-client.js`, `core/src/api.ts`, `core/src/server.ts` |
| Owner login, recovery, device pairing, backups | `core/src/auth.ts`, `devices.ts`, `backup.ts`, `backup-key.ts` in the same directory. Core uses SQLite and runs as the user's `neuron-core.service`. |
| Android | `neuron/lib/main.dart`, `neuron/lib/screens/`, `neuron/lib/src/look.dart`. Phone pairs by QR, remembers Hub addresses, and can show a cached Home snapshot offline. |

## Design and motion decisions

- Desktop and Android share the robot app icon, fonts and muted slate Light/Dark palette. The desktop follows System when selected. Use the app icon wherever the orb served as a logo, including Welcome and sign-in.
- Android native launch starts with a plain theme background. The in-app loading screen uses avatar artwork. Desktop Home uses the live `assets/avatar/neuron-v3.glb` with Dark and Light materials. A still poster covers startup and is the fallback without accelerated WebGL.
- Desktop Home uses a grid with movement near the avatar. Keep the head upright, both eyes visually matched and hover light subtle. The whole avatar floats six pixels vertically over five seconds. Reduced motion keeps it still.
- Keep room above and below the centered avatar at different window sizes. Opening the command ring preserves avatar size. Clicking the face plays Transform → Active, closing plays Return → Idle. Clicking empty space leaves a closed ring closed. Rapid reversal should continue from the current pose.

## Regressions and fixes

| Reported symptom | Fix and verification |
| --- | --- |
| Desktop Light startup briefly showed only the grid between poster and 3D. | Keep poster visible until the canvas is visible and has had a chance to paint. In the final desktop run, 0 blank frames out of 126 sampled in each theme. See `DesktopAvatar.tsx` and `e2e/signin/main.js`. |
| Recovery or account screen could appear on lock-screen wallpaper. | `main.js` captures only clear, visible Home, writes a plain theme colour for other scenes and discards a capture if the scene changes mid-flight. Verified with isolated wallpaper and GNOME checks. |
| Desktop request hung when the core disconnected mid-response. | `core-client.js` handles response error and incomplete close and enforces an overall deadline. Interrupted-response regression in `core/test/client.test.ts`. |
| Unreadable backup directory escaped the scheduled check. | `core/src/backup.ts` records the failure and lets the service continue. System reports the directory as unavailable. Verified by removing read permission from a temporary folder. |
| Android Home stayed stale or loading when secure storage failed. | Display the live Hub snapshot before saving. Handle cache read/write errors independently. Covered in `neuron/test/hub_screen_failures_test.dart`. |
| Removed phone reappeared when the next list refresh failed. | Remove the row after the Hub confirms removal and preserve the refresh error. Covered by the same Flutter failure tests. |
| Desktop hover lit pixels where click missed. | Hover and click share the live model hit test or poster alpha mask. Recheck a stationary pointer when the source changes. The 40 × 40 probe went from 27 mismatches to 0. |

## Verification and releases

- At the 1.8.8 release, 125 unit, 129 Electron end-to-end, 18 GNOME and 33 Flutter checks passed. Desktop lint/typecheck and Flutter analysis passed. The GNOME suite uses an isolated shell. Physical hot-corner hover and fresh OPPO launch timing were not measured in the final review.
- Desktop checks live in `package.json` under `test`, `e2e` and `e2e:gnome`. Mobile checks run from `neuron/` with `flutter analyze` and `flutter test`. See `core/test/` for backup, recovery and API regressions.
- For a release, bump `package.json`, the root versions in `package-lock.json` and `neuron/pubspec.yaml`. Increase the Android build number. From the root, run `npm run dist -- --x64 --config.directories.output=release/<version>` with the actual version.
- From `neuron/`, run `flutter build apk --release`. At 1.8.8, using `--no-pub` after tests left a stale integration-test plugin registration. The normal release command regenerated it. Copy `build/app/outputs/flutter-apk/app-release.apk` beside the DEB as `neuron_<version>_android.apk`.
- Packages are local under `release/<version>/` (Git-ignored). For 1.8.8, Ubuntu's simulated upgrade from 1.8.7 passed and the APK signer matched 1.8.7. That release used the local debug signer.

## Fixes packaged in 1.8.9

- Restore stages the database and Hub key before moving live files. A persisted rename journal and SQLite guard coordinate rollback on error or next core startup. Regression tests cover a blocked key destination, a failed rename and an interrupted restore. Manual backup tests now record file/directory read failures as the newest result. Shutdown also waits for a running scheduled backup.
- Desktop remembers the explicit theme for startup. Older profiles can recover their last known colour from the plain boot picture. Isolated GNOME tests kept the wallpaper and renderer in agreement in both opposite-theme combinations.
- Android splash swaps the decoded background, avatar and eyes together and preserves pulse progress. OPPO checks used a separate app ID with fresh pairing state. Home offers retry when Keystore is unavailable. Waiting for approval scrolls in landscape with enlarged text. Widget tests cover both themes and recovery.
- Local Android upgrades keep the 1.8.8 signer. For distribution, Gradle can load the intended keystore from ignored `neuron/android/key.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`). Relative keystore paths start in `neuron/android/`. Verify the signer before publishing. A differently signed APK cannot directly replace existing installs without a compatible signing lineage.
- Verification on 2026-12-11: 128 unit, 129 Electron, 24 GNOME and 37 Flutter checks passed, plus 10 VM power cuts. The OPPO test app was removed after six cold-start/theme-switch runs.

- Packaged desktop 1.8.9 (amd64) and Android 1.8.9+10 under `release/1.8.9/`. APT simulated the upgrade from 1.8.8. The universal APK passed signature and archive verification, and its signer matched the APK installed on the OPPO. Installation is manual.
