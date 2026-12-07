import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:neuron/main.dart';
import 'package:neuron/screens/home_screen.dart';
import 'package:neuron/screens/splash_screen.dart';
import 'package:neuron/src/look.dart';
import 'package:neuron/src/session.dart';
import 'package:neuron/src/store.dart';

void main() {
  const paired = Paired(
    hubId: 'hub-1',
    hubName: 'Home',
    addresses: ['127.0.0.1'],
    port: 1,
    fingerprint: 'fp',
    deviceId: 'device-1',
    deviceName: 'Phone',
  );
  const black = Color(0xFF000000);

  test('the phone keeps its look, also when it is unpaired', () async {
    FlutterSecureStorage.setMockInitialValues({});
    const store = Store();
    expect(await store.palette(), Palette.cyan);
    await store.savePalette(Palette.laal);
    await store.savePaired(paired);
    await store.saveSnapshot({'at': '2026-12-08T00:00:00Z'});
    await store.clear();
    expect(await store.paired(), isNull);
    expect(await store.snapshot(), isNull);
    expect(await store.palette(), Palette.laal);
  });

  testWidgets('Laal from the Theme sheet recolours NEURON at once, is kept, and Android is told', (tester) async {
    FlutterSecureStorage.setMockInitialValues({'paired': jsonEncode(paired.toJson())});
    final android = <Object?>[];
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('neuron/device'), (call) {
      if (call.method == 'splashTheme') {
        android.add(call.arguments);
        return Future.value();
      }
      return Completer<Object?>().future; // the device key never answers: the Hub is not reached
    });
    await tester.pumpWidget(const NeuronApp());
    expect(tester.widget<Scaffold>(find.descendant(of: find.byType(SplashScreen), matching: find.byType(Scaffold))).backgroundColor, cyanLook.bg);
    // The start-up screen stays at most 4 s, then fades to the home.
    await tester.pump(const Duration(seconds: 5));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pump();
    BuildContext home() => tester.element(find.byType(HomeScreen));
    expect(Theme.of(home()).scaffoldBackgroundColor, cyanLook.bg);

    await tester.tap(find.byTooltip('Theme'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    // TalkBack hears which look is chosen.
    expect(tester.getSemantics(find.widgetWithText(OutlinedButton, 'Cyan')), isSemantics(label: 'Cyan', isButton: true, isSelected: true));
    expect(tester.getSemantics(find.widgetWithText(OutlinedButton, 'Laal')), isSemantics(label: 'Laal', isButton: true, isSelected: false));
    await tester.tap(find.text('Laal'));
    await tester.pump();
    expect(tester.getSemantics(find.widgetWithText(OutlinedButton, 'Laal')), isSemantics(isSelected: true));
    expect(Theme.of(home()).scaffoldBackgroundColor, black);
    expect(home().look, laalLook);
    expect(await const Store().palette(), Palette.laal);
    expect(android, ['laal']);

    // The next start shows Laal from its first frame.
    await tester.pumpWidget(NeuronApp(key: UniqueKey(), palette: await const Store().palette()));
    expect(tester.widget<Scaffold>(find.descendant(of: find.byType(SplashScreen), matching: find.byType(Scaffold))).backgroundColor, black);
  });
}
