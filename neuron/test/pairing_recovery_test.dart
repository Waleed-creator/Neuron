import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:neuron/main.dart';
import 'package:neuron/screens/pair_screen.dart';
import 'package:neuron/src/hub.dart';
import 'package:neuron/src/session.dart';
import 'package:neuron/src/store.dart';

const _phone = Paired(
  hubId: 'home',
  hubName: 'Home Hub',
  addresses: ['127.0.0.1'],
  port: 1,
  fingerprint: 'sample',
  deviceId: 'phone',
  deviceName: 'Test phone',
);

class _Offline extends Session {
  _Offline(super.paired, super.key);
  int deletes = 0;
  @override
  Future<void> signIn() async => throw HubUnreachable();

  @override
  Future<dynamic> call(String method, String path, {Object? body}) async {
    if (method == 'DELETE') deletes++;
    throw HubUnreachable();
  }
}

class _FlakyStore extends Store {
  final attempts = <Paired>[];
  bool failClear = false;

  @override
  Future<void> savePaired(Paired paired) async {
    attempts.add(paired);
    if (attempts.length == 1) throw PlatformException(code: 'locked');
    await super.savePaired(paired);
  }

  @override
  Future<void> clear() async {
    if (failClear) throw PlatformException(code: 'locked');
    await super.clear();
  }
}

void main() {
  for (final theme in Brightness.values) {
    late _FlakyStore store;
    late _Offline session;
    late List<String> keyCalls;
    late bool failKeyDelete;

    Future<void> start(WidgetTester tester, {Paired? saved}) async {
      tester.platformDispatcher.platformBrightnessTestValue = theme;
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(400, 800);
      addTearDown(tester.view.reset);
      keyCalls = [];
      failKeyDelete = false;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        const MethodChannel('neuron/device'),
        (call) async {
          keyCalls.add(call.method);
          if (call.method == 'deleteKey' && failKeyDelete) {
            throw PlatformException(code: 'locked');
          }
          return null;
        },
      );
      store = _FlakyStore();
      FlutterSecureStorage.setMockInitialValues({
        if (saved != null) 'paired': jsonEncode(saved.toJson()),
        if (saved != null) 'snapshot': '{}',
      });
      await tester.pumpWidget(
        NeuronApp(
          store: store,
          createSession: (p, k) => session = _Offline(p, k),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 1500));
      await tester.pumpAndSettle();
    }

    for (final pending in [false, true]) {
      testWidgets(
        'retry saves the accepted pairing once, pending=$pending, ${theme.name}',
        (tester) async {
          await start(tester);
          await tester.tap(find.text('Connect Hub'));
          await tester.pumpAndSettle();
          // The Hub has consumed the QR and returned a device ID. Only local saving fails.
          final scanner = tester.widget<PairScreen>(find.byType(PairScreen));
          await scanner.onPaired(_phone, pending ? 'pending' : 'active');
          await tester.pumpAndSettle();
          expect(find.byType(PairScreen), findsNothing);
          expect(find.text('Connect Hub'), findsNothing);
          expect(store.attempts, hasLength(1));
          await tester.tap(find.text('Retry save'));
          await tester.pumpAndSettle();
          expect(store.attempts, hasLength(2));
          expect(store.attempts.first, same(store.attempts.last));
          expect((await store.paired())?.deviceId, _phone.deviceId);
          expect(session.paired.pendingApproval, pending);
          expect(
            find.text(pending ? 'Waiting for approval' : 'Hub offline'),
            findsOneWidget,
          );
          expect(keyCalls, isEmpty);
          await tester.pumpWidget(const SizedBox());
        },
      );

      testWidgets(
        'forget offline Hub requires consent, pending=$pending, ${theme.name}',
        (tester) async {
          await start(tester, saved: _phone.copyWith(pendingApproval: pending));
          final forget = find.text('Forget Hub');
          await tester.ensureVisible(forget);
          await tester.tap(forget);
          await tester.pumpAndSettle();
          await tester.tap(find.text('Keep'));
          await tester.pumpAndSettle();
          expect(await store.paired(), isNotNull);
          expect(keyCalls, isEmpty);
          await tester.tap(forget);
          await tester.pumpAndSettle();
          await tester.tap(find.text('Forget'));
          await tester.pumpAndSettle();
          expect(session.deletes, 0);
          expect(keyCalls, ['deleteKey']);
          expect(await store.paired(), isNull);
          expect(await store.snapshot(), isNull);
          expect(find.text('Connect Hub').hitTestable(), findsOneWidget);
          await tester.pumpWidget(const SizedBox());
        },
      );
    }

    testWidgets(
      'abandoning an unsaved pairing waits for key deletion in ${theme.name}',
      (tester) async {
        await start(tester);
        await tester.tap(find.text('Connect Hub'));
        await tester.pumpAndSettle();
        final scanner = tester.widget<PairScreen>(find.byType(PairScreen));
        await scanner.onPaired(_phone, 'pending');
        await tester.pumpAndSettle();
        failKeyDelete = true;
        await tester.tap(find.text('Forget Hub'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Forget'));
        await tester.pumpAndSettle();
        expect(find.text('Retry save'), findsNothing);
        expect(find.text('Connect Hub'), findsNothing);
        expect(keyCalls, ['deleteKey']);
        failKeyDelete = false;
        await tester.tap(find.text('Retry cleanup'));
        await tester.pumpAndSettle();
        expect(keyCalls, ['deleteKey', 'deleteKey']);
        expect(find.text('Connect Hub').hitTestable(), findsOneWidget);
        expect(store.attempts, hasLength(1));
        await tester.pumpWidget(const SizedBox());
      },
    );

    testWidgets(
      'Devices can forget offline and retry failed cleanup in ${theme.name}',
      (tester) async {
        await start(tester, saved: _phone);
        await tester.tap(find.text('Devices'));
        await tester.pumpAndSettle();
        store.failClear = true;
        await tester.tap(find.text('Forget Hub'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Forget'));
        await tester.pumpAndSettle();
        expect(find.text('Connect Hub'), findsNothing);
        expect(keyCalls, isEmpty);
        expect(await store.paired(), isNotNull);
        store.failClear = false;
        await tester.tap(find.text('Retry cleanup'));
        await tester.pumpAndSettle();
        expect(find.text('Connect Hub').hitTestable(), findsOneWidget);
        expect(keyCalls, ['deleteKey']);
        expect(session.deletes, 0);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }
}
