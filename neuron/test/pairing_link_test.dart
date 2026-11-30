import 'package:flutter_test/flutter_test.dart';
import 'package:neuron/src/pairing_link.dart';

void main() {
  // As core/src/network.ts pairingUri writes it (URLSearchParams: spaces as +, commas as %2C).
  const qr = 'neuron://pair?v=1&hub=hub-id&name=NEURON+on+desk&addr=192.168.1.7%2C100.101.102.103&port=7443&fp=abc_DEF-123&code=the-code';

  test('reads every part of a pairing QR', () {
    final link = PairingLink.parse(qr)!;
    expect(link.hubId, 'hub-id');
    expect(link.hubName, 'NEURON on desk');
    expect(link.addresses, ['192.168.1.7', '100.101.102.103']);
    expect(link.port, 7443);
    expect(link.fingerprint, 'abc_DEF-123');
    expect(link.code, 'the-code');
  });

  test('refuses what is not a NEURON pairing code', () {
    for (final text in [
      'https://example.com',
      'neuron://other?v=1',
      qr.replaceFirst('v=1', 'v=2'),
      qr.replaceFirst('&port=7443', '&port=99999'),
      qr.replaceFirst('&code=the-code', ''),
      qr.replaceFirst('&fp=abc_DEF-123', ''),
      qr.replaceFirst('192.168.1.7%2C100.101.102.103', 'hub.example.com'),
      '',
    ]) {
      expect(PairingLink.parse(text), isNull, reason: text);
    }
  });

  test('keeps only IPv4 addresses', () {
    expect(PairingLink.parse(qr.replaceFirst('192.168.1.7%2C', 'fe80%3A%3A1%2Cnot-an-ip%2C'))!.addresses, ['100.101.102.103']);
  });
}
