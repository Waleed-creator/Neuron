import 'package:material_ui/material_ui.dart';

import 'look.dart';

/// Every route paints its own opaque surface, including during navigation and splash fades.
class SlateScaffold extends StatelessWidget {
  const SlateScaffold({super.key, this.appBar, this.backdrop, this.backdropColor, required this.body});

  final PreferredSizeWidget? appBar;
  final Widget body;
  final AssetImage? backdrop;
  final Color? backdropColor;

  static AssetImage background(BuildContext context) {
    final orientation = MediaQuery.orientationOf(context).name;
    return AssetImage('assets/slate/${context.look.brightness.name}-$orientation.webp');
  }

  @override
  Widget build(BuildContext context) {
    final look = context.look;
    final image = backdrop ?? background(context);
    return DecoratedBox(
      decoration: BoxDecoration(color: backdropColor ?? look.bg, image: DecorationImage(image: image, fit: BoxFit.fill)),
      child: Scaffold(backgroundColor: Colors.transparent, appBar: appBar, body: body),
    );
  }
}
