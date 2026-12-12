import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:neuron/main.dart';
import 'package:neuron/screens/pair_screen.dart';
import 'package:neuron/screens/splash_screen.dart';

void main() {
  testWidgets('a stalled pairing read offers retry and ignores the expired result', (tester) async {
    final stalled = Completer<String?>();
    var reads = 0;
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'),
      (call) async {
        expect(call.method, 'read');
        return ++reads == 1 ? stalled.future : null;
      },
    );
    await tester.pumpWidget(const NeuronApp());
    await tester.pump(const Duration(seconds: 4));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 450));
    await tester.pump();
    expect(find.byType(SplashScreen), findsNothing);
    expect(find.byType(PairScreen), findsNothing);
    await tester.tap(find.text('Try again'));
    await tester.pump();
    expect(find.text('Connect Hub').hitTestable(), findsOneWidget);
    stalled.complete('old result');
    await tester.pump();
    expect(find.text('Connect Hub').hitTestable(), findsOneWidget);
    expect(reads, 2);
  });

  testWidgets('the pairing camera opens only from Connect Hub and back returns to My Tools', (tester) async {
    FlutterSecureStorage.setMockInitialValues({});
    await tester.pumpWidget(const NeuronApp());
    await tester.pump();
    expect(find.byType(MobileScanner, skipOffstage: false), findsNothing);
    await tester.pump(const Duration(milliseconds: 1500));
    await tester.pump();
    expect(find.byType(MobileScanner, skipOffstage: false), findsNothing);
    await tester.pump(const Duration(milliseconds: 450));
    await tester.pump();
    expect(find.byType(SplashScreen), findsNothing);
    expect(find.byType(MobileScanner), findsNothing);
    await tester.tap(find.text('Connect Hub'));
    await tester.pumpAndSettle();
    expect(find.byType(MobileScanner), findsOneWidget);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(find.byType(MobileScanner), findsNothing);
    expect(find.text('Connect Hub').hitTestable(), findsOneWidget);
  });
}
