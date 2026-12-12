import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:neuron/screens/devices_screen.dart';
import 'package:neuron/screens/home_screen.dart';
import 'package:neuron/screens/waiting_screen.dart';
import 'package:neuron/src/hub.dart';
import 'package:neuron/src/look.dart';
import 'package:neuron/src/session.dart';
import 'package:neuron/src/store.dart';
import 'package:neuron/src/tool_library.dart';

class _UnavailableCache extends Store {
  @override
  Future<List<InstalledTool>> installedTools() async => [];
  @override
  Future<Set<String>> pinnedTools() async => {'Devices'};

  @override
  Future<Map<String, dynamic>?> snapshot() async => throw PlatformException(code: 'read_unavailable');

  @override
  Future<void> saveSnapshot(Map<String, dynamic> snapshot) async => throw PlatformException(code: 'write_unavailable');
}

class _ToolStore extends _UnavailableCache {
  List<InstalledTool> data=[];
  @override
  Future<List<InstalledTool>> installedTools() async => data;
  @override
  Future<void> saveTools(List<InstalledTool> tools) async {data=List.of(tools);}
}

class _TestSession extends Fake implements Session {
  @override
  final paired = const Paired(
    hubId: 'test', hubName: 'Test Hub', addresses: [], port: 1,
    fingerprint: 'test', deviceId: 'current', deviceName: 'Current phone',
  );
  @override
  final hub = Hub(addresses: [], port: 1, fingerprint: 'test');
  int catalogVersion=1;
  int catalogReads=0, systemReads=0;
  Completer<void>? catalogWait;
  bool removed = false;
  bool keyUnavailable = false;

  @override
  Future<void> signIn() async => throw HubUnreachable();

  @override
  Paired? learnAddresses(Object? fromHub) => null;

  @override
  Future<dynamic> call(String method, String path, {Object? body}) async {
    switch (path) {
      case '/v1/extensions':
        catalogReads++;
        await catalogWait?.future;
        if(catalogVersion==0)throw HubError(404,'not_found','Older Hub');
        return {'extensions':[{'format':1,'id':'backup-summary','name':'Backup Summary','description':'Read backup details',
          'category':'Productivity','version':catalogVersion,'fields':['lastBackup']}]};
      case '/v1/system':
        systemReads++;
        if (keyUnavailable) throw PlatformException(code: 'keystore_unavailable');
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
        if (keyUnavailable) throw PlatformException(code: 'keystore_unavailable');
        if (removed) throw HubUnreachable();
        return {'devices': [{'id': 'spare', 'name': 'Spare phone', 'pairedAt': '2026-12-01T00:00:00Z'}]};
      default:
        throw StateError(path);
    }
  }
}

