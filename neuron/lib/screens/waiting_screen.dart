import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../src/hub.dart';
import '../src/look.dart';
import '../src/slate_scaffold.dart';
import '../src/session.dart';

/// A paired phone that waits until one of the user's other phones approves it.
class WaitingScreen extends StatefulWidget {
  const WaitingScreen({super.key, required this.session, required this.onApproved, required this.onUnpaired});

  final Session session;
  final VoidCallback onApproved;
  final void Function(String message) onUnpaired;

  @override
  State<WaitingScreen> createState() => _WaitingScreenState();
}

class _WaitingScreenState extends State<WaitingScreen> {
  static const _every = Duration(seconds: 4);
  Timer? _timer;
  bool _reachable = true;

  @override
  void initState() {
    super.initState();
    _check();
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _check() async {
    try {
      await widget.session.signIn();
      if (mounted) widget.onApproved();
      return;
    } on Unpaired catch (e) {
      if (mounted) widget.onUnpaired(e.message);
      return;
    } on HubUnreachable {
      if (mounted) setState(() => _reachable = false);
    } on HubError {
      if (mounted) setState(() => _reachable = true); // still waiting
    }
    if (mounted) _timer = Timer(_every, _check);
  }

  @override
  Widget build(BuildContext context) => SlateScaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Icon(Icons.phonelink_lock, size: 56, color: context.look.holo),
              const SizedBox(height: 20),
              Text('Waiting for approval', textAlign: TextAlign.center, style: TextStyle(fontSize: 24, fontWeight: FontWeight.w600, color: context.look.text)),
              const SizedBox(height: 10),
              Text(
                'Open NEURON on a phone that is already paired with ${widget.session.paired.hubName} and approve '
                '"${widget.session.paired.deviceName}". This asks again every few seconds.',
                textAlign: TextAlign.center,
                style: TextStyle(color: context.look.onBackdrop, fontSize: 15, height: 1.5),
              ),
              const SizedBox(height: 24),
              if (!_reachable) const Notice("Can't reach the Hub right now. Still trying.", problem: true, icon: Icons.cloud_off),
            ]),
          ),
        ),
      );
}
