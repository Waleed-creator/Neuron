import 'dart:convert';

import 'package:flutter/services.dart';

import 'session.dart';

const fieldNames = {
  'version': 'Hub version',
  'schema': 'Database schema',
  'uptime': 'Running for',
  'lastBackup': 'Last backup',
  'backupsKept': 'Backups kept',
};

class HubTool {
  const HubTool(
    this.id,
    this.name,
    this.description,
    this.category,
    this.version,
    this.fields, [
    this.featured = false,
  ]);
  final String id, name, description, category;
  final int version;
  final List<String> fields;
  final bool featured;

  static HubTool? parse(Object? raw) {
    if (raw is! Map ||
        raw['format'] != 1 ||
        raw['id'] is! String ||
        !RegExp(r'^[a-z][a-z0-9-]{0,63}$').hasMatch(raw['id'])) {
      return null;
    }
    if (['name', 'description', 'category'].any(
      (k) =>
          raw[k] is! String ||
          (raw[k] as String).trim().isEmpty ||
          (raw[k] as String).length > 250,
    )) {
      return null;
    }
    final version = raw['version'], fields = raw['fields'];
    if ((raw.containsKey('featured') && raw['featured'] is! bool) ||
        version is! int ||
        version < 1 ||
        fields is! List ||
        fields.isEmpty ||
        fields.length > 5 ||
        fields.toSet().length != fields.length ||
        !fields.every(fieldNames.containsKey)) {
      return null;
    }
    return HubTool(
      raw['id'],
      raw['name'],
      raw['description'],
      raw['category'],
      version,
      fields.cast<String>(),
      raw['featured'] == true,
    );
  }

  Map<String, dynamic> toJson() => {
    'format': 1,
    'id': id,
    'name': name,
    'description': description,
    'category': category,
    'version': version,
    'fields': fields,
    if (featured) 'featured': true,
  };
}

class InstalledTool {
  const InstalledTool(this.tool, this.enabled, {this.pinned = false});
  final HubTool tool;
  final bool enabled;
  // Null reads the pinnedTools preference saved by earlier development builds.
  final bool? pinned;
  Map<String, dynamic> toJson() => {
    'tool': tool.toJson(),
    'enabled': enabled,
    if (pinned != null) 'pinned': pinned,
  };
}

Future<List<HubTool>> starterTools() =>
    rootBundle.loadStructuredData<List<HubTool>>(
      'assets/tools/catalog.json',
      (source) async => (jsonDecode(source) as List)
          .map(HubTool.parse)
          .whereType<HubTool>()
          .toList(),
    );

Future<List<HubTool>> hubTools(Session session, List<HubTool> starter) async {
  final response = await session.call('GET', '/v1/extensions');
  if (response is! Map || response['extensions'] is! List) {
    throw const FormatException('Unrecognized Hub catalog');
  }
  final byId = {for (final tool in starter) tool.id: tool};
  for (final tool
      in (response['extensions'] as List)
          .map(HubTool.parse)
          .whereType<HubTool>()) {
    if (tool.version > (byId[tool.id]?.version ?? 0)) byId[tool.id] = tool;
  }
  return byId.values.toList();
}
