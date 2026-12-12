import 'dart:math' as math;

import 'package:flutter/services.dart' show SystemUiOverlayStyle;
import 'package:material_ui/material_ui.dart';

import '../src/look.dart';
import '../src/slate_scaffold.dart';

/// The same pre-rendered avatar and eye highlights as the desktop loading screen.
class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key, this.leaving = false, this.onFinished});
  final bool leaving;
  final VoidCallback? onFinished;

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen>
    with TickerProviderStateMixin {
  late final _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1200),
  );
  late final _eyes = _pulse.drive(CurveTween(curve: Curves.easeInOut));

  late final _departure = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 340),
  );
  late final _fadingDetails = ReverseAnimation(_departure);

  @override
  void didUpdateWidget(SplashScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.leaving && !oldWidget.leaving) _leave();
  }

  Future<void> _leave() async {
    if (MediaQuery.disableAnimationsOf(context)) {
      _departure.value = 1;
      await WidgetsBinding.instance.endOfFrame;
    } else {
      try {
        await _departure.forward().orCancel;
      } on TickerCanceled {
        return;
      }
    }
    if (mounted) widget.onFinished?.call();
  }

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
    _departure.dispose();
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final look = _visibleLook ?? context.look;
    final theme = look.brightness.name;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: systemBars(look),
      child: LayoutBuilder(
        builder: (context, box) {
          final size = math.max(
            1.0,
            math.min(266.0, math.min(box.maxWidth * .72, box.maxHeight * .62)),
          );
          final padding = MediaQuery.paddingOf(context);
          final center = Offset(
            (box.maxWidth - size) / 2,
            (box.maxHeight - size) / 2,
          );
          final dock = Offset(padding.left, padding.top) + dockedAvatarOffset;
          return Stack(
            fit: StackFit.expand,
            children: [
              ClipRect(
                clipper: _RevealWorkspace(_departure),
                child: RepaintBoundary(
                  child: SlateScaffold(
                    backdrop: _visibleBackground,
                    backdropColor: look.bg,
                    body: Stack(
                      children: [
                        Positioned.fill(
                          child: RepaintBoundary(
                            child: CustomPaint(
                              painter: _LoadingGrid(size, look.grid),
                            ),
                          ),
                        ),
                        Positioned(
                          left: 0,
                          right: 0,
                          top: center.dy + size + 16,
                          child: FadeTransition(
                            opacity: _fadingDetails,
                            child: Text(
                              'SECURING YOUR SESSION…',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: look.onBackdrop,
                                fontFamily: 'IBMPlexMono',
                                fontSize: 12,
                                letterSpacing: 1.68,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              Align(
                alignment: Alignment.topLeft,
                child: AnimatedBuilder(
                  animation: _departure,
                  builder: (context, child) {
                    final t = Curves.easeOutCubic.transform(_departure.value);
                    final position = Offset.lerp(center, dock, t)!;
                    final scale = 1 + (dockedAvatarSize / size - 1) * t;
                    return Transform(
                      transform: Matrix4.identity()
                        ..translateByDouble(position.dx, position.dy, 0, 1)
                        ..scaleByDouble(scale, scale, 1, 1),
                      child: child,
                    );
                  },
                  child: AnimatedOpacity(
                    opacity: _visibleLook == null ? 0 : 1,
                    duration: MediaQuery.disableAnimationsOf(context)
                        ? Duration.zero
                        : const Duration(milliseconds: 220),
                    child: SizedBox.square(
                      dimension: size,
                      child: RepaintBoundary(
                        child: Stack(
                          fit: StackFit.expand,
                          children: [
                            Image.asset(
                              'assets/startup/$theme-avatar.webp',
                              gaplessPlayback: true,
                              excludeFromSemantics: true,
                            ),
                            FadeTransition(
                              opacity: _fadingDetails,
                              child: FadeTransition(
                                opacity: _eyes,
                                child: Image.asset(
                                  'assets/startup/$theme-eyes.webp',
                                  gaplessPlayback: true,
                                  excludeFromSemantics: true,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// Reveal the prepared workspace from the header down without blending two full screens.
class _RevealWorkspace extends CustomClipper<Rect> {
  _RevealWorkspace(this.progress) : super(reclip: progress);
  final Animation<double> progress;

  @override
  Rect getClip(Size size) => Rect.fromLTRB(
    0,
    size.height * Curves.easeInOutCubic.transform(progress.value),
    size.width,
    size.height,
  );

  @override
  bool shouldReclip(_RevealWorkspace oldClipper) =>
      oldClipper.progress != progress;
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
    canvas.drawPath(
      grid,
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = .725,
    );
  }

  @override
  bool shouldRepaint(_LoadingGrid oldDelegate) =>
      oldDelegate.avatarSize != avatarSize || oldDelegate.color != color;
}
