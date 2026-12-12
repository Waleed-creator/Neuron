import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:neuron/main.dart';
import 'package:neuron/screens/home_screen.dart';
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

  test('unpairing forgets everything, also the look NEURON 1.1 kept', () async {
    FlutterSecureStorage.setMockInitialValues({'theme': 'laal'});
    const store = Store();
    await store.savePaired(paired);
    await store.saveSnapshot({'at': '2026-12-08T00:00:00Z'});
    await store.clear();
    expect(await store.paired(), isNull);
    expect(await store.snapshot(), isNull);
    expect(await const FlutterSecureStorage().readAll(), isEmpty);
  });

  testWidgets("NEURON follows the phone's dark mode at once, with no Theme button", (tester) async {
    FlutterSecureStorage.setMockInitialValues({'paired': jsonEncode(paired.toJson())});
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      const MethodChannel('neuron/device'),
      (call) => Completer<Object?>().future, // the device key never answers: the Hub is not reached
    );
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
    addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
    await tester.pumpWidget(const NeuronApp());
    expect(find.byWidgetPredicate((w) => w is DecoratedBox && w.decoration is BoxDecoration && (w.decoration as BoxDecoration).image?.image == AssetImage('assets/slate/dark-landscape.webp')), findsWidgets);
    // The local pairing can open the workspace while sign-in is still pending.
    await tester.pump(const Duration(seconds: 5));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pump();
    BuildContext home() => tester.element(find.byType(HomeScreen));
    expect(Theme.of(home()).scaffoldBackgroundColor, darkLook.bg);
    expect(home().look, darkLook);
    expect(find.byTooltip('Theme'), findsNothing);

    // Dark mode off: Light at once, with dark icons in the status and navigation bars.
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.light;
    await tester.pump();
    expect(Theme.of(home()).scaffoldBackgroundColor, lightLook.bg);
    expect(home().look, lightLook);
    expect(SystemChrome.latestStyle?.statusBarIconBrightness, Brightness.dark);
    expect(SystemChrome.latestStyle?.systemNavigationBarIconBrightness, Brightness.dark);
    expect(SystemChrome.latestStyle?.systemNavigationBarColor, lightLook.bg);

    // And back.
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
    await tester.pump();
    expect(home().look, darkLook);
    expect(SystemChrome.latestStyle?.systemNavigationBarIconBrightness, Brightness.light);
  });

  test("the desktop's fonts are in the app, one file per weight", () async {
    final manifest = jsonDecode(await rootBundle.loadString('FontManifest.json')) as List;
    final weights = {
      for (final family in manifest.cast<Map>()) family['family']: [for (final font in (family['fonts'] as List).cast<Map>()) font['weight']],
    };
    expect(weights['Manrope'], [400, 500, 600, 700]);
    expect(weights['SpaceGrotesk'], [500, 600, 700]);
    expect(weights['IBMPlexMono'], [400, 500]);
  });

  testWidgets("buttons, titles and dialogs are the desktop's, with a lighter dimming in Light", (tester) async {
    for (final look in [darkLook, lightLook]) {
      await tester.pumpWidget(MaterialApp(
        key: UniqueKey(),
        theme: neuronTheme(look),
        home: Builder(
          builder: (context) => Scaffold(
            appBar: AppBar(title: const Text('Devices')),
            body: FilledButton(
              onPressed: () => showDialog<void>(context: context, builder: (_) => const AlertDialog(title: Text('Remove Tablet?'))),
              child: const Text('Remove'),
            ),
          ),
        ),
      ));
      final button = tester.widget<Material>(find.descendant(of: find.byType(FilledButton), matching: find.byType(Material)).first);
      expect(tester.getSize(find.byType(FilledButton)).height, 50);
      expect((button.shape! as RoundedRectangleBorder).borderRadius, BorderRadius.circular(12));
      expect(tester.widget<DefaultTextStyle>(find.ancestor(of: find.text('Remove'), matching: find.byType(DefaultTextStyle)).first).style.fontFamily, 'Manrope');
      expect(tester.widget<DefaultTextStyle>(find.ancestor(of: find.text('Devices'), matching: find.byType(DefaultTextStyle)).first).style.fontFamily, 'SpaceGrotesk');

      await tester.tap(find.byType(FilledButton));
      await tester.pumpAndSettle();
      final dialog = tester.widget<Material>(find.descendant(of: find.byType(AlertDialog), matching: find.byType(Material)).first);
      expect((dialog.shape! as RoundedRectangleBorder).borderRadius, BorderRadius.circular(16));
      final barrier = tester.widgetList<ModalBarrier>(find.byType(ModalBarrier)).last.color;
      expect(barrier, look == lightLook ? const Color(0x330B1220) : Colors.black54);
    }
  });
}
