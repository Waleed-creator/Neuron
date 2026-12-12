# NEURON project memory

## Baseline

Latest packaged release is [1.9.1](#release-191) (Android build 12). At packaging on 2026-12-12, Ubuntu and the connected OPPO both reported 1.9.0 (Android build 11).

## Adding features

- Start from one user action and its expected result on desktop and phone. Use the map below to trace just that path and its callers. Keep chat updates short and record new decisions or measurements once here.
- For shared Hub behaviour, reuse the API schema and business logic in the core. When the contract changes, check an older phone against the new Hub and a newer phone against the old Hub. When storage changes, test upgrading a populated database or cached snapshot.
- Measure the affected operation before and after on the same device and data. For startup, measure time to usable Home. For animation, compare frame gaps in both themes. For a Hub feature, compare request count and elapsed time.
- During development, run the tests for the changed path and one relevant failure case. Expand to both clients for shared changes and use the release suites before packaging.

## Where things live

| Area | Start here |
| --- | --- |
| Desktop startup, session, windows, wallpaper | `main.js`, `preload.js`, `src/App.tsx`, `gnome-extension/neuron-desktop@neuron/extension.js` |
| Home, avatar, theme | `src/screens/Home.tsx`, `src/components/DesktopAvatar.tsx`, `src/components/HomeGrid.tsx`, `src/lib/theme.ts`, `src/styles.css` |
| Master Window and tools | `master-host.js`, `src/home/NativeMaster.tsx`, `src/home/MasterWindow.tsx`, `src/home/modules.tsx`, `src/home/features/`, `neuron/lib/screens/master_window.dart` |
| Extension descriptors and catalog | `neuron/assets/tools/catalog.json`, `shared/extensions.ts`, `core/src/extensions.ts`, `neuron/lib/src/tool_library.dart` |
| Desktop to Hub | `core-ipc.js`, `core-client.js`, `core/src/api.ts`, `core/src/server.ts` |
| Owner login, recovery, device pairing, backups | `core/src/auth.ts`, `devices.ts`, `backup.ts`, `backup-key.ts` in the same directory. Core uses SQLite and runs as the user's `neuron-core.service`. |
| Android | `neuron/lib/main.dart`, `neuron/lib/screens/`, `neuron/lib/src/look.dart`. Phone pairs by QR, remembers Hub addresses, and can show a cached Home snapshot offline. |

## Design and motion decisions

- Desktop and Android share the robot app icon, fonts and muted slate Light/Dark palette. The desktop follows System when selected. Use the app icon wherever the orb served as a logo, including Welcome and sign-in.
- Android native launch starts with a plain theme background. The in-app loading screen uses avatar artwork. Desktop Home uses the live `assets/avatar/neuron-v3.glb` with Dark and Light materials. A still poster covers startup and is the fallback without accelerated WebGL.
- Desktop Home uses a grid with movement near the avatar. Keep the head upright, both eyes visually matched and hover light subtle. The whole avatar floats six pixels vertically over five seconds. Reduced motion keeps it still.
- Keep room above and below the centered avatar. On desktop, clicking the face pauses floating and plays Transform → Active in place. Keep the avatar at Home size throughout. The window opens from the mouth and returns there on close. Resume input only after both the window and Return → Idle finish.

## Master Window (1.9.0)

- In 1.9.0 Electron moved the existing `WebContentsView` between the desktop and one ordinary, initially maximized window. GNOME must leave the Master Window movable and resizable. Minimize preserves its state. Only clear Home may be captured for wallpaper. Android moves the themed avatar artwork into the header and uses the same four destinations.
- My Tools holds Devices, System and Activity where permitted. Desktop Settings, Security, Lock and Sign out live in the account menu. Desktop features load independently. Explore searches the catalog, Manage controls each installed extension and About shows the app version.
- Version 1 descriptors display selected Hub status fields. Backup Summary and Runtime Inspector ship with the app. A compatible higher-version descriptor in the Hub's `extensions/<id>.json` is available to signed-in clients through `GET /v1/extensions`. Install, enable and update choices are local to each client. Older Hubs fall back to the bundled catalog. Desktop shortcuts operate while NEURON has focus.
- The Master Window replaces the seven avatar buttons and their separate panels. Use `e2e/signin/main.js` for desktop input and wallpaper regressions, `e2e/gnome/session.sh` for native window behaviour and `neuron/test/hub_screen_failures_test.dart` for Android navigation and extension regressions.

| 1.9.0 symptom | Cause and fix |
| --- | --- |
| First desktop Dark open had a 66.6 ms frame gap. | A GPU trace showed My Tools being painted for the first time during Transform. Prepare it offscreen while Home is idle, keep it inert, reuse compositor layers and skip redundant grid resizes. |
| Closing after idle could leave the avatar unclickable. | A native close sends no input to reset the idle timer. Pause the looping Idle pose only. Verify Return restores focus after an idle close and accepts another click after closing mid-Transform. |
| First Android Dark open and close stuttered. | Prepare the layout after the first Home paint, reveal it by clipping, animate a fixed-size avatar and use the Material ripple press effect. During Return, consume Back and keep avatar taps disabled. |
| An available extension update could disappear during refresh, and a removed pin could reappear after reinstall. | Keep the last catalog visible until the Hub replies. Store each extension's pin with its installation, preserve it across disable/update and clear it on reinstall. Continue reading legacy pins. |

- Physical OPPO CPH2219, isolated release-mode UI fixture, synthetic data, 4 opens and 4 closes in each theme per run. Before fixes the first Dark open/close showed 66.7/116.2 ms gaps. In two fresh installs starting in opposite themes, the largest interval between successive Flutter frame starts was 17.4 ms across 32 transitions. These are animation intervals; first visible response is a separate measurement. Test package removed, production package still 1.8.9.
- Final validation: 129 unit, 127 Electron, 23 GNOME and 39 Flutter checks passed, plus lint, typecheck, Flutter analysis and debug APK build. At 1366×768, two fresh offscreen desktop profiles in opposite theme order (16 opens total) measured maximum gaps of 33.4 ms Dark and 16.8 ms Light. This excludes native compositor handoff; isolated GNOME verified native maximize/move/resize/minimize/close/reopen. Splash to 3D had zero blank samples in Light (133) and Dark (148).

### Desktop Master Window (1.9.1)

- Moving the Home renderer into the tool window made the avatar jump. Resized Explore vanished at full size on close. Home now keeps its single model and preloads a separate tools window. Settings syncs through storage events. Account actions go back to Home.
- `src/home/motion.ts` measures the V3 mouth at 50% across and 63.5% down the avatar. Recheck this if the camera or model changes. Ship `gnome-extension/neuron-desktop@neuron/masterMotion.js` with Electron. GNOME reveals the maximized window with a clip, reverses an interrupted reveal and shrinks the live window from its current bounds across monitors. Standalone Electron uses an in-memory frame for close.
- Run `NEURON_TEST_SECOND_MONITOR=1 e2e/gnome/run.sh` after building. In Light and Dark, `e2e/gnome/mouth.py` checks the four edges against the measured mouth and the moved 620×390 Explore window. GNOME 50.1 on two virtual monitors sampled movement at a median 17 ms in both directions, with a maximum gap of 24 ms. Standalone Electron also passed Explore, close and quick reversal in both themes.

### Android launch (1.9.1)

- On cold start, open My Tools after reading local pairing. The loading avatar moves directly into the header. Touch, focus and Back become available after the transition. Resume keeps the current section. Desktop still opens from the avatar.
- Refresh the Hub in the background. Label saved data with its update time and offer Retry when offline. A new phone opens the QR scanner from Connect Hub. Persist pending approval across restart. Older pairing records continue to work.
- In Light and Dark widget tests with a stalled Hub, 1.9.0 still needed a tap at 4.6 s. The new window accepted input by 1.86 s of simulated time. See `neuron/test/master_startup_test.dart` for docking, reduced motion, cache, reconnect and approval checks.
- On the OPPO CPH2219, full-screen fading had 49.8 ms (Light) and 66.4 ms (Dark) Flutter frame-start gaps. Revealing the prepared window with a clip and reusing both themes reduced the worst gap to 33.1 ms on the first Light start and at most 16.7 ms on the other three. Four unpaired cold starts used an isolated release fixture, twice per theme. Each landed on My Tools with Connect Hub. The fixture was removed. All 46 Flutter tests and static analysis passed.

## Regressions and fixes

### Local fixes after 1.9.1

- The Hub ignores impossible UTC dates in backup names without deleting the files. System and scheduled backups still work. An unreadable extension file now leaves the bundled version and other updates available. Refresh picks up the file once it is readable again.
- On Android, removing the last phone can leave the Hub unreachable. Offline Home, Devices and Waiting offer **Forget Hub** with confirmation. This clears only the phone’s pairing, cache, tool preferences and key. Remove any remaining row on the computer. Retry failed cleanup before scanning again.
- If a QR was accepted but the phone could not save it, **Retry save** reuses the accepted device ID, key and approval status while the app stays open. Pulling down in Explore or Manage now refreshes the catalog. My Tools refreshes Hub status.
- In a 568×320 desktop window, Ctrl+K scrolls the selected row into view. While showing a QR, two timer ticks during a slow reply now issue one Devices request instead of two. The countdown continues. A manual change queues one fresh read and discards the older reply.
- Verified with 131 unit, 137 Electron, 35 isolated GNOME and 60 Flutter checks, plus lint, typecheck and Flutter analysis. Light and Dark passed on desktop and in Flutter widget tests. Android storage and key failures were simulated. No phone install or package update.

### Earlier fixes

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

## Release 1.9.0

- Packaged the Master Window and extension library for Ubuntu amd64 and Android (build 11) under `release/1.9.0/`. APT simulated the desktop upgrade from 1.8.9 and the Hub extracted from the DEB reported healthy at 1.9.0. The universal release APK passed archive and signature verification and matched the signer installed on the OPPO (1.8.9, build 10). Both installers were handed to Waleed for manual installation.

## Release 1.9.1

- Packaged the desktop mouth transition and Android automatic My Tools launch in `release/1.9.1/` for manual installation. APT simulated the upgrade from 1.9.0. The extracted DEB included the GNOME motion module and its Hub reported healthy at 1.9.1. The universal APK (build 12) passed integrity and signature checks using the same local debug signer as the OPPO. Release checks passed with 129 unit tests, 46 Flutter tests and Flutter analysis.
- Android automatic launch was committed in `12f7884` and first packaged in 1.9.1. Before the version bump, 127 Electron and 35 GNOME checks passed, including interrupted close, minimized-window input blocking, theme sync and Sign out. Keep the installers outside Git. The desktop release needs both `master-host.js` and the matching GNOME extension.
