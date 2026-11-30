import 'dart:io';

/// What the desktop's pairing QR carries (pairingUri in core/src/network.ts):
/// neuron://pair?v=1&hub=…&name=…&addr=192.168.1.7,100.101.102.103&port=7443&fp=…&code=…
class PairingLink {
  const PairingLink({
    required this.hubId,
    required this.hubName,
    required this.addresses,
    required this.port,
    required this.fingerprint,
    required this.code,
  });

  final String hubId;
  final String hubName;

  /// IPv4 addresses to try, home network first, then the family VPN.
  final List<String> addresses;
  final int port;

  /// base64url SHA-256 of the Hub's public key: the only key this phone will trust.
  final String fingerprint;

  /// One-time code, good for 10 minutes.
  final String code;

  /// The link in [text], or null when it is not a NEURON pairing code this app understands.
  static PairingLink? parse(String text) {
    final uri = Uri.tryParse(text.trim());
    if (uri == null || uri.scheme != 'neuron' || uri.host != 'pair') return null;
    final q = uri.queryParameters;
    final port = int.tryParse(q['port'] ?? '');
    final addresses = (q['addr'] ?? '')
        .split(',')
        .map((a) => a.trim())
        .where((a) => InternetAddress.tryParse(a)?.type == InternetAddressType.IPv4)
        .toList();
    final hubId = q['hub'] ?? '', fingerprint = q['fp'] ?? '', code = q['code'] ?? '';
    if (q['v'] != '1' || port == null || port < 1 || port > 65535 || addresses.isEmpty) return null;
    if (hubId.isEmpty || fingerprint.isEmpty || code.isEmpty) return null;
    final name = (q['name'] ?? '').trim();
    return PairingLink(
      hubId: hubId,
      hubName: name.isEmpty ? 'NEURON' : name,
      addresses: addresses,
      port: port,
      fingerprint: fingerprint,
      code: code,
    );
  }
}
