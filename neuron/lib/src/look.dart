import 'package:flutter/services.dart' show SystemUiOverlayStyle;
import 'package:material_ui/material_ui.dart';

// NEURON's dark "hologram" look, the same colours as the desktop (src/styles.css).
const bg = Color(0xFF070B12);
const surface = Color(0xFF0E1522);
const surface2 = Color(0xFF121B2B);
const holo = Color(0xFF5EE6F5);
const accent = Color(0xFF38D5F0);
const text = Color(0xFFE6EDF7);
const muted = Color(0xFF8C9AB0);
const line = Color(0x298CAFDC);
const good = Color(0xFF34D399);
const warn = Color(0xFFFBBF24);
const bad = Color(0xFFF87171);

/// Light icons on NEURON's background in the status and navigation bars. An app bar sets the
/// navigation bar's colour too (black by default), so app bars and the start-up screen use this.
const systemBars = SystemUiOverlayStyle(
  statusBarColor: Color(0x00000000),
  statusBarIconBrightness: Brightness.light,
  statusBarBrightness: Brightness.dark,
  systemNavigationBarColor: bg,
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

final neuronTheme = ThemeData(
  useMaterial3: true,
  brightness: Brightness.dark,
  scaffoldBackgroundColor: bg,
  colorScheme: const ColorScheme.dark(
    primary: accent,
    onPrimary: Color(0xFF04121A),
    secondary: holo,
    surface: surface,
    onSurface: text,
    error: bad,
    outline: line,
  ),
  appBarTheme: const AppBarTheme(backgroundColor: bg, foregroundColor: text, elevation: 0, scrolledUnderElevation: 0, systemOverlayStyle: systemBars),
  cardTheme: CardThemeData(
    color: surface2,
    elevation: 0,
    margin: EdgeInsets.zero,
    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: line)),
  ),
  dividerTheme: const DividerThemeData(color: line, space: 1),
);

/// A small upper-case heading over a section, like the desktop's panels.
class SectionTitle extends StatelessWidget {
  const SectionTitle(this.label, {super.key});

  final String label;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 22, 4, 8),
        child: Text(label.toUpperCase(), style: const TextStyle(color: muted, fontSize: 11, letterSpacing: 2, fontWeight: FontWeight.w600)),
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
    final colour = problem ? bad : muted;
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
        Expanded(child: Text(message, style: TextStyle(color: problem ? bad : text, fontSize: 14))),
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
