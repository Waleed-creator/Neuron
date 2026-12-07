import 'package:flutter/services.dart' show SystemUiOverlayStyle;
import 'package:material_ui/material_ui.dart';

// NEURON's two dark looks, the same as the desktop's (src/styles.css): Cyan, and Laal (red on
// black). Each phone keeps its own choice (Store, Home's Theme button).

// Good, warning and problem colours are the same in both looks.
const good = Color(0xFF34D399);
const warn = Color(0xFFFBBF24);
const bad = Color(0xFFF87171);
/// Dark text on [bad] ("Unpair", "Remove"), readable in both looks.
const onBad = Color(0xFF04121A);

/// One look's colours. Screens get the current one with `context.look`.
class Look extends ThemeExtension<Look> {
  const Look({
    required this.palette,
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
    required this.glow,
    required this.orb,
  });

  final Palette palette;
  final Color bg, surface, surface2, holo, accent, onAccent, text, muted, line;

  /// Filled buttons ("Approve") and the text on them.
  final Color button, onButton;

  /// The start-up screen's faint grid and the glow behind its orb.
  final Color grid, glow;
  final OrbColours orb;

  @override
  Look copyWith() => this;

  // A new look comes in at once (MaterialApp has no theme animation), as on the desktop.
  @override
  Look lerp(Look? other, double t) => t < .5 || other == null ? this : other;
}

const cyanLook = Look(
  palette: Palette.cyan,
  bg: Color(0xFF070B12),
  surface: Color(0xFF0E1522),
  surface2: Color(0xFF121B2B),
  holo: Color(0xFF5EE6F5),
  accent: Color(0xFF38D5F0),
  onAccent: Color(0xFF04121A),
  button: Color(0xFF38D5F0),
  onButton: Color(0xFF04121A),
  text: Color(0xFFE6EDF7),
  muted: Color(0xFF8C9AB0),
  line: Color(0x298CAFDC),
  grid: Color(0x0F8CAFDC),
  glow: Color(0xFF5EE6F5),
  orb: cyanOrb,
);

// #DF001D is too dark for small text on black: text and small marks use #E2485C or #EF6C7B.
const laalLook = Look(
  palette: Palette.laal,
  bg: Color(0xFF000000),
  surface: Color(0xFF120507),
  surface2: Color(0xFF1A080B),
  holo: Color(0xFFEF6C7B),
  accent: Color(0xFFE2485C),
  onAccent: Color(0xFF120003),
  button: Color(0xFFDF001D),
  onButton: Color(0xFFFFFFFF),
  text: Color(0xFFF2E6E7),
  muted: Color(0xFFB39A9E),
  line: Color(0x29EF6C7B),
  grid: Color(0x0FEF6C7B),
  glow: Color(0xFFDF001D),
  orb: laalOrb,
);

/// The looks a phone can choose, with the colour of their dot in the Theme sheet.
enum Palette {
  cyan('Cyan', Color(0xFF38D5F0)),
  laal('Laal', Color(0xFFDF001D));

  const Palette(this.label, this.dot);

  final String label;
  final Color dot;

  Look get look => this == laal ? laalLook : cyanLook;
}

extension LookOf on BuildContext {
  /// The current look; Cyan where NEURON's theme is not in place (some tests).
  Look get look => Theme.of(this).extension<Look>() ?? cyanLook;
}

/// Light icons on NEURON's background in the status and navigation bars. An app bar sets the
/// navigation bar's colour too (black by default), so app bars and the start-up screen use this.
SystemUiOverlayStyle systemBars(Look look) => SystemUiOverlayStyle(
      statusBarColor: const Color(0x00000000),
      statusBarIconBrightness: Brightness.light,
      statusBarBrightness: Brightness.dark,
      systemNavigationBarColor: look.bg,
      systemNavigationBarIconBrightness: Brightness.light,
    );

/// The colours of NEURON's orb (shaders/orb.frag): the sphere from dark to bright, its lit rim
/// and highlight, then the aura's smoke and bright wisps.
class OrbColours {
  const OrbColours({
    required this.deep,
    required this.mid,
    required this.light,
    required this.white,
    required this.rim,
    required this.shine,
    required this.smoke,
    required this.wisp,
  });

  final Color deep, mid, light, white, rim, shine, smoke, wisp;

  /// In the order the shader takes them.
  List<Color> get all => [deep, mid, light, white, rim, shine, smoke, wisp];
}

const cyanOrb = OrbColours(
  deep: Color(0xFF002640),
  mid: Color(0xFF1799C7),
  light: Color(0xFF94EDFC),
  white: Color(0xFFF2FFFF),
  rim: Color(0xFF4DD9FF),
  shine: Color(0xFFE6FFFF),
  smoke: Color(0xFF0F6180),
  wisp: Color(0xFFBFFAFF),
);

const laalOrb = OrbColours(
  deep: Color(0xFF90000C),
  mid: Color(0xFFDF001D),
  light: Color(0xFFEF6C7B),
  white: Color(0xFFFFFFFF),
  rim: Color(0xFFE2485C),
  shine: Color(0xFFF6B0AE),
  smoke: Color(0xFF90000C),
  wisp: Color(0xFFF6B0AE),
);

ThemeData neuronTheme(Look look) => ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: look.bg,
      colorScheme: ColorScheme.dark(
        primary: look.accent,
        onPrimary: look.onAccent,
        secondary: look.holo,
        surface: look.surface,
        onSurface: look.text,
        error: bad,
        outline: look.line,
      ),
      extensions: [look],
      appBarTheme: AppBarTheme(backgroundColor: look.bg, foregroundColor: look.text, elevation: 0, scrolledUnderElevation: 0, systemOverlayStyle: systemBars(look)),
      filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(backgroundColor: look.button, foregroundColor: look.onButton)),
      cardTheme: CardThemeData(
        color: look.surface2,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: look.line)),
      ),
      dividerTheme: DividerThemeData(color: look.line, space: 1),
    );

/// A small upper-case heading over a section, like the desktop's panels.
class SectionTitle extends StatelessWidget {
  const SectionTitle(this.label, {super.key});

  final String label;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 22, 4, 8),
        child: Text(label.toUpperCase(), style: TextStyle(color: context.look.muted, fontSize: 11, letterSpacing: 2, fontWeight: FontWeight.w600)),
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
    final colour = problem ? bad : look.muted;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: colour.withValues(alpha: .08),
        border: Border.all(color: colour.withValues(alpha: .35)),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(children: [
        Icon(icon ?? (problem ? Icons.error_outline : Icons.info_outline), color: colour, size: 20),
        const SizedBox(width: 10),
        Expanded(child: Text(message, style: TextStyle(color: problem ? bad : look.text, fontSize: 14))),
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
