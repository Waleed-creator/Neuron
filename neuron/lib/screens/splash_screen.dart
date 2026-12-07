import 'dart:ui' as ui;

import 'package:flutter/scheduler.dart' show Ticker;
import 'package:flutter/services.dart' show SystemUiOverlayStyle;
import 'package:material_ui/material_ui.dart';

import '../src/look.dart';

/// The screen while NEURON starts: the desktop's start-up look (NEURON's background, a faint
/// grid, a soft glow, "Securing your session…") around NEURON's orb, drawn live by
/// shaders/orb.frag. Android's own splash before it is only NEURON's background; here
/// everything fades in, the orb already moving, and its aura grows out.
class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key, this.orb});

  /// The compiled shaders/orb.frag; without it the screen shows no orb.
  final ui.FragmentProgram? orb;

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> with SingleTickerProviderStateMixin {
  late final Ticker _ticker = createTicker((elapsed) => _clock.value = elapsed);
  final _clock = ValueNotifier(Duration.zero);
  late final ui.FragmentShader? _shader = widget.orb?.fragmentShader();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // With the phone's animations turned off, the orb stands still.
    final still = MediaQuery.of(context).disableAnimations;
    if (still && _ticker.isActive) _ticker.stop();
    if (!still && !_ticker.isActive) _ticker.start();
  }

  @override
  void dispose() {
    _ticker.dispose();
    _clock.dispose();
    _shader?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final shader = _shader;
    final still = MediaQuery.of(context).disableAnimations;
    // This screen may end above the navigation bar, which has NEURON's background too: centre
    // on the whole display, so the orb sits in the middle of what the eye sees.
    final display = View.of(context).display;
    final middle = display.size.height / display.devicePixelRatio / 2;
    final look = context.look;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: systemBars(look),
      child: Scaffold(
        backgroundColor: look.bg,
        body: TweenAnimationBuilder<double>(
          tween: Tween(begin: 0, end: 1),
          duration: const Duration(milliseconds: 350),
          builder: (context, shown, child) => Opacity(opacity: shown, child: child),
          child: LayoutBuilder(
            builder: (context, box) => Stack(
              children: [
                Positioned.fill(child: CustomPaint(painter: _Backdrop(middle, look))),
                if (shader != null)
                  Positioned(
                    left: (box.maxWidth - _Orb.size) / 2,
                    top: middle - _Orb.size / 2,
                    child: SizedBox.square(
                      dimension: _Orb.size,
                      child: CustomPaint(painter: _Orb(shader, _clock, still: still, colours: look.orb)),
                    ),
                  ),
                Positioned(
                  left: 0,
                  right: 0,
                  top: middle + 153,
                  child: Text(
                    'SECURING YOUR SESSION…',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: look.muted, fontFamily: 'IBMPlexMono', fontSize: 12, letterSpacing: 1.68, fontWeight: FontWeight.w500),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// NEURON's background with the desktop's faint 44-px grid and a soft glow in the middle.
class _Backdrop extends CustomPainter {
  const _Backdrop(this.middle, this.look);

  /// How far down the middle of the display is.
  final double middle;
  final Look look;

  @override
  void paint(Canvas canvas, Size size) {
    final centre = Offset(size.width / 2, middle);
    canvas.drawRect(Offset.zero & size, Paint()..color = look.bg);
    final grid = Paint()
      ..color = look.grid
      ..strokeWidth = 1;
    const step = 44.0;
    for (var x = centre.dx % step; x < size.width; x += step) {
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), grid);
    }
    for (var y = centre.dy % step; y < size.height; y += step) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), grid);
    }
    canvas.drawCircle(
      centre,
      260,
      Paint()..shader = ui.Gradient.radial(centre, 260, [look.glow.withAlpha(0x29), look.glow.withAlpha(0x0D), look.glow.withAlpha(0)], const [0, .4, 1]),
    );
  }

  @override
  bool shouldRepaint(_Backdrop oldDelegate) => oldDelegate.middle != middle || oldDelegate.look != look;
}

/// The orb, redrawn on every tick of [clock].
class _Orb extends CustomPainter {
  _Orb(this.shader, this.clock, {required this.still, required this.colours}) : super(repaint: clock);

  /// Logical pixels; the sphere is 0.62 of half of it (93).
  static const size = 300.0;

  final ui.FragmentShader shader;
  final ValueNotifier<Duration> clock;
  final bool still;
  final OrbColours colours;

  @override
  void paint(Canvas canvas, Size area) {
    final seconds = still ? 0.0 : clock.value.inMicroseconds / 1e6;
    // The aura grows out from the sphere's edge (0.62) over 0.9 s.
    final reach = still ? 1.4 : 0.62 + 0.78 * Curves.easeOut.transform((seconds / .9).clamp(0.0, 1.0));
    shader
      ..setFloat(0, area.width)
      ..setFloat(1, area.height)
      ..setFloat(2, seconds)
      ..setFloat(3, reach);
    var i = 4;
    for (final colour in colours.all) {
      shader
        ..setFloat(i++, colour.r)
        ..setFloat(i++, colour.g)
        ..setFloat(i++, colour.b);
    }
    canvas.drawRect(Offset.zero & area, Paint()..shader = shader);
  }

  @override
  bool shouldRepaint(_Orb oldDelegate) => oldDelegate.still != still || oldDelegate.shader != shader || oldDelegate.colours != colours;
}
