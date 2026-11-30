import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:neuron/src/device_key.dart';
import 'package:neuron/src/pairing_link.dart';
import 'package:neuron/src/session.dart';

// On the phone itself: the Android Keystore key and the app's Hub code, against a test core
// on the computer reached through `adb reverse` (the phone's 127.0.0.1:<port> is the
// computer's). The pairing QR's text comes in with --dart-define=PAIRING_LINK=…
const pairingLink = String.fromEnvironment('PAIRING_LINK');

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('pairs with a Keystore key, signs in twice and unpairs', (tester) async {
    final link = PairingLink.parse(pairingLink);
    expect(link, isNotNull, reason: 'run with --dart-define=PAIRING_LINK=<the QR text>');
    final local = PairingLink(
      hubId: link!.hubId,
      hubName: link.hubName,
      addresses: const ['127.0.0.1'],
      port: link.port,
      fingerprint: link.fingerprint,
      code: link.code,
    );
    const key = KeystoreKey();
    final name = await phoneName();
    expect(name, isNot('Android phone'));

    final (paired, status) = await pairWith(local, key, name);
    expect(status, 'active');
    final session = Session(paired, key);
    expect((await session.call('GET', '/v1/system') as Map)['version'], isNotEmpty);
    // The key stays in the Keystore: a fresh challenge is signed again.
    await session.signIn();
    expect((await session.call('GET', '/v1/devices') as Map)['devices'], [containsPair('name', name)]);

    await session.call('DELETE', '/v1/devices/${paired.deviceId}');
    await key.delete();
  });
}
