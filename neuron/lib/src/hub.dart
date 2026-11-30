import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'spki.dart';

/// The Hub answered with an error: { error, message } (core/src/server.ts).
class HubError implements Exception {
  HubError(this.status, this.code, this.message);

  final int status;
  final String code;
  final String message;

  @override
  String toString() => message;
}

/// No address of the Hub answered. wrongKey: a computer answered, but without the Hub's key.
class HubUnreachable implements Exception {
  HubUnreachable({this.wrongKey = false});

  final bool wrongKey;
}

/// Talks to the NEURON Hub over HTTPS and trusts only the key whose fingerprint came in the
/// pairing QR. No certificate authority is trusted at all, so every connection goes through
/// that check. Addresses are tried in order (home network first, then the family VPN); the
/// one that answered is tried first next time.
class Hub {
  Hub({required this.addresses, required this.port, required this.fingerprint, this.timeout = const Duration(seconds: 4)});

  final List<String> addresses;
  final int port;
  final String fingerprint;
  final Duration timeout;

  /// The address that answered last.
  String? reachedAt;

  HttpClient _client() => HttpClient(context: SecurityContext(withTrustedRoots: false))
    ..connectionTimeout = timeout
    ..badCertificateCallback = (cert, host, port) => keyFingerprint(cert.der) == fingerprint;

  /// The JSON answer to [method] [path], or null for an empty one. Throws [HubError] when the
  /// Hub refuses, [HubUnreachable] when no address answers as the Hub.
  Future<dynamic> request(String method, String path, {Object? body, String? token}) async {
    final order = [?reachedAt, ...addresses.where((a) => a != reachedAt)];
    var wrongKey = false;
    for (final address in order) {
      final client = _client();
      try {
        final req = await client.openUrl(method, Uri(scheme: 'https', host: address, port: port, path: path)).timeout(timeout);
        if (token != null) req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $token');
        if (body != null) {
          final bytes = utf8.encode(jsonEncode(body));
          req.headers.contentType = ContentType.json;
          req.contentLength = bytes.length;
          req.add(bytes);
        }
        final res = await req.close().timeout(timeout);
        final text = await res.transform(utf8.decoder).join().timeout(timeout);
        reachedAt = address;
        final data = text.isEmpty ? null : jsonDecode(text);
        if (res.statusCode >= 400) {
          final error = data is Map ? data : const {};
          throw HubError(res.statusCode, '${error['error'] ?? 'error'}', '${error['message'] ?? 'NEURON answered with an error.'}');
        }
        return data;
      } on HandshakeException {
        wrongKey = true; // someone answered TLS without the Hub's key
      } on SocketException {
        // nothing there: the next address
      } on TimeoutException {
        // too slow: the next address
      } on HttpException {
        // cut off: the next address
      } finally {
        client.close(force: true);
      }
    }
    throw HubUnreachable(wrongKey: wrongKey);
  }
}
