import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';

/// The SHA-256 of a certificate's public key (its SubjectPublicKeyInfo), base64url without
/// padding: what the pairing QR carries as the Hub's fingerprint (keyFingerprint in
/// core/src/tls.ts). Pinning the key, not the certificate, lets the Hub renew its certificate.
String keyFingerprint(Uint8List certificateDer) =>
    base64Url.encode(sha256.convert(subjectPublicKeyInfo(certificateDer)).bytes).replaceAll('=', '');

/// The SubjectPublicKeyInfo of an X.509 certificate (DER), as its own DER bytes.
Uint8List subjectPublicKeyInfo(Uint8List der) {
  final tbs = _Der(der).inside(0x30).inside(0x30);
  if (tbs.tag == 0xa0) tbs.skip(); // version
  for (var i = 0; i < 5; i++) {
    tbs.skip(); // serial number, signature algorithm, issuer, validity, subject
  }
  return tbs.whole(0x30);
}

/// Reads DER one element at a time, within [end].
class _Der {
  _Der(this.bytes, [this.pos = 0, int? end]) : end = end ?? bytes.length;

  final Uint8List bytes;
  int pos;
  final int end;

  static const _bad = FormatException('not an X.509 certificate');

  int get tag => pos < end ? bytes[pos] : throw _bad;

  /// Where the element at [pos] has its content: (start, end).
  (int, int) _content() {
    if (pos + 2 > end) throw _bad;
    var i = pos + 1;
    var length = bytes[i++];
    if (length & 0x80 != 0) {
      final count = length & 0x7f;
      if (count == 0 || count > 4 || i + count > end) throw _bad;
      length = 0;
      for (var k = 0; k < count; k++) {
        length = (length << 8) | bytes[i++];
      }
    }
    if (i + length > end) throw _bad;
    return (i, i + length);
  }

  /// Steps into the element at [pos], which must have [expected] as its tag.
  _Der inside(int expected) {
    if (tag != expected) throw _bad;
    final (start, stop) = _content();
    pos = stop;
    return _Der(bytes, start, stop);
  }

  void skip() => pos = _content().$2;

  /// The element at [pos], tag and length included.
  Uint8List whole(int expected) {
    if (tag != expected) throw _bad;
    final start = pos;
    pos = _content().$2;
    return Uint8List.sublistView(bytes, start, pos);
  }
}
