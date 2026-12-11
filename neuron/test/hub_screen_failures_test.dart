import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:neuron/screens/devices_screen.dart';
import 'package:neuron/screens/home_screen.dart';
import 'package:neuron/src/hub.dart';
import 'package:neuron/src/look.dart';
import 'package:neuron/src/session.dart';
import 'package:neuron/src/store.dart';

class _UnavailableCache extends Store {
  @override
  Future<Map<String, dynamic>?> snapshot() async => throw PlatformException(code: 'read_unavailable');

  @override
  Future<void> saveSnapshot(Map<String, dynamic> snapshot) async => throw PlatformException(code: 'write_unavailable');
}

class _TestSession extends Fake implements Session {
  @override
  final paired = const Paired(
    hubId: 'test', hubName: 'Test Hub', addresses: [], port: 1,
    fingerprint: 'test', deviceId: 'current', deviceName: 'Current phone',
  );
  @override
  final hub = Hub(addresses: [], port: 1, fingerprint: 'test');
  bool removed = false;

  @override
  Paired? learnAddresses(Object? fromHub) => null;

  @override
  Future<dynamic> call(String method, String path, {Object? body}) async {
    switch (path) {
      case '/v1/system':
        return {'version': 'test-version', 'uptimeSeconds': 5, 'backups': {'count': 0}};
      case '/v1/activity':
        return {'entries': []};
      case '/v1/approvals':
        return {'devices': []};
      case '/v1/devices/spare':
        expect(method, 'DELETE');
        removed = true;
        return {};
      case '/v1/devices':
        if (removed) throw HubUnreachable();
        return {'devices': [{'id': 'spare', 'name': 'Spare phone', 'pairedAt': '2026-12-01T00:00:00Z'}]};
      default:
        throw StateError(path);
    }
  }
}

void main() {
  testWidgets('live Hub data remains visible when the offline cache cannot be read or written', (tester) async {
    await tester.pumpWidget(MaterialApp(theme: neuronTheme(darkLook), home: HomeScreen(
      session: _TestSession(), store: _UnavailableCache(), onPending: () {}, onUnpaired: (_) {},
    )));
    await tester.pump();
    expect(find.text('test-version'), findsOneWidget);
    expect(find.textContaining('save the offline copy'), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('a successful removal stays visible as a removal when refresh fails', (tester) async {
    final session = _TestSession();
    await tester.pumpWidget(MaterialApp(theme: neuronTheme(lightLook), home: DevicesScreen(session: session, onUnpaired: (_) {})));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Remove'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Remove'));
    await tester.pumpAndSettle();
    expect(session.removed, isTrue);
    expect(find.text('Spare phone'), findsNothing);
    expect(find.textContaining("Can't reach the Hub"), findsOneWidget);
  });
}
