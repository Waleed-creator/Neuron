import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:neuron/screens/splash_screen.dart';
import 'package:neuron/src/look.dart';

void main() {
  for (final look in [darkLook, lightLook]) {
    testWidgets('the loading avatar pulses both eyes on the ${look.brightness.name} background', (tester) async {
      await tester.pumpWidget(MaterialApp(theme: neuronTheme(look), home: const SizedBox()));
      final context = tester.element(find.byType(SizedBox).first);
      await tester.runAsync(() => Future.wait([
        for (final name in ['slate/${look.brightness.name}-landscape', 'startup/${look.brightness.name}-avatar', 'startup/${look.brightness.name}-eyes'])
          precacheImage(AssetImage('assets/$name.webp'), context),
      ]));
      await tester.pumpWidget(MaterialApp(theme: neuronTheme(look), home: const SplashScreen()));
      await tester.pump();
      expect(find.byWidgetPredicate((w) => w is DecoratedBox && w.decoration is BoxDecoration && (w.decoration as BoxDecoration).image?.image == AssetImage('assets/slate/${look.brightness.name}-landscape.webp')), findsWidgets);
      expect(find.text('SECURING YOUR SESSION…'), findsOneWidget);
      final avatar = find.image(AssetImage('assets/startup/${look.brightness.name}-avatar.webp'));
      final eyes = find.image(AssetImage('assets/startup/${look.brightness.name}-eyes.webp'));
      expect(tester.getRect(eyes), tester.getRect(avatar));
      final animation = tester.widget<FadeTransition>(find.ancestor(of: eyes, matching: find.byType(FadeTransition)).first).opacity;
      expect(animation.value, 0);
      await tester.pump(const Duration(milliseconds: 1200));
      expect(animation.value, closeTo(1, .001));
      await tester.pump(const Duration(milliseconds: 1200));
      expect(animation.value, closeTo(0, .001));
    });
  }

  testWidgets('a theme change keeps the visible splash and eye pulse until the swap', (tester) async {
    Widget page(Look look) => MaterialApp(theme: neuronTheme(look), themeAnimationDuration: Duration.zero, home: const SplashScreen());
    await tester.pumpWidget(MaterialApp(theme: neuronTheme(lightLook), home: const SizedBox()));
    final context = tester.element(find.byType(SizedBox).first);
    await tester.runAsync(() => Future.wait([
      for (final theme in ['light', 'dark'])
        for (final name in ['slate/$theme-landscape', 'startup/$theme-avatar', 'startup/$theme-eyes'])
          precacheImage(AssetImage('assets/$name.webp'), context),
    ]));
    await tester.pumpWidget(page(lightLook));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    final pulse = tester.widget<FadeTransition>(find.ancestor(
      of: find.image(const AssetImage('assets/startup/light-eyes.webp')), matching: find.byType(FadeTransition),
    ).first).opacity;
    expect(pulse.value, greaterThan(.1));
    await tester.pumpWidget(page(darkLook));
    expect(tester.widget<AnimatedOpacity>(find.byType(AnimatedOpacity)).opacity, 1);
    await tester.pump();
    expect(find.image(const AssetImage('assets/startup/dark-avatar.webp')), findsOneWidget);
    expect(pulse.value, greaterThan(.1));
  });

  testWidgets('reduced motion displays the resting avatar', (tester) async {
    tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(disableAnimations: true);
    addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
    await tester.pumpWidget(const MaterialApp(home: SplashScreen()));
    await tester.pumpAndSettle();
    expect(find.image(const AssetImage('assets/startup/dark-avatar.webp')), findsOneWidget);
    expect(tester.binding.transientCallbackCount, 0);
  });
}
