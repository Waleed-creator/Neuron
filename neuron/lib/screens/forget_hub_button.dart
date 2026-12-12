import 'package:material_ui/material_ui.dart';

import '../src/look.dart';

/// Available when the Hub cannot acknowledge a normal unpair request.
/// A connection failure alone never means the phone was removed.
class ForgetHubButton extends StatelessWidget {
  const ForgetHubButton({super.key, required this.onForget});

  final ValueChanged<String> onForget;

  Future<void> _confirm(BuildContext context) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        scrollable: true,
        title: const Text('Forget Hub on this phone?'),
        content: const Text(
          'This clears the pairing, saved Hub data and tool preferences on this phone. '
          'You’ll need a new QR code to reconnect. If this phone is still listed '
          'in Devices on the computer, remove it there before pairing again.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: const Text('Keep'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: dialog.look.bad,
              foregroundColor: dialog.look.onBad,
            ),
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text('Forget'),
          ),
        ],
      ),
    );
    if (confirmed == true && context.mounted) {
      onForget(
        'Hub forgotten on this phone. Remove its old entry in Devices on the computer if it is still listed.',
      );
    }
  }

  @override
  Widget build(BuildContext context) => TextButton(
    onPressed: () => _confirm(context),
    child: const Text('Forget Hub'),
  );
}
