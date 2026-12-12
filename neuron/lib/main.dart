import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'screens/home_screen.dart';
import 'screens/master_window.dart';
import 'screens/pair_screen.dart';
import 'screens/splash_screen.dart';
import 'screens/waiting_screen.dart';
import 'src/device_key.dart';
import 'src/look.dart';
import 'src/session.dart';
import 'src/store.dart';

void main() => runApp(const NeuronApp());

class NeuronApp extends StatefulWidget {
  const NeuronApp({
    super.key,
    this.store = const Store(),
    this.createSession = Session.new,
  });
  final Store store;
  final Session Function(Paired, DeviceKey) createSession;

  @override
  State<NeuronApp> createState() => _NeuronAppState();
}

class _NeuronAppState extends State<NeuronApp> {
  static const _key = KeystoreKey();
  static final _lightTheme = neuronTheme(lightLook);
  static final _darkTheme = neuronTheme(darkLook);
  final _navigator = GlobalKey<NavigatorState>();
  Timer? _minimum;
  bool _minimumElapsed = false, _loading = true, _splashGone = false;
  bool _storageUnavailable = false;
  Session? _session;
  String? _notice;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        _minimum = Timer(
          const Duration(milliseconds: 1500),
          () => setState(() => _minimumElapsed = true),
        );
      }
    });
    _readPairing();
  }

  Future<void> _readPairing() async {
    try {
      final paired = await widget.store.paired().timeout(
        const Duration(seconds: 4),
      );
      if (!mounted) return;
      setState(() {
        _session = paired == null ? null : widget.createSession(paired, _key);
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
  }

  @override
  void dispose() {
    _minimum?.cancel();
    super.dispose();
  }

  void _connect(BuildContext context) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (route) => PairScreen(
          deviceKey: _key,
          onPaired: (paired, status) async {
            final saved = paired.copyWith(pendingApproval: status == 'pending');
            await widget.store.savePaired(saved);
            if (!mounted || !route.mounted) return;
            Navigator.of(route).pop();
            setState(() {
              _session = widget.createSession(saved, _key);
              _notice = null;
            });
          },
        ),
      ),
    );
  }

  Future<void> _approval(Session session, bool pending) async {
    if (_session != session || session.paired.pendingApproval == pending) {
      return;
    }
    if (pending) _navigator.currentState?.popUntil((route) => route.isFirst);
    final paired = session.paired.copyWith(pendingApproval: pending);
    setState(() {
      _notice = null;
      session.paired = paired;
    });
    try {
      await widget.store.savePaired(paired);
    } on Exception {
      if (mounted && _session == session) {
        setState(
          () => _notice = 'Could not save the approval status on this phone.',
        );
      }
    }
  }

  Future<void> _unpaired(String message) async {
    _navigator.currentState?.popUntil((route) => route.isFirst);
    await widget.store.clear();
    await _key.delete();
    if (!mounted) return;
    setState(() {
      _session = null;
      _notice = message;
    });
  }

  Widget _workspace(BuildContext context) {
    final session = _session;
    if (session != null && !session.paired.pendingApproval) {
      return HomeScreen(
        key: ObjectKey(session),
        session: session,
        store: widget.store,
        showAvatar: _splashGone,
        notice: _notice,
        onUnpaired: _unpaired,
        onPending: () => _approval(session, true),
      );
    }
    if (session != null) {
      return WaitingScreen(
        key: ObjectKey(session),
        session: session,
        store: widget.store,
        showAvatar: _splashGone,
        notice: _notice,
        onApproved: () => _approval(session, false),
        onUnpaired: _unpaired,
      );
    }
    return MobileMaster(
      store: widget.store,
      showAvatar: _splashGone,
      notices: [
        if (_notice != null) Notice(_notice!, problem: true),
        if (_storageUnavailable) ...[
          const Notice(
            'Couldn’t read the saved pairing on this phone.',
            problem: true,
          ),
          FilledButton(
            onPressed: _loading
                ? null
                : () {
                    setState(() => _loading = true);
                    _readPairing();
                  },
            child: Text(_loading ? 'Reading…' : 'Try again'),
          ),
        ] else if (!_loading)
          FilledButton.icon(
            icon: const Icon(Icons.qr_code_scanner),
            label: const Text('Connect Hub'),
            onPressed: () => _connect(context),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final leaving = _minimumElapsed && !_loading;
    return MaterialApp(
      navigatorKey: _navigator,
      title: 'NEURON',
      debugShowCheckedModeBanner: false,
      theme: _lightTheme,
      darkTheme: _darkTheme,
      themeMode: ThemeMode.system,
      themeAnimationDuration: Duration.zero,
      home: Stack(
        fit: StackFit.expand,
        children: [
          ExcludeSemantics(
            excluding: !_splashGone,
            child: ExcludeFocus(
              excluding: !_splashGone,
              child: IgnorePointer(
                ignoring: !_splashGone,
                child: Builder(builder: _workspace),
              ),
            ),
          ),
          if (!_splashGone)
            SplashScreen(
              leaving: leaving,
              onFinished: () => setState(() => _splashGone = true),
            ),
        ],
      ),
    );
  }
}
