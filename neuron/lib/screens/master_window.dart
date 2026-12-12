import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../src/hub.dart';
import '../src/look.dart';
import '../src/session.dart';
import '../src/slate_scaffold.dart';
import '../src/store.dart';
import '../src/tool_library.dart';

class MobileMaster extends StatefulWidget {
  const MobileMaster({
    super.key,
    this.session,
    this.showAvatar = true,
    required this.store,
    required this.notices,
    this.approvalCount = 0,
    this.refresh,
    this.devices,
    this.system,
    this.activity,
    this.status,
    this.onUnpaired,
    this.onPending,
  });
  final Session? session;
  final bool showAvatar;
  final Store store;
  final List<Widget> notices;
  final int approvalCount;
  final Future<void> Function()? refresh;
  final VoidCallback? devices, onPending;
  final void Function(String)? onUnpaired;
  final Widget? system, activity;
  final Map? status;

  @override
  State<MobileMaster> createState() => _MobileMasterState();
}

class _MobileMasterState extends State<MobileMaster>
    with SingleTickerProviderStateMixin {
  static const tabs = ['My Tools', 'Explore', 'Manage', 'About'];
  static const icons = [
    Icons.layers_outlined,
    Icons.search,
    Icons.tune,
    Icons.info_outline,
  ];
  late final motion = AnimationController(
    vsync: this,
    value: 1,
    duration: const Duration(milliseconds: 340),
  );
  int tab = 0, catalogRequest = 0;
  String? detail;
  String category = 'All',
      query = '',
      catalogQuery = '',
      notice = '',
      catalogNotice = '',
      version = '';
  bool returning = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      loadInstalled();
    });
  }

  bool open = true,
      searching = false,
      busy = false,
      libraryReady = false,
      reading = false;
  Set<String> pins = {'Devices'};
  List<InstalledTool> installed = [];
  List<HubTool> catalog = [];

  Future<void> loadInstalled() async {
    if (widget.session == null || reading || libraryReady) return;
    reading = true;
    try {
      final saved = await widget.store.installedTools();
      final savedPins = await widget.store.pinnedTools();
      if (mounted) {
        setState(() {
          pins = savedPins;
          installed = saved;
          libraryReady = true;
          notice = '';
        });
      }
    } on Exception {
      if (mounted) {
        setState(() => notice = 'Could not read extensions on this phone.');
      }
    } finally {
      reading = false;
    }
  }

  Future<void> loadCatalog() async {
    final revision = ++catalogRequest;
    final starter = await starterTools();
    if (!mounted || revision != catalogRequest) return;
    if (catalog.isEmpty) setState(() => catalog = starter);
    final session = widget.session;
    if (session == null) return;
    try {
      final tools = await hubTools(session, starter);
      if (mounted && revision == catalogRequest) {
        setState(() {
          catalog = tools;
          catalogNotice = '';
          if (category != 'Featured' &&
              !tools.any((e) => e.category == category)) {
            category = 'All';
          }
        });
      }
    } on Unpaired catch (e) {
      if (mounted && revision == catalogRequest) {
        widget.onUnpaired?.call(e.message);
      }
    } on HubError catch (e) {
      if (!mounted || revision != catalogRequest) return;
      if (e.code == 'pending') {
        widget.onPending?.call();
        return;
      }
      setState(
        () => catalogNotice =
            'Hub catalog unavailable. Showing the last available catalog.',
      );
    } on Exception {
      if (mounted && revision == catalogRequest) {
        setState(
          () => catalogNotice =
              'Hub catalog unavailable. Showing the last available catalog.',
        );
      }
    }
  }

  Future<void> save(List<InstalledTool> next) async {
    if (busy || !libraryReady) return;
    setState(() => busy = true);
    try {
      await widget.store.saveTools(next);
      if (mounted) {
        setState(() {
          installed = next;
          notice = '';
        });
      }
    } on Exception {
      if (mounted) {
        setState(() => notice = 'Could not save this change on this phone.');
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  void showMaster() {
    if (open || returning || !motion.isDismissed) return;
    setState(() {
      open = true;
      tab = 0;
      detail = null;
    });
    if (MediaQuery.disableAnimationsOf(context)) {
      motion.value = 1;
    } else {
      motion.forward();
    }
    loadInstalled();
  }

  Future<void> close() async {
    if (!open) return;
    setState(() {
      open = false;
      returning = true;
    });
    if (MediaQuery.disableAnimationsOf(context)) {
      motion.value = 0;
    } else {
      try {
        await motion.reverse().orCancel;
      } on TickerCanceled {
        return;
      }
    }
    if (mounted) {
      setState(() {
        returning = false;
        tab = 0;
        searching = false;
        query = '';
        detail = null;
      });
    }
  }

  void go(int i) {
    setState(() {
      tab = i;
      detail = null;
      searching = false;
      query = '';
    });
    if (i == 1 || i == 2) {
      loadInstalled();
      loadCatalog();
    }
    if (i == 3 && version.isEmpty) readVersion();
  }

  Future<void> readVersion() async {
    try {
      final value = await const MethodChannel('neuron/device')
          .invokeMethod<String>('version');
      if (mounted) setState(() => version = value ?? '');
    } on Exception {
      /* Platform-independent previews have no package manager. */
    }
  }

  void back() {
    if (searching) {
      setState(() {
        searching = false;
        query = '';
      });
    } else if (detail != null) {
      setState(() => detail = null);
    } else if (tab != 0) {
      go(0);
    } else {
      close();
    }
  }

  @override
  void dispose() {
    motion.dispose();
    super.dispose();
  }

  Future<void> pin(String id) async {
    if (busy || !libraryReady) return;
    final item = installed.where((e) => e.tool.id == id).firstOrNull;
    if (item != null) {
      await save([
        for (final old in installed)
          if (old == item)
            InstalledTool(
              item.tool,
              item.enabled,
              pinned: !(item.pinned ?? pins.contains(id)),
            )
          else
            old,
      ]);
      return;
    }
    final next = {...pins};
    if (!next.remove(id)) next.add(id);
    setState(() => busy = true);
    try {
      await widget.store.savePins(next);
      if (mounted) {
        setState(() {
          pins = next;
          notice = '';
        });
      }
    } on Exception {
      if (mounted) setState(() => notice = 'Could not save pinned tools.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  List<Widget> tools() {
    final rows =
        <
              ({
                String id,
                String name,
                String description,
                IconData icon,
                VoidCallback show,
              })
            >[
              if (widget.devices case final openDevices?)
                (
                  id: 'Devices',
                  name: 'Devices',
                  description: 'Pair and manage phones',
                  icon: Icons.devices_other,
                  show: openDevices,
                ),
              (
                id: 'System',
                name: 'System',
                description: 'Core and backups',
                icon: Icons.dns_outlined,
                show: () => setState(() => detail = 'System'),
              ),
              if (widget.activity != null)
                (
                  id: 'Activity',
                  name: 'Activity',
                  description: 'Recent events',
                  icon: Icons.history,
                  show: () => setState(() => detail = 'Activity'),
                ),
              for (final e in installed)
                if (e.enabled)
                  (
                    id: e.tool.id,
                    name: e.tool.name,
                    description: e.tool.description,
                    icon: Icons.extension_outlined,
                    show: () => setState(() => detail = e.tool.id),
                  ),
            ]
            .where(
              (r) => ('${r.name} ${r.description}').toLowerCase().contains(
                query.trim().toLowerCase(),
              ),
            )
            .toList();
    final pinnedIds = {...pins};
    for (final item in installed) {
      if (item.pinned == true) pinnedIds.add(item.tool.id);
      if (item.pinned == false) pinnedIds.remove(item.tool.id);
    }
    if (rows.isEmpty) return [const Text('No matching tools.')];
    return [
      for (final pinned in [true, false])
        if (rows.any((r) => pinnedIds.contains(r.id) == pinned)) ...[
          SectionTitle(pinned ? 'Pinned' : 'Tools'),
          for (final r in rows.where((r) => pinnedIds.contains(r.id) == pinned))
            Card(
              child: ListTile(
                leading: Icon(r.icon),
                title: Text(r.name),
                subtitle: Text(r.description),
                onTap: r.show,
                trailing: IconButton(
                  tooltip: '${pinned ? 'Unpin' : 'Pin'} ${r.name}',
                  icon: Icon(pinned ? Icons.push_pin : Icons.push_pin_outlined),
                  onPressed: busy || !libraryReady ? null : () => pin(r.id),
                ),
              ),
            ),
        ],
    ];
  }

  Widget fieldCard(HubTool tool) {
    final system = widget.status;
    if (system == null) return const Text('Hub status is unavailable.');
    final backups = system['backups'] as Map,
        missing = backups['listingUnavailable'] == true;
    final values = {
      'version': system['version'],
      'schema': system['schemaVersion'],
      'uptime': duration(system['uptimeSeconds'] as int),
      'backupsKept': missing ? 'Unavailable' : backups['count'],
      'lastBackup': missing
          ? 'Unavailable'
          : backups['latestAt'] == null
          ? 'None yet'
          : dayTime(backups['latestAt']),
    };
    return Card(
      child: Column(
        children: [
          for (final field in tool.fields)
            ListTile(
              title: Text(fieldNames[field]!),
              subtitle: Text('${values[field] ?? 'Unavailable'}'),
            ),
        ],
      ),
    );
  }

  List<Widget> explore() {
    final matches = catalog.where(
      (tool) =>
          (category == 'All' ||
              (category == 'Featured'
                  ? tool.featured
                  : tool.category == category)) &&
          '${tool.name} ${tool.description} ${tool.category}'
              .toLowerCase()
              .contains(catalogQuery.trim().toLowerCase()),
    );
    return [
      TextFormField(
        initialValue: catalogQuery,
        decoration: const InputDecoration(
          labelText: 'Search extensions',
          prefixIcon: Icon(Icons.search),
        ),
        onChanged: (value) => setState(() => catalogQuery = value),
      ),
      Wrap(
        spacing: 6,
        children: [
          for (final c in {
            'All',
            'Featured',
            ...catalog.map((e) => e.category),
          })
            ChoiceChip(
              label: Text(c),
              selected: category == c,
              onSelected: (_) => setState(() => category = c),
            ),
        ],
      ),
      if (matches.isEmpty) const Text('No matching extensions.'),
      for (final tool in matches)
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (category == 'All' && tool.featured) const Text('Featured'),
                Text(tool.name, style: Theme.of(context).textTheme.titleLarge),
                Text(tool.description),
                Text('${tool.category} · v${tool.version}'),
                if (installed.any((i) => i.tool.id == tool.id))
                  TextButton(
                    onPressed: () => go(2),
                    child: const Text('Manage extension'),
                  )
                else if (widget.session != null)
                  FilledButton(
                    onPressed: busy || !libraryReady
                        ? null
                        : () => save([...installed, InstalledTool(tool, true)]),
                    child: const Text('Install & Enable'),
                  ),
              ],
            ),
          ),
        ),
    ];
  }

  Widget manageRow(InstalledTool item) {
    final update = catalog
        .where((e) => e.id == item.tool.id && e.version > item.tool.version)
        .firstOrNull;
    void change(InstalledTool next) => save([
      for (final old in installed)
        if (old == item) next else old,
    ]);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SwitchListTile(
              title: Text(item.tool.name),
              subtitle: Text(
                'v${item.tool.version} · ${item.enabled ? 'Enabled' : 'Disabled'}',
              ),
              value: item.enabled,
              onChanged: busy
                  ? null
                  : (v) => change(
                      InstalledTool(item.tool, v, pinned: item.pinned),
                    ),
            ),
            Wrap(
              children: [
                if (update != null)
                  TextButton(
                    onPressed: busy
                        ? null
                        : () => change(
                            InstalledTool(
                              update,
                              item.enabled,
                              pinned: item.pinned,
                            ),
                          ),
                    child: Text('Update to v${update.version}'),
                  ),
                TextButton(
                  onPressed: busy
                      ? null
                      : () => save(installed.where((e) => e != item).toList()),
                  child: const Text('Uninstall'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ext = installed.where((e) => e.tool.id == detail).firstOrNull;
    final refresh = switch (tab) {
      0 => widget.refresh,
      1 || 2 when widget.session != null => loadCatalog,
      _ => null,
    };
    final title = ext?.tool.name ?? detail ?? tabs[tab];
    final body = <Widget>[
      ...widget.notices,
      if (notice.isNotEmpty) ...[
        Notice(notice, problem: true),
        if (!libraryReady)
          TextButton(
            onPressed: loadInstalled,
            child: const Text('Retry extensions'),
          ),
      ],
      if (tab == 0 && detail == null && widget.session != null)
        ...tools()
      else if (detail == 'System')
        widget.system ?? const Text('Hub status is unavailable.')
      else if (detail == 'Activity' && widget.activity != null)
        widget.activity!
      else if (ext != null)
        fieldCard(ext.tool)
      else if (tab == 1 || tab == 2) ...[
        if (catalogNotice.isNotEmpty) Notice(catalogNotice),
        if (tab == 1)
          ...explore()
        else if (widget.session != null) ...[
          OutlinedButton(
            onPressed: loadCatalog,
            child: const Text('Check for updates'),
          ),
          if (installed.isEmpty && libraryReady)
            TextButton(
              onPressed: () => go(1),
              child: const Text('Explore extensions'),
            ),
          ...installed.map(manageRow),
        ],
      ] else if (tab == 3)
        ListTile(
          title: const Text('NEURON'),
          subtitle: Text(
            'Android${version.isEmpty ? '' : ' · Version $version'}',
          ),
        ),
    ];
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: systemBars(context.look),
      child: PopScope(
        canPop: widget.showAvatar && !open && !returning,
        onPopInvokedWithResult: (popped, _) {
          if (!popped && open && widget.showAvatar) back();
        },
        child: SlateScaffold(
          body: SafeArea(
            child: LayoutBuilder(
              builder: (context, box) {
                final size = math.max(
                  1.0,
                  math.min(
                    260.0,
                    math.min(box.maxWidth * .64, box.maxHeight * .56),
                  ),
                );
                return Stack(
                  children: [
                    Positioned.fill(
                      child: Offstage(
                        offstage: !open && !returning,
                        child: TickerMode(
                          enabled: open || returning,
                          child: ExcludeFocus(
                            excluding: !open,
                            child: IgnorePointer(
                              ignoring: !open,
                              child: ClipRect(
                                clipper: _WindowReveal(motion),
                                child: ColoredBox(
                                  color: context.look.surface,
                                  child: Column(
                                    children: [
                                      Padding(
                                        padding: const EdgeInsets.fromLTRB(
                                          54,
                                          0,
                                          4,
                                          0,
                                        ),
                                        child: Row(
                                          children: [
                                            Expanded(
                                              child: Text(
                                                'NEURON',
                                                style: Theme.of(context)
                                                    .textTheme
                                                    .titleMedium,
                                              ),
                                            ),
                                            if (widget.session != null &&
                                                tab == 0 &&
                                                detail == null)
                                              IconButton(
                                                tooltip: 'Search tools',
                                                icon: const Icon(Icons.search),
                                                onPressed: () => setState(() {
                                                  searching = !searching;
                                                  query = '';
                                                }),
                                              ),
                                            IconButton(
                                              tooltip: 'Close Master Window',
                                              icon: const Icon(Icons.close),
                                              onPressed: close,
                                            ),
                                          ],
                                        ),
                                      ),
                                      Expanded(
                                        child: RefreshIndicator(
                                          onRefresh: refresh ?? loadCatalog,
                                          notificationPredicate: (n) =>
                                              refresh != null &&
                                              defaultScrollNotificationPredicate(
                                                n,
                                              ),
                                          child: ListView(
                                            physics:
                                                const AlwaysScrollableScrollPhysics(),
                                            key: ValueKey('$tab-$detail'),
                                            padding: const EdgeInsets.fromLTRB(
                                              16,
                                              8,
                                              16,
                                              24,
                                            ),
                                            children: [
                                              if (detail != null)
                                                Align(
                                                  alignment:
                                                      Alignment.centerLeft,
                                                  child: TextButton.icon(
                                                    onPressed: () => setState(
                                                      () => detail = null,
                                                    ),
                                                    icon: const Icon(
                                                      Icons.arrow_back,
                                                    ),
                                                    label: const Text(
                                                      'My Tools',
                                                    ),
                                                  ),
                                                ),
                                              Text(
                                                title,
                                                style: Theme.of(context)
                                                    .textTheme
                                                    .headlineMedium,
                                              ),
                                              if (searching && detail == null)
                                                TextField(
                                                  autofocus: true,
                                                  decoration:
                                                      const InputDecoration(
                                                        hintText:
                                                            'Search tools',
                                                      ),
                                                  onChanged: (v) =>
                                                      setState(() => query = v),
                                                ),
                                              ...body,
                                            ],
                                          ),
                                        ),
                                      ),
                                      NavigationBar(
                                        selectedIndex: tab,
                                        onDestinationSelected: go,
                                        destinations: [
                                          for (var i = 0; i < tabs.length; i++)
                                            NavigationDestination(
                                              icon: Icon(icons[i]),
                                              label: tabs[i],
                                            ),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    if (widget.showAvatar)
                      Positioned.fill(
                        child: Align(
                          alignment: Alignment.topLeft,
                          child: AnimatedBuilder(
                            animation: motion,
                            builder: (context, child) {
                              final t = Curves.easeOutCubic.transform(
                                motion.value,
                              );
                              final scale =
                                  1 + (dockedAvatarSize / size - 1) * t;
                              return Transform(
                                transform: Matrix4.identity()
                                  ..translateByDouble(
                                    (box.maxWidth - size) / 2 * (1 - t) +
                                        dockedAvatarOffset.dx * t,
                                    (box.maxHeight - size) / 2 * (1 - t) +
                                        dockedAvatarOffset.dy * t,
                                    0,
                                    1,
                                  )
                                  ..scaleByDouble(scale, scale, 1, 1),
                                child: child,
                              );
                            },
                            child: SizedBox.square(
                              dimension: size,
                              child: Semantics(
                                button: !open && !returning,
                                label: open || returning
                                    ? 'NEURON'
                                    : 'Open Master Window',
                                child: GestureDetector(
                                  onTap: open || returning ? null : showMaster,
                                  child: RepaintBoundary(
                                    child: Image.asset(
                                      'assets/startup/${context.look.brightness.name}-avatar.webp',
                                      gaplessPlayback: true,
                                      excludeFromSemantics: true,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    if (!open &&
                        !returning &&
                        (widget.approvalCount > 0 ||
                            widget.notices.any(
                              (w) => w is Notice && w.problem,
                            )))
                      Align(
                        alignment: Alignment.bottomCenter,
                        child: TextButton(
                          onPressed: showMaster,
                          child: Text(
                            widget.approvalCount > 0
                                ? 'Review phone approvals (${widget.approvalCount})'
                                : 'Check Hub status',
                          ),
                        ),
                      ),
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}

class _WindowReveal extends CustomClipper<Rect> {
  _WindowReveal(this.motion) : super(reclip: motion);
  final Animation<double> motion;

  @override
  Rect getClip(Size size) => Rect.fromCenter(
    center: size.center(Offset.zero),
    width: size.width * motion.value,
    height: size.height * motion.value,
  );

  @override
  bool shouldReclip(_WindowReveal old) => old.motion != motion;
}
