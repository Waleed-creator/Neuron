import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../src/hub.dart';
import '../src/look.dart';
import '../src/session.dart';
import '../src/store.dart';
import 'devices_screen.dart';

/// A paired phone's home: phones waiting for approval, the Hub's state and its activity. When
/// the Hub cannot be reached it says so and shows what the Hub said last.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.session, required this.store, required this.onUnpaired, required this.onPending, this.onReady, required this.onTheme});

  final Session session;
  final Store store;
  final void Function(String message) onUnpaired;
  final VoidCallback onPending;

  /// Called once, when the first refresh is over: the Hub answered, or it could not be reached.
  final VoidCallback? onReady;

  /// The user chose a look in the Theme sheet.
  final ValueChanged<Palette> onTheme;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  static const _every = Duration(seconds: 30);
  Map<String, dynamic>? _snapshot;
  bool _offline = false;
  String? _problem;
  Timer? _timer;
  Timer? _retry;
  Future<void>? _refreshing; // one refresh at a time: the timer, a retry and a pull can meet
  // Refreshes in a row that missed the Hub. It starts at 1, so before the first answer a miss
  // shows at once; after an answer, one miss is retried quietly (common on a weak mobile network).
  int _misses = 1;

  Session get _session => widget.session;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.store.snapshot().then((s) {
      if (mounted && _snapshot == null) setState(() => _snapshot = s);
    });
    _refresh().whenComplete(() => widget.onReady?.call());
    _timer = Timer.periodic(_every, (_) => _refresh());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    _retry?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _refresh();
  }

  /// Runs [work] against the Hub; what goes wrong ends up on the page. A [quiet] refresh that
  /// misses the Hub once tries again in a few seconds before it says the Hub is out of reach.
  Future<void> _guard(Future<void> Function() work, {bool quiet = false}) async {
    try {
      await work();
    } on Unpaired catch (e) {
      widget.onUnpaired(e.message);
    } on HubUnreachable {
      if (quiet && ++_misses < 2) {
        _retry?.cancel();
        _retry = Timer(const Duration(seconds: 5), _refresh);
      } else if (mounted) {
        setState(() => _offline = true);
      }
    } on HubError catch (e) {
      if (e.code == 'pending') return widget.onPending();
      if (mounted) setState(() => _problem = e.message);
    }
  }

  Future<void> _refresh() => _refreshing ??= _guard(() async {
        final system = await _session.call('GET', '/v1/system');
        final learned = _session.learnAddresses((system as Map)['addresses']);
        if (learned != null) await widget.store.savePaired(learned);
        List? activity; // only the owner and admins may see it
        try {
          activity = (await _session.call('GET', '/v1/activity') as Map)['entries'] as List;
        } on HubError catch (e) {
          if (e.status != 403) rethrow;
        }
        final approvals = (await _session.call('GET', '/v1/approvals') as Map)['devices'] as List;
        final snapshot = <String, dynamic>{
          'system': system,
          'activity': activity,
          'approvals': approvals,
          'at': DateTime.now().toUtc().toIso8601String(),
          'via': _session.hub.reachedAt,
        };
        await widget.store.saveSnapshot(snapshot);
        _misses = 0;
        if (mounted) {
          setState(() {
            _snapshot = snapshot;
            _offline = false;
            _problem = null;
          });
        }
      }, quiet: true).whenComplete(() => _refreshing = null);

  Future<void> _decide(Map device, bool approve) => _guard(() async {
        final id = device['id'] as String;
        await _session.call('POST', '/v1/approvals/$id', body: {'approve': approve, 'signature': await _session.approvalSignature(id, approve)});
        await _refreshing; // one that began before this answer would show the old list
        await _refresh();
      });

  @override
  Widget build(BuildContext context) {
    final snapshot = _snapshot;
    final system = snapshot?['system'] as Map?;
    final activity = snapshot?['activity'] as List?;
    final approvals = _offline ? const [] : (snapshot?['approvals'] as List? ?? const []);
    final via = snapshot?['via'] as String?;
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('NEURON', style: TextStyle(fontWeight: FontWeight.w600, letterSpacing: 1)),
          Text(_session.paired.hubName, style: TextStyle(fontSize: 13, color: context.look.muted)),
        ]),
        actions: [
          IconButton(
            tooltip: 'Theme',
            icon: const Icon(Icons.palette_outlined),
            onPressed: () => showModalBottomSheet<void>(context: context, showDragHandle: true, builder: (_) => ThemeSheet(choose: widget.onTheme)),
          ),
          IconButton(
            tooltip: 'Devices',
            icon: const Icon(Icons.devices_other),
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(
              builder: (_) => DevicesScreen(session: _session, onUnpaired: widget.onUnpaired),
            )),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _refresh,
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 32), children: [
          if (_offline)
            Notice(
              "Can't reach the Hub. ${snapshot == null ? 'Nothing to show yet.' : 'This is what it said at ${dayTime(snapshot['at'] as String)}.'}",
              problem: true,
              icon: Icons.cloud_off,
            )
          else if (via != null)
            Notice('Connected at $via, ${isVpnAddress(via) ? 'through Tailscale' : 'on the home network'}.', icon: Icons.cloud_done),
          if (_problem != null) ...[const SizedBox(height: 10), Notice(_problem!, problem: true)],
          for (final device in approvals) ...[const SizedBox(height: 12), _Approval(device as Map, decide: _decide)],
          if (system != null) ...[const SectionTitle('Hub'), _HubCard(system)],
          if (activity != null) ...[const SectionTitle('Activity'), _ActivityCard(activity)],
          if (snapshot == null && !_offline) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
        ]),
      ),
    );
  }
}

