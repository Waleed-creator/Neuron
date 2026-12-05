import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:neuron/src/device_key.dart';
import 'package:neuron/src/hub.dart';
import 'package:neuron/src/pairing_link.dart';
import 'package:neuron/src/session.dart';

// The app's Hub code against the real NEURON core (core/dist/neuron-core.js, made by
// `npm run build` in the repository), on a socket, data folder and port of its own, over
// HTTPS with the core's own certificate. Node stands in for the phone's Keystore.

const corePath = '../core/dist/neuron-core.js';
const owner = {'name': 'Waleed', 'username': 'waleed', 'password': 'correct horse 1!'};

/// A phone key held by Node (the Android Keystore exists only on the phone).
class NodeKey implements DeviceKey {
  NodeKey(Directory dir, String name) : _pem = File('${dir.path}/$name.pem');

  final File _pem;

  Future<String> _node(String script, List<String> args) async {
    final result = await Process.run('node', ['-e', script, ...args]);
    if (result.exitCode != 0) throw StateError('${result.stderr}');
    return (result.stdout as String).trim();
  }

  @override
  Future<String> publicKey() async {
    if (!_pem.existsSync()) {
      await _node(
          "const c=require('crypto');require('fs').writeFileSync(process.argv[1],c.generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({type:'pkcs8',format:'pem'}))",
          [_pem.path]);
    }
    return _node(
        "process.stdout.write(require('crypto').createPublicKey(require('fs').readFileSync(process.argv[1])).export({type:'spki',format:'der'}).toString('base64'))",
        [_pem.path]);
  }

  @override
  Future<String> sign(List<int> data) => _node(
      "process.stdout.write(require('crypto').sign('sha256',Buffer.from(process.argv[2],'base64'),require('fs').readFileSync(process.argv[1])).toString('base64'))",
      [_pem.path, base64.encode(data)]);

  @override
  Future<void> delete() async {
    if (_pem.existsSync()) _pem.deleteSync();
  }
}

