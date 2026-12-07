import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:neuron/screens/splash_screen.dart';
import 'package:neuron/src/look.dart';

void main() {
  testWidgets('the start-up screen says what it is doing, with or without the orb', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: SplashScreen()));
    expect(find.text('SECURING YOUR SESSION…'), findsOneWidget);

    final orb = await tester.runAsync(() => ui.FragmentProgram.fromAsset('shaders/orb.frag'));
    await tester.pumpWidget(MaterialApp(home: SplashScreen(key: UniqueKey(), orb: orb)));
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('SECURING YOUR SESSION…'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('with animations off the orb stands still', (tester) async {
    tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(disableAnimations: true);
    addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
    final orb = await tester.runAsync(() => ui.FragmentProgram.fromAsset('shaders/orb.frag'));
    await tester.pumpWidget(MaterialApp(home: SplashScreen(orb: orb)));
    await tester.pumpAndSettle(); // the fade-in ends; a moving orb would never settle
    expect(tester.binding.transientCallbackCount, 0);
  });

  testWidgets('the orb is cyan in both looks, on each look\'s background', (tester) async {
    final orb = await tester.runAsync(() => ui.FragmentProgram.fromAsset('shaders/orb.frag'));
    // The average red, green and blue in the middle of the sphere.
    Future<List<double>> middle(Look look) async {
      final key = GlobalKey();
      await tester.pumpWidget(RepaintBoundary(key: key, child: MaterialApp(theme: neuronTheme(look), home: SplashScreen(key: UniqueKey(), orb: orb))));
      await tester.pump(const Duration(seconds: 1));
      final sphere = tester.getCenter(find.byWidgetPredicate((w) => w is SizedBox && w.width == 300 && w.height == 300));
      final boundary = tester.renderObject<RenderRepaintBoundary>(find.byKey(key));
      final pixels = (await tester.runAsync(() async => (await boundary.toImage()).toByteData()))!;
      final width = boundary.size.width.round(), sum = [0.0, 0.0, 0.0];
      for (var y = sphere.dy.round() - 10; y < sphere.dy.round() + 10; y++) {
        for (var x = sphere.dx.round() - 10; x < sphere.dx.round() + 10; x++) {
          for (var c = 0; c < 3; c++) {
            sum[c] += pixels.getUint8((y * width + x) * 4 + c) / 400;
          }
        }
      }
      return sum;
    }

    final dark = await middle(darkLook);
    expect(tester.widget<Scaffold>(find.byType(Scaffold)).backgroundColor, darkLook.bg);
    final light = await middle(lightLook);
    expect(tester.widget<Scaffold>(find.byType(Scaffold)).backgroundColor, lightLook.bg);
    expect(dark[2], greaterThan(dark[0] + 30), reason: 'Dark: blue over red $dark');
    expect(light[2], greaterThan(light[0] + 30), reason: 'Light: blue over red $light');
  });
}
