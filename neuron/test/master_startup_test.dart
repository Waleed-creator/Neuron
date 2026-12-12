import 'dart:async';
import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:neuron/main.dart';
import 'package:neuron/screens/splash_screen.dart';
import 'package:neuron/src/hub.dart';
import 'package:neuron/src/look.dart';
import 'package:neuron/src/session.dart';
import 'package:neuron/src/store.dart';

const _paired = Paired(
  hubId: 'example',
  hubName: 'Test Hub',
  addresses: ['127.0.0.1'],
  port: 1,
  fingerprint: 'test',
  deviceId: 'phone',
  deviceName: 'Phone',
);
Map<String, dynamic> _system(String version) => {
  'version': version,
  'uptimeSeconds': 10,
  'backups': {'count': 0},
};

class _StartupSession extends Session {
  _StartupSession(super.paired, super.key);
  final firstSystem = Completer<void>();
  int requests = 0, approvalChecks = 0;
  bool approved = false;

  @override
  Future<dynamic> call(String method, String path, {Object? body}) async {
    switch (path) {
      case '/v1/system':
        if (++requests == 1) await firstSystem.future;
        hub.reachedAt = '127.0.0.1';
        return _system('fresh');
      case '/v1/activity':
        return {'entries': []};
      case '/v1/approvals':
        return {'devices': []};
      default:
        throw StateError(path);
    }
  }

  @override
  Future<void> signIn() async {
    approvalChecks++;
    if (!approved) throw HubUnreachable();
  }
}

void main() {
  for (final theme in Brightness.values) {
    void configure(WidgetTester tester) {
      tester.platformDispatcher.platformBrightnessTestValue = theme;
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(400, 800);
      tester.view.padding = const FakeViewPadding(top: 28, bottom: 12);
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
      addTearDown(tester.view.reset);
    }

    testWidgets('a connected cold start opens My Tools once in ${theme.name}', (
      tester,
    ) async {
      configure(tester);
      FlutterSecureStorage.setMockInitialValues({
        'paired': jsonEncode(_paired.toJson()),
      });
      late _StartupSession session;
      await tester.pumpWidget(
        NeuronApp(
          createSession: (p, k) {
            session = _StartupSession(p, k);
            session.firstSystem.complete();
            return session;
          },
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 1500));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 360));
      await tester.pump();
      expect(find.byType(SplashScreen), findsNothing);
      expect(find.textContaining('Connected at 127.0.0.1'), findsOneWidget);
      expect(find.text('Devices').hitTestable(), findsOneWidget);
      expect(session.requests, 1);
      await tester.tap(find.text('About'));
      await tester.pumpAndSettle();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pump();
      expect(find.textContaining('Android'), findsOneWidget);
      expect(find.byType(SplashScreen), findsNothing);
      expect(session.requests, 2);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets('autostart, offline snapshot and live retry in ${theme.name}', (
      tester,
    ) async {
      configure(tester);
      FlutterSecureStorage.setMockInitialValues({
        'paired': jsonEncode(_paired.toJson()),
        'snapshot': jsonEncode({
          'at': '2026-12-01T12:00:00Z',
          'via': '192.168.1.1',
          'system': _system('cached'),
          'approvals': [
            {'name': 'Expired request'},
          ],
        }),
      });
      late _StartupSession session;
      await tester.pumpWidget(
        NeuronApp(createSession: (p, k) => session = _StartupSession(p, k)),
      );
      await tester.pump();
      final avatar = find.image(
        AssetImage('assets/startup/${theme.name}-avatar.webp'),
      );
      final center = tester.getTopLeft(avatar);
      await tester.pump(const Duration(milliseconds: 1500));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 170));
      final middle = tester.getTopLeft(avatar);
      final dock = dockedAvatarOffset + const Offset(0, 28);
      expect(middle.dx, inExclusiveRange(dock.dx, center.dx));
      expect(middle.dy, inExclusiveRange(dock.dy, center.dy));
      expect(find.byTooltip('Close Master Window').hitTestable(), findsNothing);
      await tester.pump(const Duration(milliseconds: 170));
      await tester.pump(const Duration(milliseconds: 16));
      await tester.pump();
      expect(find.byType(SplashScreen), findsNothing);
      expect(tester.getTopLeft(avatar), dock);
      expect(
        tester.getBottomRight(avatar).dx - dock.dx,
        closeTo(dockedAvatarSize, .01),
      );
      expect(
        find.byTooltip('Close Master Window').hitTestable(),
        findsOneWidget,
      );
      expect(find.text('Connecting to Hub…'), findsOneWidget);
      expect(find.textContaining('Connected at'), findsNothing);
      expect(find.textContaining('Last updated'), findsOneWidget);
      expect(find.text('Approve'), findsNothing);
      expect(session.requests, 1);
      await tester.tap(find.text('System'));
      await tester.pump();
      expect(find.text('cached'), findsOneWidget);
      session.firstSystem.completeError(HubUnreachable());
      await tester.pump();
      expect(find.text('Hub offline'), findsOneWidget);
      await tester.tap(find.text('Retry'));
      await tester.pump();
      expect(find.text('fresh'), findsOneWidget);
      expect(find.textContaining('Connected at 127.0.0.1'), findsOneWidget);
      expect(find.textContaining('Last updated'), findsNothing);
      expect(session.requests, 2);
      await tester.pumpWidget(const SizedBox());
    });

    testWidgets(
      'pending approval survives restart and unlocks My Tools in ${theme.name}',
      (tester) async {
        configure(tester);
        FlutterSecureStorage.setMockInitialValues({
          'paired': jsonEncode(_paired.toJson()),
        });
        late _StartupSession session;
        Widget app() =>
            NeuronApp(createSession: (p, k) => session = _StartupSession(p, k));
        await tester.pumpWidget(app());
        await tester.pump();
        session.firstSystem.completeError(
          HubError(403, 'pending', 'Awaiting approval'),
        );
        await tester.pump();
        await tester.pump();
        expect((await const Store().paired())!.pendingApproval, isTrue);
        await tester.pumpWidget(const SizedBox());
        tester.platformDispatcher.accessibilityFeaturesTestValue =
            const FakeAccessibilityFeatures(disableAnimations: true);
        addTearDown(
          tester.platformDispatcher.clearAccessibilityFeaturesTestValue,
        );
        await tester.pumpWidget(app());
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 1500));
        await tester.pump();
        expect(find.byType(SplashScreen), findsNothing);
        expect(find.text('Waiting for approval'), findsOneWidget);
        expect(find.text('Connect Hub'), findsNothing);
        expect(find.text('Devices'), findsNothing);
        expect(session.requests, 0);
        expect(session.approvalChecks, 1);
        await tester.tap(find.text('About'));
        await tester.pump();
        session.approved = true;
        session.firstSystem.complete();
        await tester.pump(const Duration(seconds: 4));
        await tester.pump();
        await tester.pump();
        expect(find.text('Devices'), findsOneWidget);
        expect(find.byType(SplashScreen), findsNothing);
        expect(find.text('Waiting for approval'), findsNothing);
        expect((await const Store().paired())!.pendingApproval, isFalse);
        expect(session.requests, 1);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }
}
