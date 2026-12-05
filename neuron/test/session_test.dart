import 'package:flutter_test/flutter_test.dart';
import 'package:neuron/src/device_key.dart';
import 'package:neuron/src/session.dart';

// Learning the Hub's addresses needs no Hub and no key.
class NoKey implements DeviceKey {
  @override
  Future<String> publicKey() => throw UnimplementedError();

  @override
  Future<String> sign(List<int> data) => throw UnimplementedError();

  @override
  Future<void> delete() => throw UnimplementedError();
}

void main() {
  // Paired over the VPN: the address that answered first is kept first (pairWith).
  const paired = Paired(
    hubId: 'hub-1',
    hubName: 'Home',
    addresses: ['100.101.102.103', '192.168.1.7'],
    port: 7443,
    fingerprint: 'fp',
    deviceId: 'device-1',
    deviceName: 'Phone',
  );

  test('takes the Hub addresses, home first, and keeps everything else', () {
    final session = Session(paired, NoKey());
    final learned = session.learnAddresses(['192.168.1.9', '10.42.0.1', '100.101.102.103'])!;
    expect(learned.addresses, ['192.168.1.9', '10.42.0.1', '100.101.102.103']);
    expect(learned.toJson()..remove('addresses'), paired.toJson()..remove('addresses'));
    expect(session.paired.addresses, learned.addresses);
    expect(session.hub.addresses, learned.addresses);
  });

  test('changes nothing when the addresses are the same, or the Hub does not send them', () {
    final session = Session(paired, NoKey());
    expect(session.learnAddresses(['100.101.102.103', '192.168.1.7']), isNull);
    expect(session.learnAddresses(null), isNull); // a Hub from before 1.6.3
    expect(session.learnAddresses(<Object>[]), isNull);
    expect(session.learnAddresses(['192.168.1.9', 7]), isNull);
    expect(session.hub.addresses, paired.addresses);
  });

  test('keeps the VPN address when the Hub lists none, so the phone can still find it from outside', () {
    final session = Session(paired, NoKey());
    expect(session.learnAddresses(['192.168.1.9'])!.addresses, ['192.168.1.9', '100.101.102.103']);
  });
}