void main() {
  testWidgets('temporary sign-in key failure can be retried without pairing again', (tester) async {
    final session = _TestSession()..keyUnavailable = true;
    await tester.pumpWidget(MaterialApp(theme: neuronTheme(darkLook), home: HomeScreen(
      session: session, store: _UnavailableCache(), onPending: () {}, onUnpaired: (_) => fail('pairing lost'),
    )));
    await tester.pump();
    await tester.pumpAndSettle();
    await tester.tap(find.text('System')); await tester.pump();
    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(find.textContaining('sign-in key is unavailable'), findsOneWidget);
    session.keyUnavailable = false;
    await tester.tap(find.text('Try again'));
    await tester.pump();
    expect(find.text('test-version'), findsOneWidget);
    expect(find.text('Try again'), findsNothing);
  });

  for (final look in [lightLook, darkLook]) {
    testWidgets('pull refreshes the visible section in ${look.brightness.name}', (tester) async {
      await tester.runAsync(starterTools);
      final session = _TestSession();
      await tester.pumpWidget(MaterialApp(theme: neuronTheme(look), home: HomeScreen(
        session: session, store: _ToolStore(), onPending: () {}, onUnpaired: (_) {},
      )));
      await tester.pumpAndSettle();
      for (final section in ['Explore','Manage','My Tools']) {
        await tester.tap(find.descendant(of:find.byType(NavigationBar), matching:find.text(section)).first);
        await tester.pumpAndSettle();
        final catalog = session.catalogReads, system = session.systemReads;
        await tester.drag(find.byType(ListView), const Offset(0, 450));
        await tester.pumpAndSettle();
        expect(session.catalogReads, catalog + (section=='My Tools'?0:1), reason: section);
        expect(session.systemReads, system + (section=='My Tools'?1:0), reason: section);
      }
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('Master Window extension lifecycle on ${look.brightness.name}', (tester) async {
      await tester.runAsync(starterTools);
      final session=_TestSession()..catalogVersion=0;
      final store=_ToolStore();
      tester.view.physicalSize=const Size(390,780);
      tester.view.devicePixelRatio=1;
      addTearDown(tester.view.resetPhysicalSize);addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(MaterialApp(theme:neuronTheme(look),home:HomeScreen(session:session,store:store,onPending:(){},onUnpaired:(_){})));
      await tester.pumpAndSettle();
      Future<void> tab(String name) async {
        await tester.tap(find.descendant(of:find.byType(NavigationBar),matching:find.text(name)).first);await tester.pumpAndSettle();
      }
      await tab('Explore');
      expect(find.textContaining('Hub catalog unavailable'),findsOneWidget);
      await tester.tap(find.widgetWithText(ChoiceChip,'Featured'));await tester.pumpAndSettle();
      expect(find.text('Runtime Inspector'),findsNothing);
      await tester.tap(find.widgetWithText(ChoiceChip,'All'));await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField),'runtime');await tester.pumpAndSettle();
      expect(find.text('Runtime Inspector'),findsOneWidget);expect(find.text('Backup Summary'),findsNothing);
      await tester.enterText(find.byType(TextFormField),'backup');await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('Install & Enable').first);
      await tester.tap(find.text('Install & Enable').first);await tester.pumpAndSettle();
      expect(store.data.single.enabled,isTrue);
      await tab('My Tools');await tester.ensureVisible(find.byTooltip('Pin Backup Summary'));
      await tester.tap(find.byTooltip('Pin Backup Summary'));await tester.pumpAndSettle();
      expect(store.data.single.pinned,isTrue);
      session.catalogVersion=2;
      await tab('Manage');
      session.catalogWait=Completer<void>();
      await tester.tap(find.text('Check for updates'));await tester.pump();
      expect(find.text('Update to v2'), findsOneWidget);
      session.catalogWait!.complete();await tester.pumpAndSettle();
      await tester.tap(find.text('Update to v2'));await tester.pumpAndSettle();
      expect(store.data.single.tool.fields,['lastBackup']);
      expect(store.data.single.pinned,isTrue);
      await tester.tap(find.byType(SwitchListTile));await tester.pumpAndSettle();
      await tab('My Tools');expect(find.text('Backup Summary'),findsNothing);
      await tester.tap(find.byTooltip('Close Master Window'));await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('Open Master Window'));await tester.pumpAndSettle();
      await tab('Manage');expect(find.textContaining('Disabled'),findsOneWidget);
      await tester.tap(find.text('Uninstall'));await tester.pumpAndSettle();
      expect(store.data,isEmpty);expect(tester.takeException(),isNull);
      await tab('Explore');await tester.ensureVisible(find.text('Install & Enable').first);
      await tester.tap(find.text('Install & Enable').first);await tester.pumpAndSettle();
      expect(store.data.single.pinned,isFalse);
      await tester.tap(find.byTooltip('Close Master Window'));await tester.pump(const Duration(milliseconds:80));
      expect(find.bySemanticsLabel('Open Master Window'),findsNothing);
      expect(await tester.binding.handlePopRoute(),isTrue);
      await tester.pumpAndSettle();
      expect(find.bySemanticsLabel('Open Master Window'),findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('waiting in landscape with large text on ${look.brightness.name}', (tester) async {
      tester.view.physicalSize = const Size(720, 320);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      await tester.pumpWidget(MaterialApp(theme: neuronTheme(look),
        builder: (context, child) => MediaQuery(data: MediaQuery.of(context).copyWith(textScaler: const TextScaler.linear(1.5)), child: child!),
        home: WaitingScreen(session: _TestSession(), onUnpaired: (_) {}, onApproved: () {}),
      ));
      await tester.pump();
      final notice = find.textContaining("Can't reach the Hub");
      await tester.ensureVisible(notice);
      await tester.pump();
      expect(notice.hitTestable(), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    });
  }

  testWidgets('live Hub data remains visible when the offline cache cannot be read or written', (tester) async {
    await tester.pumpWidget(MaterialApp(theme: neuronTheme(darkLook), home: HomeScreen(
      session: _TestSession(), store: _UnavailableCache(), onPending: () {}, onUnpaired: (_) {},
    )));
    await tester.pump();
    await tester.pumpAndSettle();
    await tester.tap(find.text('System')); await tester.pump();
    expect(find.text('test-version'), findsOneWidget);
    expect(find.textContaining('save the offline copy'), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Devices can refresh after the startup key becomes available', (tester) async {
    final session = _TestSession()..keyUnavailable = true;
    await tester.pumpWidget(MaterialApp(home: DevicesScreen(session: session, onUnpaired: (_) => fail('pairing lost'))));
    await tester.pump();
    expect(find.textContaining('Unlock the phone'), findsOneWidget);
    session.keyUnavailable = false;
    await tester.drag(find.byType(ListView), const Offset(0, 420));
    await tester.pumpAndSettle();
    expect(find.text('Spare phone'), findsOneWidget);
    expect(find.textContaining('Unlock the phone'), findsNothing);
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
