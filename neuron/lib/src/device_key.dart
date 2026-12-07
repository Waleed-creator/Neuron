import 'package:flutter/services.dart';

/// This phone's own P-256 key. The Hub knows only its public half; the phone proves itself
/// by signing (core/src/devices.ts).
abstract class DeviceKey {
  /// The public key (SubjectPublicKeyInfo, base64), made the first time it is asked for.
  Future<String> publicKey();

  /// An ECDSA SHA-256 signature of [data] (DER, base64).
  Future<String> sign(List<int> data);

  Future<void> delete();
}

const _channel = MethodChannel('neuron/device');

/// The key made and kept in the Android Keystore: its private half never leaves the phone's
/// secure hardware (MainActivity.kt).
class KeystoreKey implements DeviceKey {
  const KeystoreKey();

  @override
  Future<String> publicKey() async => (await _channel.invokeMethod<String>('publicKey'))!;

  @override
  Future<String> sign(List<int> data) async =>
      (await _channel.invokeMethod<String>('sign', {'data': Uint8List.fromList(data)}))!;

  @override
  Future<void> delete() => _channel.invokeMethod<void>('deleteKey');
}

/// The phone's maker and model, the name the Hub lists it by ("OPPO CPH2219").
Future<String> phoneName() async => await _channel.invokeMethod<String>('name') ?? 'Android phone';
