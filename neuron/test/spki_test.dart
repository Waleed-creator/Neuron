import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:neuron/src/spki.dart';

// hub-cert.pem: made by the core's own tls.ts (P-256); rsa-cert.pem: made by openssl. Their
// fingerprints were worked out by Node and openssl, not by this code.
Uint8List der(String name) {
  final pem = File('test/fixtures/$name.pem').readAsStringSync();
  return base64.decode(pem.split('\n').where((l) => l.isNotEmpty && !l.startsWith('-----')).join());
}

String expected(String name) => File('test/fixtures/$name.fingerprint').readAsStringSync().trim();

void main() {
  test("finds the Hub key's fingerprint in the Hub's certificate", () {
    expect(keyFingerprint(der('hub-cert')), expected('hub-cert'));
  });

  test('reads certificates from other software too', () {
    expect(keyFingerprint(der('rsa-cert')), expected('rsa-cert'));
  });

  test('refuses bytes that are not a certificate', () {
    expect(() => keyFingerprint(Uint8List.fromList([0x30, 0x82, 0xff, 0xff, 0])), throwsFormatException);
    expect(() => keyFingerprint(Uint8List(0)), throwsFormatException);
  });
}
