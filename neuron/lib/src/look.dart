import 'package:flutter/services.dart' show SystemUiOverlayStyle;
import 'package:material_ui/material_ui.dart';

// NEURON's two looks, Light and Dark, the same as the desktop's (src/styles.css). The phone shows
// the one Android's own dark-mode setting asks for (main.dart).

const dockedAvatarSize = 36.0;
const dockedAvatarOffset = Offset(8, 6);

/// One look's colours. Screens get the current one with `context.look`.
class Look extends ThemeExtension<Look> {
  const Look({
    required this.brightness,
    required this.bg,
    required this.surface,
    required this.surface2,
    required this.holo,
    required this.accent,
    required this.onAccent,
    required this.button,
    required this.onButton,
    required this.text,
    required this.muted,
    required this.line,
    required this.grid,
    required this.good,
    required this.warn,
    required this.bad,
    required this.onBad,
  });

  final Brightness brightness;
  final Color bg, surface, surface2, holo, accent, onAccent, text, muted, line;

  Color get onBackdrop => brightness == Brightness.dark ? const Color(0xFFD2DCE1) : const Color(0xFF1D2A32);

  /// Filled buttons ("Approve") and the text on them.
  final Color button, onButton;

  /// Etched lines on the app's loading screen.
  final Color grid;

  /// Good, warning and problem colours, and the text on [bad] ("Unpair", "Remove").
  final Color good, warn, bad, onBad;

  @override
  Look copyWith() => this;

  // A new look comes in at once (MaterialApp has no theme animation), as on the desktop.
  @override
  Look lerp(Look? other, double t) => t < .5 || other == null ? this : other;
}

const darkLook = Look(
  brightness: Brightness.dark,
  bg: Color(0xFF253942),
  surface: Color(0xFF262F36),
  surface2: Color(0xFF262F36),
  holo: Color(0xFF8DA0AD),
  accent: Color(0xFFA0B5C2),
  onAccent: Color(0xFF1A2025),
  button: Color(0xFF476372),
  onButton: Color(0xFFF0F3F4),
  text: Color(0xFFD5DCE0),
  muted: Color(0xFFA1ADB5),
  line: Color(0xFF53616B),
  grid: Color(0x2B9CB1C0),
  good: Color(0xFF84C8AD),
  warn: Color(0xFFD3B57E),
  bad: Color(0xFFED9D9F),
  onBad: Color(0xFF1A2025),
);

const lightLook = Look(
  brightness: Brightness.light,
  bg: Color(0xFFB9C5CA),
  surface: Color(0xFFE3E8EB),
  surface2: Color(0xFFE3E8EB),
  holo: Color(0xFF405E70),
  accent: Color(0xFF405E70),
  onAccent: Color(0xFFF0F3F4),
  button: Color(0xFF476372),
  onButton: Color(0xFFF0F3F4),
  text: Color(0xFF26323A),
  muted: Color(0xFF495962),
  line: Color(0xFFA7B4BC),
  grid: Color(0x363D5463),
  good: Color(0xFF236747),
  warn: Color(0xFF785B29),
  bad: Color(0xFFA43441),
  onBad: Color(0xFFFFFFFF),
);

extension LookOf on BuildContext {
  /// The current look; Dark where NEURON's theme is not in place (some tests).
  Look get look => Theme.of(this).extension<Look>() ?? darkLook;
}

/// The status and navigation bars on NEURON's background, with icons that show on it (light in
/// Dark, dark in Light). An app bar sets the navigation bar's colour too (black by default), so
/// app bars and the start-up screen use this.
SystemUiOverlayStyle systemBars(Look look) {
  final icons = look.brightness == Brightness.dark ? Brightness.light : Brightness.dark;
  return SystemUiOverlayStyle(
    statusBarColor: const Color(0x00000000),
    statusBarIconBrightness: icons,
    statusBarBrightness: look.brightness,
    systemNavigationBarColor: look.bg,
    systemNavigationBarIconBrightness: icons,
  );
}

// The desktop's fonts (fonts/README.md) and shapes: buttons as its .btn, 50 high with corners of
// 12 and bold 14 Manrope; cards with corners of 12; dialogs with 16, like its panels.
const _buttonSize = Size(64, 50);
const _buttonLabel = TextStyle(fontFamily: 'Manrope', fontWeight: FontWeight.w700, fontSize: 14);
final _buttonShape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(12));

