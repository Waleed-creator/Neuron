import 'package:material_ui/material_ui.dart';

import 'screens/home_screen.dart';
import 'screens/pair_screen.dart';
import 'screens/waiting_screen.dart';
import 'src/device_key.dart';
import 'src/look.dart';
import 'src/session.dart';
import 'src/store.dart';

// NEURON on a family phone: pairs with the Hub (the home computer) from its QR, then shows the
// Hub's state and activity, and approves new phones (Phase 4, Module 7).
void main() => runApp(const NeuronApp());

class NeuronApp extends StatefulWidget {
  const NeuronApp({super.key});

  @override
  State<NeuronApp> createState() => _NeuronAppState();
}

class _NeuronAppState extends State<NeuronApp> {
  static const _store = Store();
  static const _key = KeystoreKey();

  bool _loading = true;
  Session? _session;
  bool _waiting = false;
  String? _notice;

  @override
  void initState() {
    super.initState();
    _store.paired().then(
          (paired) => setState(() {
            _session = paired == null ? null : Session(paired, _key);
            _loading = false;
          }),
          onError: (Object _) => setState(() => _loading = false),
        );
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
    return MaterialApp(
      title: 'NEURON',
      debugShowCheckedModeBanner: false,
      theme: neuronTheme,
      home: _loading
          ? const Scaffold(body: Center(child: CircularProgressIndicator()))
          : session == null
              ? PairScreen(deviceKey: _key, onPaired: _paired, notice: _notice)
              : _waiting
                  ? WaitingScreen(session: session, onApproved: () => setState(() => _waiting = false), onUnpaired: _unpaired)
                  : HomeScreen(
                      session: session,
                      store: _store,
                      onUnpaired: _unpaired,
                      onPending: () => setState(() => _waiting = true),
                    ),
    );
  }
}
