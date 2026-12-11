import 'package:material_ui/material_ui.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../src/device_key.dart';
import '../src/hub.dart';
import '../src/look.dart';
import '../src/slate_scaffold.dart';
import '../src/pairing_link.dart';
import '../src/session.dart';

/// First screen of an unpaired phone: the camera reads the pairing QR from the desktop.
class PairScreen extends StatefulWidget {
  const PairScreen({super.key, required this.deviceKey, required this.onPaired, this.notice, this.cameraEnabled = true});

  final DeviceKey deviceKey;
  final bool cameraEnabled;
  final Future<void> Function(Paired paired, String status) onPaired;

  /// Why the phone is here again (it was removed, for example).
  final String? notice;

  @override
  State<PairScreen> createState() => _PairScreenState();
}

class _PairScreenState extends State<PairScreen> {
  final _scanner = MobileScannerController(formats: const [BarcodeFormat.qrCode], detectionSpeed: DetectionSpeed.noDuplicates);
  bool _busy = false;
  String? _message;
  bool _problem = false;

  @override
  void initState() {
    super.initState();
    _message = widget.notice;
  }

  @override
  void dispose() {
    _scanner.dispose();
    super.dispose();
  }

  void _say(String message, {bool problem = false}) => setState(() {
        _message = message;
        _problem = problem;
      });

  Future<void> _found(BarcodeCapture capture) async {
    if (_busy) return;
    final raw = capture.barcodes.map((b) => b.rawValue).whereType<String>().firstOrNull;
    if (raw == null) return;
    final link = PairingLink.parse(raw);
    if (link == null) return _say('This is not a NEURON pairing code.', problem: true);
    setState(() => _busy = true);
    _say('Pairing with ${link.hubName}…');
    await _scanner.stop();
    try {
      final (paired, status) = await pairWith(link, widget.deviceKey, await phoneName());
      await widget.onPaired(paired, status);
    } on HubError catch (e) {
      _again(e.code == 'pairing_expired' ? 'This code has run out or was already used. Show a new one on the computer.' : e.message);
    } on HubUnreachable catch (e) {
      _again(e.wrongKey
          ? 'A computer answered, but not the one that showed this code.'
          : 'Could not reach ${link.hubName}. Is this phone on the same WiFi as the computer, or on Tailscale?');
    } catch (e) {
      _again('Pairing did not work: $e');
    }
  }

  void _again(String message) {
    if (!mounted) return;
    setState(() => _busy = false);
    _say(message, problem: true);
    _scanner.start();
  }

  @override
  Widget build(BuildContext context) => SlateScaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 24, 20, 20),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text('Pair with NEURON', style: TextStyle(fontSize: 26, fontWeight: FontWeight.w600, color: context.look.text)),
              const SizedBox(height: 8),
              Text('On the computer, open NEURON, then Devices, then Show a pairing code. Point the camera at the code.',
                  style: TextStyle(color: context.look.onBackdrop, fontSize: 15, height: 1.5)),
              const SizedBox(height: 20),
              Expanded(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(18),
                  child: DecoratedBox(
                    decoration: BoxDecoration(color: context.look.surface, border: Border.all(color: context.look.line)),
                    child: !widget.cameraEnabled ? const SizedBox.expand() : MobileScanner(
                      controller: _scanner,
                      onDetect: _found,
                      errorBuilder: (context, error) => Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Text(
                            error.errorCode == MobileScannerErrorCode.permissionDenied
                                ? 'NEURON needs the camera to read the pairing code. Allow it in the phone\'s settings.'
                                : 'The camera did not start: ${error.errorCode.name}.',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: context.look.muted),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              if (_busy) LinearProgressIndicator(color: context.look.accent, backgroundColor: context.look.surface2),
              if (_message != null) ...[const SizedBox(height: 12), Notice(_message!, problem: _problem)],
            ]),
          ),
        ),
      );
}
