import 'dart:convert';

import 'device_key.dart';
import 'hub.dart';
import 'pairing_link.dart';

/// What this phone keeps about the Hub it is paired with.
class Paired {
  const Paired({
    required this.hubId,
    required this.hubName,
    required this.addresses,
    required this.port,
    required this.fingerprint,
    required this.deviceId,
    required this.deviceName,
    this.pendingApproval = false,
  });

  final String hubId;
  final String hubName;
  final List<String> addresses;
  final int port;
  final String fingerprint;
  final String deviceId;
  final String deviceName;

  final bool pendingApproval;

  Paired copyWith({List<String>? addresses, bool? pendingApproval}) => Paired(
    hubId: hubId, hubName: hubName, addresses: addresses ?? this.addresses,
    port: port, fingerprint: fingerprint, deviceId: deviceId, deviceName: deviceName,
    pendingApproval: pendingApproval ?? this.pendingApproval,
  );

  Map<String, Object> toJson() => {
        'hubId': hubId,
        'hubName': hubName,
        'addresses': addresses,
        'port': port,
        'fingerprint': fingerprint,
        'deviceId': deviceId,
        'deviceName': deviceName,
        if (pendingApproval) 'pendingApproval': true,
      };

  factory Paired.fromJson(Map<String, dynamic> json) => Paired(
        hubId: json['hubId'] as String,
        hubName: json['hubName'] as String,
        addresses: (json['addresses'] as List).cast<String>(),
        port: json['port'] as int,
        fingerprint: json['fingerprint'] as String,
        deviceId: json['deviceId'] as String,
        deviceName: json['deviceName'] as String,
        pendingApproval: json['pendingApproval'] == true,
      );
}

/// The Hub no longer knows this phone: it was removed, not approved, or never got there.
class Unpaired implements Exception {
  Unpaired(this.message);

  final String message;

  @override
  String toString() => message;
}

/// Pairs this phone with the Hub in [link], with a fresh key. Returns what to keep and the
/// device's status: 'active', or 'pending' until one of the user's phones approves it.
Future<(Paired, String)> pairWith(PairingLink link, DeviceKey key, String name) async {
  await key.delete();
  final hub = Hub(addresses: link.addresses, port: link.port, fingerprint: link.fingerprint);
  final answer = await hub.request('POST', '/v1/devices/pair', body: {
    'code': link.code,
    'name': name,
    'platform': 'android',
    'publicKey': await key.publicKey(),
  }) as Map;
  final device = answer['device'] as Map;
  final paired = Paired(
    hubId: link.hubId,
    hubName: link.hubName,
    // The address that answered first next time.
    addresses: [?hub.reachedAt, ...link.addresses.where((a) => a != hub.reachedAt)],
    port: link.port,
    fingerprint: link.fingerprint,
    deviceId: device['id'] as String,
    deviceName: device['name'] as String,
  );
  return (paired, device['status'] as String);
}

/// A paired phone's connection to the Hub. For each 15-minute token it signs a fresh challenge
/// from the Hub with its own key (core/src/devices.ts), and it signs in again when the Hub asks.
class Session {
  Session(this.paired, this.key, {Hub? hub})
      : hub = hub ?? Hub(addresses: paired.addresses, port: paired.port, fingerprint: paired.fingerprint);

  Paired paired;
  final DeviceKey key;
  final Hub hub;

  String? _token;
  DateTime _expiresAt = DateTime.fromMillisecondsSinceEpoch(0);
  Future<void>? _signingIn;

  /// Gets a new token. Throws [Unpaired] when the Hub no longer takes this phone, and
  /// [HubError] 'pending' while it waits for approval.
  Future<void> signIn() => _signingIn ??= _signIn().whenComplete(() => _signingIn = null);

  Future<void> _signIn() async {
    try {
      final asked = await hub.request('POST', '/v1/devices/challenge', body: {'deviceId': paired.deviceId}) as Map;
      final challenge = asked['challenge'] as String;
      final signature = await key.sign(utf8.encode('neuron-token-v1:${paired.hubId}:${paired.deviceId}:$challenge'));
      final got = await hub.request('POST', '/v1/devices/token',
          body: {'deviceId': paired.deviceId, 'challenge': challenge, 'signature': signature}) as Map;
      _token = got['token'] as String;
      _expiresAt = DateTime.parse(got['expiresAt'] as String);
    } on HubError catch (e) {
      if (const {'revoked', 'denied', 'not_found'}.contains(e.code)) throw Unpaired(e.message);
      rethrow;
    }
  }

  /// The Hub's JSON answer to [method] [path], signed in as this phone.
  Future<dynamic> call(String method, String path, {Object? body}) async {
    for (var attempt = 0;; attempt++) {
      if (_token == null || _expiresAt.isBefore(DateTime.now().add(const Duration(seconds: 30)))) await signIn();
      try {
        return await hub.request(method, path, body: body, token: _token);
      } on HubError catch (e) {
        if (e.code != 'signed_out' || attempt > 0) rethrow;
        _token = null; // the token ran out or the Hub restarted: sign in once more
      }
    }
  }

  /// Takes the addresses the Hub has now ([fromHub], from GET /v1/system), home first, so a new
  /// address from DHCP or the VPN is found and the QR's order does not stay. Returns what to
  /// keep, or null when nothing changed or the Hub sent none (a Hub from before 1.6.3). A VPN
  /// address is kept when the Hub lists none (Tailscale down on the Hub for a moment): without
  /// it the phone could not find the Hub from outside, nor learn again.
  Paired? learnAddresses(Object? fromHub) {
    if (fromHub is! List || fromHub.isEmpty || fromHub.any((a) => a is! String)) return null;
    final now = fromHub.cast<String>();
    final learned = [...now, if (!now.any(isVpnAddress)) ...paired.addresses.where(isVpnAddress)];
    if (learned.join(' ') == paired.addresses.join(' ')) return null;
    paired = paired.copyWith(addresses: learned);
    hub.addresses = learned;
    return paired;
  }

  /// This phone's signed answer about a new phone waiting for approval.
  Future<String> approvalSignature(String deviceId, bool approve) =>
      key.sign(utf8.encode('neuron-approval-v1:${paired.hubId}:$deviceId:${approve ? 'approve' : 'deny'}'));
}
