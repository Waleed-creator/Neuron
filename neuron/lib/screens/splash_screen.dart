import 'dart:math' as math;

import 'package:flutter/services.dart' show SystemUiOverlayStyle;
import 'package:material_ui/material_ui.dart';

import '../src/look.dart';
import '../src/slate_scaffold.dart';

/// The same pre-rendered avatar and eye highlights as the desktop loading screen.
class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> with SingleTickerProviderStateMixin {
  late final _pulse = AnimationController(vsync: this, duration: const Duration(milliseconds: 1200));
  late final _eyes = _pulse.drive(CurveTween(curve: Curves.easeInOut));

  AssetImage? _background;
  AssetImage? _visibleBackground;
  Look? _visibleLook;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final background = SlateScaffold.background(context);
    if (_background != background) {
      _background = background;
      _prepare(background, context.look);
    }
    _syncEyes();
  }

  Future<void> _prepare(AssetImage background, Look look) async {
    final theme = look.brightness.name;
    await Future.wait([
      precacheImage(background, context),
      precacheImage(AssetImage('assets/startup/$theme-avatar.webp'), context),
      precacheImage(AssetImage('assets/startup/$theme-eyes.webp'), context),
    ]);
    if (!mounted || _background != background) return;
    setState(() {
      _visibleBackground = background;
      _visibleLook = look;
    });
    _syncEyes();
  }

  void _syncEyes() {
    if (_visibleLook == null || MediaQuery.disableAnimationsOf(context)) {
      _pulse.reset();
    } else if (!_pulse.isAnimating) {
      _pulse.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final look = _visibleLook ?? context.look;
    final theme = look.brightness.name;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: systemBars(look),
      child: SlateScaffold(
        backdrop: _visibleBackground,
        backdropColor: look.bg,
        body: AnimatedOpacity(
          opacity: _visibleLook == null ? 0 : 1,
          duration: MediaQuery.disableAnimationsOf(context) ? Duration.zero : const Duration(milliseconds: 220),
          child: LayoutBuilder(
            builder: (context, box) {
              final middle = box.maxHeight / 2;
              final size = math.min(266.0, math.min(box.maxWidth * .72, box.maxHeight * .62));
              return Stack(
                children: [
                  Positioned.fill(child: RepaintBoundary(child: CustomPaint(painter: _LoadingGrid(size, look.grid)))),
                  Center(
                    child: SizedBox.square(
                      dimension: size,
                      child: Stack(
                        fit: StackFit.expand,
                        clipBehavior: Clip.none,
                        children: [
                          Image.asset('assets/startup/$theme-avatar.webp', gaplessPlayback: true, excludeFromSemantics: true),
                          FadeTransition(
                            opacity: _eyes,
                            child: Image.asset('assets/startup/$theme-eyes.webp', gaplessPlayback: true, excludeFromSemantics: true),
                          ),
                        ],
                      ),
                    ),
                  ),
                  Positioned(
                    left: 0,
                    right: 0,
                    top: middle + size / 2 + 16,
                    child: Text(
                      'SECURING YOUR SESSION…',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: look.onBackdrop, fontFamily: 'IBMPlexMono', fontSize: 12, letterSpacing: 1.68, fontWeight: FontWeight.w500),
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

class _LoadingGrid extends CustomPainter {
  const _LoadingGrid(this.avatarSize, this.color);

  final double avatarSize;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    if (avatarSize <= 0) return;
    final center = size.center(Offset.zero);
    final origin = center.translate(0, -avatarSize * .023);
    final grid = Path();
    Offset project(Offset point) {
      final delta = point - origin;
      final x = delta.dx / (avatarSize * .667);
      final y = delta.dy / (avatarSize * .695);
      final bend = math.max(0.0, 1 - x * x - y * y);
      return point + delta * (.34 * bend * bend);
    }

    void line(Offset start, Offset end) {
      final segments = ((end - start).distance / 8).ceil();
      grid.moveTo(start.dx, start.dy);
      for (var i = 1; i <= segments; i++) {
        final point = project(Offset.lerp(start, end, i / segments)!);
        grid.lineTo(point.dx, point.dy);
      }
    }

    const spacing = 44.0;
    for (var x = center.dx % spacing; x < size.width; x += spacing) {
      if ((x - origin.dx).abs() >= avatarSize * .667) {
        grid.moveTo(x, 0);
        grid.lineTo(x, size.height);
      } else {
        line(Offset(x, 0), Offset(x, size.height));
      }
    }
    for (var y = center.dy % spacing; y < size.height; y += spacing) {
      if ((y - origin.dy).abs() >= avatarSize * .695) {
        grid.moveTo(0, y);
        grid.lineTo(size.width, y);
      } else {
        line(Offset(0, y), Offset(size.width, y));
      }
    }
    canvas.drawPath(grid, Paint()..color = color..style = PaintingStyle.stroke..strokeWidth = .725);
  }

  @override
  bool shouldRepaint(_LoadingGrid oldDelegate) => oldDelegate.avatarSize != avatarSize || oldDelegate.color != color;
}
