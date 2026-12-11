import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'screens/home_screen.dart';
import 'screens/pair_screen.dart';
import 'screens/splash_screen.dart';
import 'screens/waiting_screen.dart';
import 'src/device_key.dart';
import 'src/look.dart';
import 'src/session.dart';
import 'src/slate_scaffold.dart';
import 'src/store.dart';

// NEURON on a family phone: pairs with the Hub (the home computer) from its QR, then shows the
// Hub's state and activity, and approves new phones (Phase 4, Module 7).
// The look follows Android's own dark-mode setting, also while NEURON is open: Light or Dark,
// as on the desktop (lib/src/look.dart). Android's splash follows it too (res/values-night).
void main() => runApp(const NeuronApp());

class NeuronApp extends StatefulWidget {
  const NeuronApp({super.key});

  @override
  State<NeuronApp> createState() => _NeuronAppState();
}

class _NeuronAppState extends State<NeuronApp> {
  static const _store = Store();
  static const _key = KeystoreKey();

  // Like the desktop's "Securing your session…", the start-up screen stays until the phone is
  // ready: for a paired phone, until the Hub's first answer (or until it is clear the Hub cannot
  // be reached). It stays at least 1.5 s, so the avatar is visible, and at most 4 s, because the home
  // computer may be off; the page underneath then shows what the Hub said last.
  static const _splashAtLeast = Duration(milliseconds: 1500);
  static const _splashAtMost = Duration(seconds: 4);

  bool _loading = true;
  bool _storageUnavailable = false;
  Session? _session;
  bool _waiting = false;
  String? _notice;
  final _splashTimers = <Timer>[];
  bool _splashLongEnough = false, _splashTooLong = false, _homeReady = false;
  bool _splashFading = false, _splashGone = false;

  @override
  void initState() {
    super.initState();
    // Both limits count from the first frame, when the loading screen appears.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _splashTimers.addAll([
        Timer(_splashAtLeast, () => _endSplashWhenReady(longEnough: true)),
        Timer(_splashAtMost, () => _endSplashWhenReady(tooLong: true)),
      ]);
    });
    _readPairing();
  }

  Future<void> _readPairing() async {
    try {
      final paired = await _store.paired().timeout(_splashAtMost);
      if (!mounted) return;
      setState(() {
        _session = paired == null ? null : Session(paired, _key);
        _storageUnavailable = false;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _storageUnavailable = true;
        _loading = false;
      });
    }
    _endSplashWhenReady();
  }

  void _retryStorage() {
    if (_loading) return;
    setState(() => _loading = true);
    _readPairing();
  }

  @override
  void dispose() {
    for (final timer in _splashTimers) {
      timer.cancel();
    }
    super.dispose();
  }

  void _endSplashWhenReady({bool longEnough = false, bool tooLong = false, bool homeReady = false}) {
    _splashLongEnough |= longEnough;
    _splashTooLong |= tooLong;
    _homeReady |= homeReady;
    if (!mounted || _loading || _splashFading || !_splashLongEnough) return;
    if (_session == null || _waiting || _homeReady || _splashTooLong) setState(() => _splashFading = true);
  }

  Future<void> _paired(Paired paired, String status) async {
    await _store.savePaired(paired);
    setState(() {
      _session = Session(paired, _key);
      _waiting = status == 'pending';
      _notice = null;
    });
  }

  // The Hub no longer takes this phone, or the user unpaired it: forget everything.
  Future<void> _unpaired(String message) async {
    await _store.clear();
    await _key.delete();
    if (!mounted) return;
    setState(() {
      _session = null;
      _waiting = false;
      _notice = message;
    });
  }

  @override
  Widget build(BuildContext context) {
    final session = _session;
    final page = _storageUnavailable
        ? SlateScaffold(
            body: SafeArea(child: Center(child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                const Text('Couldn’t read the saved pairing on this phone.', textAlign: TextAlign.center),
                const SizedBox(height: 16),
                FilledButton(onPressed: _loading ? null : _retryStorage, child: Text(_loading ? 'Reading…' : 'Try again')),
              ]),
            ))),
          )
        : _loading
        ? null
        : session == null
        ? PairScreen(deviceKey: _key, onPaired: _paired, notice: _notice, cameraEnabled: _splashGone)
        : _waiting
        ? WaitingScreen(session: session, onApproved: () => setState(() => _waiting = false), onUnpaired: _unpaired)
        : HomeScreen(
            session: session,
            store: _store,
            onUnpaired: _unpaired,
            onPending: () => setState(() => _waiting = true),
            onReady: () => _endSplashWhenReady(homeReady: true),
          );
    return MaterialApp(
      title: 'NEURON',
      debugShowCheckedModeBanner: false,
      theme: neuronTheme(lightLook),
      darkTheme: neuronTheme(darkLook),
      themeMode: ThemeMode.system,
      themeAnimationDuration: Duration.zero,
      // The page loads under the start-up screen, which then fades away.
      home: Stack(
        children: [
          if (page != null)
            Positioned.fill(
              key: const ValueKey('page'),
              child: Offstage(offstage: !_splashFading, child: page),
            ),
          if (!_splashGone)
            Positioned.fill(
              key: const ValueKey('splash'), // the page appearing under it must not restart it
              child: IgnorePointer(
                ignoring: _splashFading,
                child: AnimatedOpacity(
                  opacity: _splashFading ? 0 : 1,
                  duration: const Duration(milliseconds: 400),
                  onEnd: () => setState(() => _splashGone = true),
                  child: const SplashScreen(),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