void main() {
  late Directory work;
  late Process core;
  late String socket;
  late int port;
  late String desktop; // the desktop's session token

  // A request from the desktop, on the core's Unix socket.
  Future<Map<String, dynamic>> onDesktop(String method, String path, {String? token, Object? body}) async {
    final result = await Process.run('curl', [
      '-s', '--unix-socket', socket, '-X', method,
      if (token != null) ...['-H', 'authorization: Bearer $token'],
      if (body != null) ...['-H', 'content-type: application/json', '-d', jsonEncode(body)],
      'http://core$path',
    ]);
    final out = result.stdout as String;
    return out.isEmpty ? {} : jsonDecode(out) as Map<String, dynamic>;
  }

  // A new pairing QR. The test core listens on 127.0.0.1 only.
  Future<PairingLink> newLink() async {
    final link = PairingLink.parse((await onDesktop('POST', '/v1/devices/pairing', token: desktop))['qr'] as String)!;
    return PairingLink(hubId: link.hubId, hubName: link.hubName, addresses: const ['127.0.0.1'], port: link.port, fingerprint: link.fingerprint, code: link.code);
  }

  setUp(() async {
    if (!File(corePath).existsSync()) fail('$corePath is missing: run `npm run build` in the repository first');
    work = Directory.systemTemp.createTempSync('neuron-app-');
    socket = '${work.path}/core.sock';
    final probe = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
    port = probe.port;
    await probe.close();
    core = await Process.start('node', [corePath], environment: {
      'NEURON_CORE_SOCKET': socket,
      'NEURON_CORE_DATA': '${work.path}/data',
      'NEURON_HUB_PORT': '$port',
      'NEURON_HUB_HOST': '127.0.0.1',
      'NEURON_CORE_LINGER': '0',
    });
    core.stdout.drain<void>();
    core.stderr.drain<void>();
    for (var i = 0; i < 100 && (await onDesktop('GET', '/v1/health').catchError((_) => <String, dynamic>{}))['status'] != 'ok'; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    desktop = (await onDesktop('POST', '/v1/household/setup', body: owner))['token'] as String;
  });

  tearDown(() async {
    core.kill();
    await core.exitCode;
    work.deleteSync(recursive: true);
  });

  test('pairs with its own key, signs in and reads the Hub', () async {
    final key = NodeKey(work, 'a');
    final (paired, status) = await pairWith(await newLink(), key, 'Pixel 7');
    expect(status, 'active');
    expect(paired.deviceName, 'Pixel 7');
    expect(paired.addresses.first, '127.0.0.1');

    final session = Session(paired, key);
    expect((await session.call('GET', '/v1/system') as Map)['version'], isNotEmpty);
    expect(((await session.call('GET', '/v1/activity') as Map)['entries'] as List).map((e) => e['action']), contains('device paired'));
    expect((await session.call('GET', '/v1/devices') as Map)['devices'], [containsPair('current', true)]);
  });

  test('a code works once', () async {
    final link = await newLink();
    await pairWith(link, NodeKey(work, 'a'), 'Pixel 7');
    expect(pairWith(link, NodeKey(work, 'b'), 'Other'), throwsA(isA<HubError>().having((e) => e.code, 'code', 'pairing_expired')));
  });

  test('a second phone waits until the first approves it', () async {
    final keyA = NodeKey(work, 'a'), keyB = NodeKey(work, 'b');
    final first = Session((await pairWith(await newLink(), keyA, 'Pixel 7')).$1, keyA);
    final (pairedB, status) = await pairWith(await newLink(), keyB, 'Galaxy A54');
    expect(status, 'pending');
    final second = Session(pairedB, keyB);
    await expectLater(second.signIn(), throwsA(isA<HubError>().having((e) => e.code, 'code', 'pending')));

    final waiting = (await first.call('GET', '/v1/approvals') as Map)['devices'] as List;
    expect(waiting.map((d) => d['name']), ['Galaxy A54']);
    final id = pairedB.deviceId;
    await first.call('POST', '/v1/approvals/$id', body: {'approve': true, 'signature': await first.approvalSignature(id, true)});
    expect((await second.call('GET', '/v1/system') as Map)['version'], isNotEmpty);
  });

  test('a removed phone learns it is no longer paired', () async {
    final keyA = NodeKey(work, 'a'), keyB = NodeKey(work, 'b');
    final first = Session((await pairWith(await newLink(), keyA, 'Pixel 7')).$1, keyA);
    final lost = Session((await pairWith(await newLink(), keyB, 'Lost phone')).$1, keyB);
    final id = lost.paired.deviceId;
    await first.call('POST', '/v1/approvals/$id', body: {'approve': true, 'signature': await first.approvalSignature(id, true)});
    await lost.call('GET', '/v1/system'); // has a token now
    await onDesktop('DELETE', '/v1/devices/$id', token: desktop);
    // Its token stops working, and signing in again is refused for good.
    await expectLater(lost.call('GET', '/v1/system'), throwsA(isA<Unpaired>()));
  });

  test('with the last phone removed, the Hub stops answering on the network', () async {
    final key = NodeKey(work, 'a');
    final only = Session((await pairWith(await newLink(), key, 'Pixel 7')).$1, key);
    await only.call('GET', '/v1/system');
    await onDesktop('DELETE', '/v1/devices/${only.paired.deviceId}', token: desktop);
    expect(only.call('GET', '/v1/system'), throwsA(isA<HubUnreachable>()));
  });

  test('trusts only the Hub key from the QR', () async {
    final link = await newLink();
    final impostor = Hub(addresses: link.addresses, port: link.port, fingerprint: 'not-the-hub-key');
    expect(impostor.request('GET', '/v1/health'), throwsA(isA<HubUnreachable>().having((e) => e.wrongKey, 'wrongKey', true)));
  });

  test('tries the next address when one does not answer, and says when none does', () async {
    final link = await newLink();
    final hub = Hub(addresses: const ['127.0.0.2', '127.0.0.1'], port: link.port, fingerprint: link.fingerprint);
    expect((await hub.request('GET', '/v1/health') as Map)['hub'], link.hubId);
    expect(hub.reachedAt, '127.0.0.1');

    final nobody = Hub(addresses: const ['127.0.0.2'], port: link.port, fingerprint: link.fingerprint, timeout: const Duration(seconds: 1));
    expect(nobody.request('GET', '/v1/health'), throwsA(isA<HubUnreachable>().having((e) => e.wrongKey, 'wrongKey', false)));
  });

  // 127.0.0.2 stands in for another address of the Hub (the core itself listens on 127.0.0.1).
  // A place there that takes connections and never answers: a Hub address out of reach.
  Future<ServerSocket> silentAddress() async {
    final silent = await ServerSocket.bind('127.0.0.2', port);
    silent.listen((_) {});
    addTearDown(silent.close);
    return silent;
  }

  test('keeps one connection open for many requests, and through a pause', () async {
    final link = await newLink();
    var connections = 0;
    final proxy = await ServerSocket.bind('127.0.0.2', port);
    addTearDown(proxy.close);
    proxy.listen((phone) async {
      connections++;
      final hub = await Socket.connect('127.0.0.1', port);
      phone.listen(hub.add, onDone: hub.destroy, onError: (_) => hub.destroy());
      hub.listen(phone.add, onDone: phone.destroy, onError: (_) => phone.destroy());
    });
    final hub = Hub(addresses: const ['127.0.0.2'], port: link.port, fingerprint: link.fingerprint);
    for (var i = 0; i < 3; i++) {
      expect((await hub.request('GET', '/v1/health') as Map)['hub'], link.hubId);
    }
    // Longer than Node's own 5-second keep-alive, which closed the phone's connection before.
    await Future<void>.delayed(const Duration(seconds: 6));
    expect((await hub.request('GET', '/v1/health') as Map)['hub'], link.hubId);
    expect(connections, 1);
  });

  test('an address out of reach does not hold up one that answers', () async {
    final link = await newLink();
    await silentAddress();
    final hub = Hub(addresses: const ['127.0.0.2', '127.0.0.1'], port: link.port, fingerprint: link.fingerprint);
    final clock = Stopwatch()..start();
    expect((await hub.request('GET', '/v1/health') as Map)['hub'], link.hubId);
    expect(clock.elapsed, lessThan(const Duration(seconds: 2))); // not the 4-second wait
    expect(hub.reachedAt, '127.0.0.1');
  });

  test('moves to another address when the one in use stops answering', () async {
    final link = await newLink();
    await silentAddress();
    final hub = Hub(addresses: const ['127.0.0.2', '127.0.0.1'], port: link.port, fingerprint: link.fingerprint, timeout: const Duration(seconds: 1))
      ..reachedAt = '127.0.0.2';
    expect((await hub.request('GET', '/v1/health') as Map)['hub'], link.hubId);
    expect(hub.reachedAt, '127.0.0.1');
  });

  test('sends a lost GET again, but never a request that may have changed something', () async {
    final link = await newLink();
    // A Hub with the real Hub's key that answers /v1/health and nothing else.
    final seen = <String>[];
    final tls = SecurityContext()
      ..useCertificateChain('${work.path}/data/tls/hub-cert.pem')
      ..usePrivateKey('${work.path}/data/tls/hub-key.pem');
    final slow = await HttpServer.bindSecure('127.0.0.2', port, tls);
    addTearDown(() => slow.close(force: true));
    slow.listen((req) {
      seen.add('${req.method} ${req.uri.path}');
      if (req.uri.path == '/v1/health') req.response.close();
    });
    final hub = Hub(
        addresses: const ['127.0.0.2'], port: link.port, fingerprint: link.fingerprint, timeout: const Duration(seconds: 1), patience: const Duration(seconds: 1));

    hub.reachedAt = '127.0.0.2';
    await expectLater(hub.request('POST', '/v1/devices/challenge', body: {'deviceId': 'x'}), throwsA(isA<HubUnreachable>()));
    expect(seen.where((r) => r == 'POST /v1/devices/challenge'), hasLength(1));

    hub.reachedAt = '127.0.0.2';
    await expectLater(hub.request('GET', '/v1/system'), throwsA(isA<HubUnreachable>()));
    expect(seen.where((r) => r == 'GET /v1/system'), hasLength(2));
  });

  test('waits out a slow answer on an open connection instead of starting over', () async {
    final link = await newLink();
    // A Hub with the real Hub's key whose answer takes 2 s, as on a mobile network that is
    // moving the connection to another path.
    final seen = <String>[];
    final ports = <int>{};
    final tls = SecurityContext()
      ..useCertificateChain('${work.path}/data/tls/hub-cert.pem')
      ..usePrivateKey('${work.path}/data/tls/hub-key.pem');
    final slow = await HttpServer.bindSecure('127.0.0.2', port, tls);
    addTearDown(() => slow.close(force: true));
    slow.listen((req) async {
      seen.add('${req.method} ${req.uri.path}');
      ports.add(req.connectionInfo!.remotePort);
      if (req.uri.path == '/v1/system') await Future<void>.delayed(const Duration(seconds: 2));
      req.response
        ..headers.contentType = ContentType.json
        ..write('{"version":"slow"}');
      await req.response.close();
    });
    final hub = Hub(addresses: const ['127.0.0.2'], port: link.port, fingerprint: link.fingerprint, timeout: const Duration(seconds: 1));

    expect((await hub.request('GET', '/v1/system') as Map)['version'], 'slow');
    expect(seen.where((r) => r == 'GET /v1/system'), hasLength(1));
    expect(ports, hasLength(1)); // the race's connection, kept
  });

  test('moves back to an earlier address once it answers again: home before the VPN', () async {
    final link = await newLink();
    // Away from home: nothing at 127.0.0.2 (the home address), so 127.0.0.1 (the VPN) is used.
    final hub = Hub(addresses: const ['127.0.0.2', '127.0.0.1'], port: link.port, fingerprint: link.fingerprint, recheck: Duration.zero);
    expect((await hub.request('GET', '/v1/health') as Map)['hub'], link.hubId);
    expect(hub.reachedAt, '127.0.0.1');

    // Back home: the home address answers again, while the VPN one still works too.
    var connections = 0;
    final home = await ServerSocket.bind('127.0.0.2', port);
    addTearDown(home.close);
    home.listen((phone) async {
      connections++;
      final hub = await Socket.connect('127.0.0.1', port);
      phone.listen(hub.add, onDone: hub.destroy, onError: (_) => hub.destroy());
      hub.listen(phone.add, onDone: phone.destroy, onError: (_) => phone.destroy());
    });
    expect((await hub.request('GET', '/v1/health') as Map)['hub'], link.hubId); // asks home beside it
    for (var i = 0; i < 40 && hub.reachedAt != '127.0.0.2'; i++) {
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
    expect(hub.reachedAt, '127.0.0.2');
    expect((await hub.request('GET', '/v1/health') as Map)['hub'], link.hubId);
    expect(connections, 1); // the question's connection, kept for what follows
  });
}
