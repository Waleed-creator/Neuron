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

// Family VPN addresses (Tailscale): 100.64.0.0/10.
final _vpn = RegExp(r'^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.');

/// Whether [address] is on the family VPN (Tailscale), not the home network.
bool isVpnAddress(String address) => _vpn.hasMatch(address);

/// No address of the Hub answered. wrongKey: a computer answered, but without the Hub's key.
class HubUnreachable implements Exception {
  HubUnreachable({this.wrongKey = false});

  final bool wrongKey;
}

/// One address did not answer as the Hub. sent: the request may have reached the Hub before
/// the answer was lost, so sending it again could do it twice.
class _NoAnswer implements Exception {
  _NoAnswer({this.wrongKey = false, this.sent = false});

  final bool wrongKey;
  final bool sent;
}

/// Talks to the NEURON Hub over HTTPS and trusts only the key whose fingerprint came in the
/// pairing QR. No certificate authority is trusted at all, so every connection goes through
/// that check. The connection stays open between requests, so one TLS handshake serves many
/// (on a slow mobile network each handshake costs seconds). When the address in use stops
/// answering, all addresses are tried at once and the first to answer is used from then on.
/// The addresses come home first (core/src/network.ts): while a later one is in use, the
/// earlier ones are asked again now and then, so back home the phone leaves the VPN.
class Hub {
  Hub({
    required this.addresses,
    required this.port,
    required this.fingerprint,
    this.timeout = const Duration(seconds: 4),
    this.patience = const Duration(seconds: 10),
    this.recheck = const Duration(seconds: 30),
  });

  /// Home addresses first, then the VPN. The Hub may send newer ones (Session.learnAddresses).
  List<String> addresses;
  final int port;
  final String fingerprint;

  /// How long an address may take to open a connection.
  final Duration timeout;

  /// How long an answer may take once the request is on its way. On mobile data Tailscale
  /// moves the connection between paths every few seconds, and each move goes quiet for a
  /// moment: waiting that out is cheaper than a new connection and TLS handshake.
  final Duration patience;

  /// How often the addresses before [reachedAt] are asked again.
  final Duration recheck;

  /// The address that answered last.
  String? reachedAt;

  /// The open connection to [reachedAt].
  HttpClient? _client;

  DateTime _askedEarlier = DateTime.fromMillisecondsSinceEpoch(0);

  // The connection outlives the 30-second refresh, and the phone closes it before the Hub's 65 s
  // (core/src/server.ts), so a request is never sent on a connection the Hub is closing.
  HttpClient _newClient() => HttpClient(context: SecurityContext(withTrustedRoots: false))
    ..connectionTimeout = timeout
    ..idleTimeout = const Duration(seconds: 45)
    ..badCertificateCallback = (cert, host, port) => keyFingerprint(cert.der) == fingerprint;

  /// The JSON answer to [method] [path], or null for an empty one. Throws [HubError] when the
  /// Hub refuses, [HubUnreachable] when no address answers as the Hub.
  Future<dynamic> request(String method, String path, {Object? body, String? token}) async {
    final known = reachedAt;
    if (known != null) {
      try {
        final answer = await _send(_client ??= _newClient(), known, method, path, body: body, token: token);
        _askEarlier(known);
        return answer;
      } on _NoAnswer catch (e) {
        _client?.close(force: true);
        _client = null;
        // A request that changes something is not sent twice: the Hub may have done it already.
        if (e.sent && method != 'GET') throw HubUnreachable(wrongKey: e.wrongKey);
      }
    }
    final (address, client) = await _find();
    reachedAt = address;
    _client = client;
    try {
      return await _send(client, address, method, path, body: body, token: token);
    } on _NoAnswer catch (e) {
      client.close(force: true);
      _client = null;
      throw HubUnreachable(wrongKey: e.wrongKey);
    }
  }

  /// Back home the VPN address still answers, only slower than the home one. So while [known]
  /// works, the addresses before it are asked beside it, once per [recheck], and the first to
  /// answer is used from the next request on. The request in flight finishes on the old one.
  void _askEarlier(String known) {
    final earlier = addresses.takeWhile((a) => a != known).toList();
    if (earlier.isEmpty || DateTime.now().difference(_askedEarlier) < recheck) return;
    _askedEarlier = DateTime.now();
    _find(earlier).then((found) {
      final (address, client) = found;
      if (reachedAt != known) {
        client.close(force: true); // moved on meanwhile
        return;
      }
      final old = _client;
      reachedAt = address;
      _client = client;
      old?.close();
    }, onError: (Object _) {}); // still away from home
  }

  /// Asks every address (or those [among]) at once whether it is the Hub; the first to answer
  /// wins, with its connection still open. The question changes nothing on the Hub, so asking
  /// all is safe.
  Future<(String, HttpClient)> _find([List<String>? among]) {
    final addresses = among ?? this.addresses;
    if (addresses.isEmpty) throw HubUnreachable();
    final found = Completer<(String, HttpClient)>();
    final clients = <HttpClient>[];
    var left = addresses.length;
    var wrongKey = false;
    for (final address in addresses) {
      final client = _newClient();
      clients.add(client);
      _send(client, address, 'GET', '/v1/health').then((_) {
        if (found.isCompleted) {
          client.close(force: true);
          return;
        }
        found.complete((address, client));
        for (final other in clients) {
          if (other != client) other.close(force: true);
        }
      }, onError: (Object e) {
        if (e is _NoAnswer && e.wrongKey) wrongKey = true;
        client.close(force: true);
        if (--left == 0 && !found.isCompleted) found.completeError(HubUnreachable(wrongKey: wrongKey));
      });
    }
    return found.future;
  }

  Future<dynamic> _send(HttpClient client, String address, String method, String path, {Object? body, String? token}) async {
    var sent = false;
    final HttpClientResponse res;
    final String text;
    try {
      final req = await client.openUrl(method, Uri(scheme: 'https', host: address, port: port, path: path)).timeout(timeout);
      if (token != null) req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $token');
      if (body != null) {
        final bytes = utf8.encode(jsonEncode(body));
        req.headers.contentType = ContentType.json;
        req.contentLength = bytes.length;
        req.add(bytes);
      }
      sent = true;
      res = await req.close().timeout(patience);
      text = await res.transform(utf8.decoder).join().timeout(patience);
    } on HandshakeException {
      throw _NoAnswer(wrongKey: true); // someone answered TLS without the Hub's key
    } on SocketException {
      throw _NoAnswer(sent: sent); // nothing there, or the connection broke
    } on TimeoutException {
      throw _NoAnswer(sent: sent); // too slow
    } on HttpException {
      throw _NoAnswer(sent: sent); // cut off
    }
    final data = text.isEmpty ? null : jsonDecode(text);
    if (res.statusCode >= 400) {
      final error = data is Map ? data : const {};
      throw HubError(res.statusCode, '${error['error'] ?? 'error'}', '${error['message'] ?? 'NEURON answered with an error.'}');
    }
    return data;
  }
}
