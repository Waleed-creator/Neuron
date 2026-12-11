import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'session.dart';
import 'tool_library.dart';

/// What the phone keeps between starts, encrypted with a key of its own in the Android
/// Keystore (flutter_secure_storage): the paired Hub, and the Hub's last answers, shown while
/// the Hub cannot be reached.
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

  Future<Set<String>> pinnedTools() async {
    final text=await _storage.read(key:'pinnedTools');
    if (text==null) return {'Devices'};
    final saved=jsonDecode(text);
    if (saved is! List) throw const FormatException('Invalid pinned tools');
    return saved.whereType<String>().toSet();
  }
  Future<void> savePins(Set<String> pins) => _storage.write(key:'pinnedTools',value:jsonEncode(pins.toList()));

  Future<List<InstalledTool>> installedTools() async {
    final text = await _storage.read(key:'installedTools');
    if (text == null) return [];
    final result = <InstalledTool>[];
    final saved=jsonDecode(text);
    if (saved is! List) throw const FormatException('Invalid installed tools');
    for (final item in saved) {
      if (item is! Map || item['enabled'] is! bool) continue;
      final tool = HubTool.parse(item['tool']);
      if (tool != null) result.add(InstalledTool(tool,item['enabled'],pinned:item['pinned'] is bool ? item['pinned'] : null));
    }
    return result;
  }

  Future<void> saveTools(List<InstalledTool> tools) => _storage.write(key:'installedTools',value:jsonEncode(tools));

  /// Forgets the Hub and all it said (and the look NEURON 1.1 kept, no longer used).
  Future<void> clear() => _storage.deleteAll();
}