ThemeData neuronTheme(Look look) {
  final theme = ThemeData(
    useMaterial3: true,
    splashFactory: InkRipple.splashFactory,
    brightness: look.brightness,
    fontFamily: 'Manrope',
    scaffoldBackgroundColor: look.bg,
    colorScheme: (look.brightness == Brightness.dark ? ColorScheme.dark : ColorScheme.light)(
      primary: look.accent,
      onPrimary: look.onAccent,
      secondary: look.holo,
      surface: look.surface,
      onSurface: look.text,
      error: look.bad,
      outline: look.line,
    ),
    extensions: [look],
    appBarTheme: AppBarTheme(backgroundColor: Colors.transparent, foregroundColor: look.text, elevation: 0, scrolledUnderElevation: 0, systemOverlayStyle: systemBars(look)),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(backgroundColor: look.button, foregroundColor: look.onButton, side: look.brightness == Brightness.dark ? const BorderSide(color: Color(0xFF8296A2)) : BorderSide.none, shape: _buttonShape, minimumSize: _buttonSize, textStyle: _buttonLabel, padding: const EdgeInsets.symmetric(horizontal: 28)),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(foregroundColor: look.text, side: BorderSide(color: look.line), shape: _buttonShape, minimumSize: _buttonSize, textStyle: _buttonLabel),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(foregroundColor: look.text, shape: _buttonShape, minimumSize: _buttonSize, textStyle: _buttonLabel, padding: const EdgeInsets.symmetric(horizontal: 20)),
    ),
    cardTheme: CardThemeData(
      color: look.surface2,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: BorderSide(color: look.line)),
    ),
    dividerTheme: DividerThemeData(color: look.line, space: 1),
    // In Light a lighter dimming behind a dialog: the default darkens the page to grey.
    dialogTheme: DialogThemeData(
      backgroundColor: look.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      barrierColor: look.brightness == Brightness.light ? const Color(0x330B1220) : null,
    ),
  );
  // Titles (the app bars') in Space Grotesk, as the desktop's headings.
  return theme.copyWith(textTheme: theme.textTheme.copyWith(titleLarge: theme.textTheme.titleLarge!.copyWith(fontFamily: 'SpaceGrotesk')));
}

/// A small upper-case heading over a section, like the desktop's panels.
class SectionTitle extends StatelessWidget {
  const SectionTitle(this.label, {super.key});

  final String label;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 22, 4, 8),
        child: Text(label.toUpperCase(), style: TextStyle(color: context.look.onBackdrop, fontSize: 11, letterSpacing: 2, fontWeight: FontWeight.w600)),
      );
}

/// A notice on the page: a problem in red, anything else quiet.
class Notice extends StatelessWidget {
  const Notice(this.message, {super.key, this.problem = false, this.icon});

  final String message;
  final bool problem;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final look = context.look;
    final colour = problem ? look.bad : look.muted;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Color.alphaBlend(colour.withValues(alpha: .08), look.surface),
        border: Border.all(color: colour.withValues(alpha: .35)),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(children: [
        Icon(icon ?? (problem ? Icons.error_outline : Icons.info_outline), color: colour, size: 20),
        const SizedBox(width: 10),
        Expanded(child: Text(message, style: TextStyle(color: problem ? look.bad : look.text, fontSize: 14))),
      ]),
    );
  }
}

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
String _two(int n) => n.toString().padLeft(2, '0');

/// "30 Nov, 21:05", in this phone's time zone.
String dayTime(String iso) {
  final t = DateTime.parse(iso).toLocal();
  return '${t.day} ${_months[t.month - 1]}, ${_two(t.hour)}:${_two(t.minute)}';
}

/// "2 d 3 h", "1 h 5 min", "Under a minute".
String duration(int seconds) {
  final d = seconds ~/ 86400, h = seconds ~/ 3600 % 24, m = seconds ~/ 60 % 60;
  if (d > 0) return '$d d $h h';
  if (h > 0) return '$h h $m min';
  return m > 0 ? '$m min' : 'Under a minute';
}
