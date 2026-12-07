import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'look.dart';
import 'session.dart';

/// What the phone keeps between starts, encrypted with a key of its own in the Android
/// Keystore (flutter_secure_storage): the paired Hub, and the Hub's last answers, shown while
/// the Hub cannot be reached; and the look the phone shows.
class Store {
  const Store();

  static const _storage = FlutterSecureStorage();

  Future<Paired?> paired() async {
    final text = await _storage.read(key: 'paired');
    return text == null ? null : Paired.fromJson(jsonDecode(text) as Map<String, dynamic>);
  }

  Future<void> savePaired(Paired paired) => _storage.write(key: 'paired', value: jsonEncode(paired.toJson()));

  Future<Map<String, dynamic>?> snapshot() async {
    final text = await _storage.read(key: 'snapshot');
    return text == null ? null : jsonDecode(text) as Map<String, dynamic>;
  }

  Future<void> saveSnapshot(Map<String, dynamic> snapshot) => _storage.write(key: 'snapshot', value: jsonEncode(snapshot));

  /// The look this phone shows: Cyan until one is chosen, or when it cannot be read.
  Future<Palette> palette() async {
    try {
      return await _storage.read(key: 'theme') == 'laal' ? Palette.laal : Palette.cyan;
    } catch (_) {
      return Palette.cyan;
    }
  }

  Future<void> savePalette(Palette palette) => _storage.write(key: 'theme', value: palette.name);

  /// Forgets the Hub and all it said; the phone keeps its look.
  Future<void> clear() async {
    final theme = await _storage.read(key: 'theme');
    await _storage.deleteAll();
    if (theme != null) await _storage.write(key: 'theme', value: theme);
  }
}
