import 'dart:async';
import 'dart:ui' as ui;

import 'package:material_ui/material_ui.dart';

import 'screens/home_screen.dart';
import 'screens/pair_screen.dart';
import 'screens/splash_screen.dart';
import 'screens/waiting_screen.dart';
import 'src/device_key.dart';
import 'src/look.dart';
import 'src/session.dart';
import 'src/store.dart';

// NEURON on a family phone: pairs with the Hub (the home computer) from its QR, then shows the
// Hub's state and activity, and approves new phones (Phase 4, Module 7).
// The start-up orb's shader is compiled and the phone's look is read before the first frame,
// while Android still shows its own plain splash; without the shader the start-up screen just
// has no orb.
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final (orb, palette) = await (
    ui.FragmentProgram.fromAsset('shaders/orb.frag').then<ui.FragmentProgram?>((p) => p, onError: (Object _) => null),
    const Store().palette(),
  ).wait;
  runApp(NeuronApp(orb: orb, palette: palette));
  unawaited(splashLook(palette.name)); // again at every start, in case Android forgot it
}

class NeuronApp extends StatefulWidget {
  const NeuronApp({super.key, this.orb, this.palette = Palette.cyan});

  final ui.FragmentProgram? orb;
  final Palette palette;

  @override
  State<NeuronApp> createState() => _NeuronAppState();
}

class _NeuronAppState extends State<NeuronApp> {
  static const _store = Store();
  static const _key = KeystoreKey();

  // Like the desktop's "Securing your session…", the start-up screen stays until the phone is
  // ready: for a paired phone, until the Hub's first answer (or until it is clear the Hub cannot
  // be reached). It stays at least 1.5 s, so its orb is seen, and at most 4 s, because the home
  // computer may be off; the page underneath then shows what the Hub said last.
  static const _splashAtLeast = Duration(milliseconds: 1500);
  static const _splashAtMost = Duration(seconds: 4);

  late Palette _palette = widget.palette;
  bool _loading = true;
  Session? _session;
  bool _waiting = false;
  String? _notice;
  final _splashTimers = <Timer>[];
  bool _splashLongEnough = false, _splashTooLong = false, _homeReady = false;
  bool _splashFading = false, _splashGone = false;

  @override
  void initState() {
    super.initState();
    // Both limits count from the first frame, when the orb is on screen.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _splashTimers.addAll([
        Timer(_splashAtLeast, () => _endSplashWhenReady(longEnough: true)),
        Timer(_splashAtMost, () => _endSplashWhenReady(tooLong: true)),
      ]);
    });
    _store
        .paired()
        .then(
          (paired) => setState(() {
            _session = paired == null ? null : Session(paired, _key);
            _loading = false;
          }),
          onError: (Object _) => setState(() => _loading = false),
        )
        .whenComplete(_endSplashWhenReady);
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

  // A look chosen in the Theme sheet: shown at once and kept; Android's own splash follows it
  // from the next start.
  void _choose(Palette palette) {
    setState(() => _palette = palette);
    _store.savePalette(palette);
    splashLook(palette.name);
  }

  // The Hub no longer takes this phone, or the user unpaired it: forget everything but the look.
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
    final page = _loading
        ? null
        : session == null
        ? PairScreen(deviceKey: _key, onPaired: _paired, notice: _notice)
        : _waiting
        ? WaitingScreen(session: session, onApproved: () => setState(() => _waiting = false), onUnpaired: _unpaired)
        : HomeScreen(
            session: session,
            store: _store,
            onUnpaired: _unpaired,
            onPending: () => setState(() => _waiting = true),
            onReady: () => _endSplashWhenReady(homeReady: true),
            onTheme: _choose,
          );
    return MaterialApp(
      title: 'NEURON',
      debugShowCheckedModeBanner: false,
      theme: neuronTheme(_palette.look),
      themeAnimationDuration: Duration.zero,
      // The page loads under the start-up screen, which then fades away.
      home: Stack(
        children: [
          if (page != null) Positioned.fill(key: const ValueKey('page'), child: page),
          if (!_splashGone)
            Positioned.fill(
              key: const ValueKey('splash'), // the page appearing under it must not restart it
              child: IgnorePointer(
                ignoring: _splashFading,
                child: AnimatedOpacity(
                  opacity: _splashFading ? 0 : 1,
                  duration: const Duration(milliseconds: 400),
                  onEnd: () => setState(() => _splashGone = true),
                  child: SplashScreen(orb: widget.orb),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
