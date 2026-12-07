import 'dart:ui' as ui;

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:neuron/screens/splash_screen.dart';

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
}