class _Approval extends StatelessWidget {
  const _Approval(this.device, {required this.decide});

  final Map device;
  final Future<void> Function(Map device, bool approve) decide;

  @override
  Widget build(BuildContext context) => Card(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: warn)),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${device['name']} wants to join NEURON', style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 16)),
            const SizedBox(height: 4),
            Text('Paired ${dayTime(device['pairedAt'] as String)}. Approve it only if it is yours.', style: TextStyle(color: context.look.muted)),
            const SizedBox(height: 12),
            Row(mainAxisAlignment: MainAxisAlignment.end, children: [
              TextButton(onPressed: () => decide(device, false), child: const Text('Deny')),
              const SizedBox(width: 8),
              FilledButton(onPressed: () => decide(device, true), child: const Text('Approve')),
            ]),
          ]),
        ),
      );
}

class _HubCard extends StatelessWidget {
  const _HubCard(this.system);

  final Map system;

  @override
  Widget build(BuildContext context) {
    final backups = system['backups'] as Map;
    final latest = backups['latestAt'] as String?;
    final missing = backups['chosenFolderMissing'] as String?;
    Widget row(String label, String value) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(children: [
            Text(label, style: TextStyle(color: context.look.muted)),
            const Spacer(),
            Text(value, style: const TextStyle(fontWeight: FontWeight.w600)),
          ]),
        );
    return Card(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        child: Column(children: [
          row('Version', '${system['version']}'),
          row('Running for', duration(system['uptimeSeconds'] as int)),
          row('Last backup', latest == null ? 'None yet' : dayTime(latest)),
          row('Backups kept', '${backups['count']}'),
          if (missing != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text('The backup disk is not connected; backups stay on the computer for now.', style: const TextStyle(color: warn)),
            ),
        ]),
      ),
    );
  }
}

class _ActivityCard extends StatelessWidget {
  const _ActivityCard(this.entries);

  final List entries;

  @override
  Widget build(BuildContext context) {
    if (entries.isEmpty) return Card(child: Padding(padding: const EdgeInsets.all(16), child: Text('Nothing has happened yet.', style: TextStyle(color: context.look.muted))));
    return Card(
      child: Column(children: [
        for (final (i, entry as Map) in entries.indexed) ...[
          if (i > 0) const Divider(),
          ListTile(
            dense: true,
            title: Text(_sentence(entry['action'] as String) + (entry['detail'] == null ? '' : ' · ${entry['detail']}')),
            subtitle: Text('${entry['actor']} · ${dayTime(entry['at'] as String)}', style: TextStyle(color: context.look.muted)),
          ),
        ],
      ]),
    );
  }

  static String _sentence(String s) => s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);
}

/// NEURON's two looks, as in the desktop's Settings: the chosen one has the accent's edge.
class ThemeSheet extends StatelessWidget {
  const ThemeSheet({super.key, required this.choose});

  final ValueChanged<Palette> choose;

  @override
  Widget build(BuildContext context) {
    final look = context.look;
    Widget button(Palette palette) {
      final chosen = palette == look.palette;
      // One node for the button and whether it is chosen, so TalkBack says "selected".
      return MergeSemantics(
        child: Semantics(
          selected: chosen,
          child: OutlinedButton.icon(
            onPressed: () => choose(palette),
            icon: Icon(Icons.circle, size: 12, color: palette.dot),
            label: Text(palette.label),
            style: OutlinedButton.styleFrom(
              foregroundColor: look.text,
              backgroundColor: look.surface2,
              minimumSize: const Size.fromHeight(48),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              side: BorderSide(color: chosen ? look.accent : look.line, width: chosen ? 1.5 : 1),
            ),
          ),
        ),
      );
    }

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 20),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          const SectionTitle('Theme'),
          Row(children: [
            Expanded(child: button(Palette.cyan)),
            const SizedBox(width: 10),
            Expanded(child: button(Palette.laal)),
          ]),
        ]),
      ),
    );
  }
}
