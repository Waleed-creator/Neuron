import 'package:flutter/services.dart' show PlatformException;
import 'package:material_ui/material_ui.dart';

import '../src/hub.dart';
import '../src/look.dart';
import '../src/slate_scaffold.dart';
import '../src/session.dart';
import 'forget_hub_button.dart';

/// The user's phones: remove another one (lost, sold), or unpair this one.
class DevicesScreen extends StatefulWidget {
  const DevicesScreen({super.key, required this.session, required this.onUnpaired});

  final Session session;
  final void Function(String message) onUnpaired;

  @override
  State<DevicesScreen> createState() => _DevicesScreenState();
}

class _DevicesScreenState extends State<DevicesScreen> {
  List? _devices;
  String? _problem;
  bool _working = false;
  bool _offline = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _guard(Future<void> Function() work) async {
    if (!mounted || _working) return;
    setState(() {
      _working = true;
      _offline = false;
    });
    try {
      await work();
      if (mounted) setState(() => _problem = null);
    } on PlatformException {
      if (mounted) setState(() => _problem = 'Unlock the phone to use its sign-in key, then pull down to retry.');
    } on Unpaired catch (e) {
      _leave(e.message);
    } on HubUnreachable {
      if (mounted) {
        setState(() {
          _offline = true;
          _problem = "Can't reach the Hub. Try again when this phone is on the home WiFi or Tailscale.";
        });
      }
    } on HubError catch (e) {
      if (mounted) setState(() => _problem = e.message);
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  Future<void> _load() => _guard(_fetchDevices);

  Future<void> _fetchDevices() async {
    final devices = (await widget.session.call('GET', '/v1/devices') as Map)['devices'] as List;
    if (mounted) setState(() => _devices = devices);
  }

  void _leave(String message) {
    if (!mounted) return;
    Navigator.of(context).popUntil((route) => route.isFirst);
    widget.onUnpaired(message);
  }

  Future<bool> _confirm(String title, String body, String action) async =>
      await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(title),
          content: Text(body),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Keep')),
            FilledButton(style: FilledButton.styleFrom(backgroundColor: context.look.bad, foregroundColor: context.look.onBad), onPressed: () => Navigator.pop(context, true), child: Text(action)),
          ],
        ),
      ) ??
      false;

  Future<void> _remove(Map device) async {
    if (!await _confirm('Remove ${device['name']}?', 'It stops working with NEURON at once. To use it again, pair it again from the computer.', 'Remove')) return;
    await _guard(() async {
      await widget.session.call('DELETE', '/v1/devices/${device['id']}');
      if (!mounted) return;
      setState(() => _devices = _devices?.where((d) => d['id'] != device['id']).toList());
      await _fetchDevices();
    });
  }

  Future<void> _unpairThis() async {
    if (!await _confirm('Unpair this phone?', 'It stops working with NEURON and forgets its key. You can pair it again from the computer.', 'Unpair')) return;
    await _guard(() async {
      await widget.session.call('DELETE', '/v1/devices/${widget.session.paired.deviceId}');
      _leave('This phone is no longer paired with NEURON.');
    });
  }

  @override
  Widget build(BuildContext context) => SlateScaffold(
        appBar: AppBar(title: const Text('Devices')),
        body: RefreshIndicator(
          onRefresh: _load,
          child: ListView(physics: const AlwaysScrollableScrollPhysics(), padding: const EdgeInsets.fromLTRB(16, 0, 16, 32), children: [
            if (_working) LinearProgressIndicator(color: context.look.accent, backgroundColor: context.look.surface2),
            if (_problem != null) ...[const SizedBox(height: 12), Notice(_problem!, problem: true)],
            const SectionTitle('Phones'),
            if (_devices != null)
              Card(
                child: Column(children: [
                  for (final (i, device as Map) in _devices!.indexed) ...[
                    if (i > 0) const Divider(),
                    ListTile(
                      title: Text(device['current'] == true ? '${device['name']} (this phone)' : '${device['name']}'),
                      subtitle: Text(
                        device['status'] == 'pending'
                            ? 'Waiting for approval'
                            : 'Paired ${dayTime(device['pairedAt'] as String)}'
                                '${device['lastSeenAt'] == null ? '' : ' · last connected ${dayTime(device['lastSeenAt'] as String)}'}',
                        style: TextStyle(color: context.look.muted),
                      ),
                      trailing: device['current'] == true ? null : TextButton(onPressed: _working ? null : () => _remove(device), child: const Text('Remove')),
                    ),
                  ],
                ]),
              ),
            const SectionTitle('This phone'),
            if (_offline)
              ForgetHubButton(onForget: _leave)
            else
              OutlinedButton.icon(
                onPressed: _working ? null : _unpairThis,
                icon: const Icon(Icons.link_off),
                label: const Text('Unpair this phone'),
                style: OutlinedButton.styleFrom(backgroundColor: context.look.surface, foregroundColor: context.look.bad, side: BorderSide(color: context.look.line), minimumSize: const Size.fromHeight(50)),
              ),
          ]),
        ),
      );
}
