#!/usr/bin/env node
// Power-cut test of the core's database (Module 2's gate: cut the power while it writes, and
// the database opens without corruption). A VM runs guest.ts, which writes through the core's own
// openDatabase; the VM is killed mid-write (SIGKILL on QEMU: its RAM and page cache are gone,
// like pulling the plug), and at the next boot the database must pass integrity_check and
// hold every commit the guest reported. A last control round turns fsync off and must lose
// commits, or the test could not see a loss at all.
//
// The VM runs Ubuntu 26.04 (minimal cloud image, 20261124) and the Node version inside NEURON's
// Electron, so it has the same SQLite. Downloads are checked and kept in
// ~/.cache/neuron-power-cut. The host's own disk keeps its power, so this cannot test a disk
// that lies about flushes.
//
// Needs KVM and: sudo apt install --no-install-recommends qemu-system-x86 qemu-utils xorriso ovmf
// Run: npm run e2e:power-cut [-- rounds]   (default 10 rounds, about 6 minutes)
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const ROUNDS = Number(process.argv[2] ?? 10);
const CACHE = path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'neuron-power-cut');
// A dated build, so every run tests on the same image (release/ moves to each new build).
// Ubuntu removes old builds after some months: then pick a newer folder from the list.
const IMAGE_DIR = 'https://cloud-images.ubuntu.com/minimal/releases/resolute/release-20261124/';
const IMAGE = 'ubuntu-26.04-minimal-cloudimg-amd64.img';
// The cloud image boots only with UEFI.
const OVMF_CODE = '/usr/share/OVMF/OVMF_CODE_4M.fd';
const OVMF_VARS = '/usr/share/OVMF/OVMF_VARS_4M.fd';

function checkNeeds() {
  const missing = ['qemu-system-x86_64', 'qemu-img', 'xorriso'].filter((tool) => {
    try {
      execFileSync('which', [tool], { stdio: 'ignore' });
      return false;
    } catch {
      return true;
    }
  });
  if (!fs.existsSync(OVMF_CODE)) missing.push('ovmf');
  try {
    fs.accessSync('/dev/kvm', fs.constants.R_OK | fs.constants.W_OK);
  } catch {
    missing.push('access to /dev/kvm (the kvm group)');
  }
  if (missing.length) {
    console.error(`missing: ${missing.join(', ')}`);
    console.error('install: sudo apt install --no-install-recommends qemu-system-x86 qemu-utils xorriso ovmf');
    process.exit(2);
  }
}

const sha256 = async (file) => {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
};

// A download, checked against the publisher's checksum list and kept in the cache.
async function download(dir, name, sumsName) {
  const sums = await (await fetch(dir + sumsName)).text();
  const expected = sums
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .find(([, file]) => file?.replace(/^\*/, '') === name)?.[0];
  if (!expected) throw new Error(`${name} is not in ${dir}${sumsName}`);
  const file = path.join(CACHE, name);
  if (fs.existsSync(file) && (await sha256(file)) === expected) return file;
  console.log(`downloading ${dir}${name}`);
  fs.mkdirSync(CACHE, { recursive: true });
  const response = await fetch(dir + name);
  if (!response.ok) throw new Error(`${dir}${name}: ${response.status}`);
  await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(`${file}.part`));
  if ((await sha256(`${file}.part`)) !== expected) throw new Error(`${name}: checksum does not match`);
  fs.renameSync(`${file}.part`, file);
  return file;
}

// The VM's first boot (cloud-init) copies in Node and the guest, enables it at every boot
// from then on, and powers off.
const USER_DATA = `#cloud-config
write_files:
  - path: /etc/systemd/system/neuron-power-cut.service
    content: |
      [Unit]
      Description=NEURON power-cut test writer
      ConditionPathExists=/opt/neuron-test/ready
      [Service]
      ExecStart=/opt/neuron-test/node /opt/neuron-test/guest.js /var/lib/neuron-test/neuron.db
      [Install]
      WantedBy=multi-user.target
runcmd:
  - [sh, -c, 'mkdir -p /mnt/payload /opt/neuron-test && mount -o ro LABEL=PAYLOAD /mnt/payload && cp /mnt/payload/node /mnt/payload/guest.js /opt/neuron-test/ && chmod 755 /opt/neuron-test/node && umount /mnt/payload && systemctl daemon-reload && systemctl enable neuron-power-cut.service && echo "NODE $(/opt/neuron-test/node --version)" > /dev/virtio-ports/neuron && touch /opt/neuron-test/ready && sync && echo READY > /dev/virtio-ports/neuron']
power_state:
  mode: poweroff
  delay: now
  condition: true
`;

async function prepare(work) {
  const image = await download(IMAGE_DIR, IMAGE, 'SHA256SUMS');
  const electron = path.join(REPO, 'node_modules/electron/dist/electron');
  const version = execFileSync(electron, ['-p', 'process.version'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }).toString().trim();
  const nodeDir = `https://nodejs.org/dist/${version}/`;
  const tarball = await download(nodeDir, `node-${version}-linux-x64.tar.xz`, 'SHASUMS256.txt');

  const payload = path.join(work, 'payload');
  const seed = path.join(work, 'seed');
  fs.mkdirSync(payload);
  fs.mkdirSync(seed);
  execFileSync('tar', ['-xJf', tarball, '-C', payload, '--strip-components=2', `node-${version}-linux-x64/bin/node`]);
  await build({ entryPoints: [path.join(HERE, 'guest.ts')], bundle: true, platform: 'node', target: 'node24', outfile: path.join(payload, 'guest.js'), logLevel: 'warning' });
  fs.writeFileSync(path.join(seed, 'meta-data'), 'instance-id: neuron-power-cut\nlocal-hostname: neuron-power-cut\n');
  fs.writeFileSync(path.join(seed, 'user-data'), USER_DATA);
  execFileSync('xorriso', ['-as', 'mkisofs', '-quiet', '-V', 'cidata', '-J', '-r', '-o', path.join(work, 'seed.iso'), seed], { stdio: 'ignore' });
  execFileSync('xorriso', ['-as', 'mkisofs', '-quiet', '-V', 'PAYLOAD', '-J', '-r', '-o', path.join(work, 'payload.iso'), payload], { stdio: 'ignore' });
  fs.rmSync(payload, { recursive: true });
  for (const mode of ['full', 'off']) fs.writeFileSync(path.join(work, `mode-${mode}.raw`), mode.padEnd(512));
  fs.copyFileSync(OVMF_VARS, path.join(work, 'OVMF_VARS.fd'));
  // The cloud image stays as downloaded: the VM writes to an overlay.
  execFileSync('qemu-img', ['create', '-q', '-f', 'qcow2', '-b', image, '-F', 'qcow2', path.join(work, 'disk.qcow2'), '8G']);
  return version;
}

let running; // the VM now up, if any

function boot(work, tag, mode) {
  const out = path.join(work, `out-${tag}.log`);
  fs.writeFileSync(out, '');
  const child = spawn('qemu-system-x86_64', [
    '-enable-kvm', '-cpu', 'host', '-m', '1024', '-smp', '2', '-display', 'none', '-monitor', 'none',
    '-serial', `file:${path.join(work, `console-${tag}.log`)}`,
    '-drive', `if=pflash,format=raw,readonly=on,file=${OVMF_CODE}`,
    '-drive', `if=pflash,format=raw,file=${path.join(work, 'OVMF_VARS.fd')}`,
    '-drive', `file=${path.join(work, 'disk.qcow2')},if=virtio,format=qcow2`,
    '-drive', `file=${path.join(work, 'seed.iso')},if=virtio,format=raw,readonly=on`,
    '-drive', `file=${path.join(work, 'payload.iso')},if=virtio,format=raw,readonly=on`,
    '-drive', `file=${path.join(work, `mode-${mode}.raw`)},if=none,id=mode,format=raw,readonly=on`,
    '-device', 'virtio-blk-pci,drive=mode,serial=neuronmode',
    '-device', 'virtio-serial-pci',
    '-chardev', `file,id=out,path=${out}`,
    '-device', 'virtserialport,chardev=out,name=neuron',
    // No way in or out: the guest needs no network, but a boot without one waits for it.
    '-nic', 'user,restrict=on',
  ], { stdio: 'ignore' });
  running = { child, out, exited: new Promise((resolve) => child.once('exit', resolve)) };
  return running;
}

const lines = (file) => fs.readFileSync(file, 'latin1').split('\n').slice(0, -1); // whole lines only

async function waitFor(vm, test, seconds, what) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const hit = lines(vm.out).find(test);
    if (hit) return hit;
    if (vm.child.exitCode !== null || vm.child.signalCode !== null) throw new Error(`the VM stopped before ${what}; see ${vm.out}`);
    await sleep(50);
  }
  throw new Error(`no ${what} after ${seconds} s; see ${vm.out}`);
}

async function setUp(work) {
  const vm = boot(work, 'setup', 'full');
  const done = await Promise.race([vm.exited.then(() => true), sleep(600_000).then(() => false)]);
  if (!done || !lines(vm.out).includes('READY')) throw new Error(`the VM's first boot failed; see ${vm.out} and console-setup.log`);
  console.log(`VM ready: Ubuntu 26.04, ${lines(vm.out)[0]}`);
}

// Boots, reads the check of the last power cut, writes for `cut` seconds, cuts the power.
async function round(work, tag, mode, cut) {
  const vm = boot(work, tag, mode);
  const check = await waitFor(vm, (line) => line.startsWith('CHECK '), 300, 'the database check');
  await waitFor(vm, (line) => line.startsWith('W '), 60, 'the first write');
  await sleep(cut * 1000);
  vm.child.kill('SIGKILL'); // the power cut
  await vm.exited;
  const all = lines(vm.out);
  const [, integrity, rows] = check.split(' ');
  const last = all.findLast((line) => line.startsWith('W '));
  return { integrity, rows: Number(rows), mode: all.find((line) => line.startsWith('MODE '))?.slice(5), reported: Number(last.slice(2)) };
}

async function main() {
  checkNeeds();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'neuron-power-cut-'));
  let failed = 0;
  try {
    const version = await prepare(work);
    console.log(`guest: core/src/db.ts on Node ${version} (NEURON's Electron)`);
    await setUp(work);

    const row = (name, r, cut, need, verdict) =>
      console.log(`${name.padStart(7)} ${r.mode.padStart(4)} ${cut.toFixed(2).padStart(6)} ${String(r.reported).padStart(8)} ${String(r.rows).padStart(8)} ${String(need ?? '-').padStart(8)} ${r.integrity.padStart(9)}  ${verdict}`);
    console.log(`${'round'.padStart(7)} ${'mode'.padStart(4)} ${'cut s'.padStart(6)} ${'reported'.padStart(8)} ${'found'.padStart(8)} ${'need'.padStart(8)} ${'integrity'.padStart(9)}`);
    console.log('        found/need/integrity: what the next boot found of the round before');

    // `need`: the rows the database must hold at this boot (every reported commit).
    let need;
    for (let i = 1; i <= ROUNDS; i++) {
      const cut = 0.3 + Math.random() * 5.7;
      const r = await round(work, `r${i}`, 'full', cut);
      const ok = r.mode === 'full' && r.integrity === (need === undefined ? 'new' : 'ok') && (need === undefined || r.rows >= need);
      if (!ok) failed++;
      row(`${i}`, r, cut, need, ok ? 'PASS' : 'FAIL');
      need = r.rows + r.reported;
    }

    const control = await round(work, 'control', 'off', 3);
    const controlOk = control.mode === 'off' && control.integrity === 'ok' && control.rows >= need;
    if (!controlOk) failed++;
    row('control', control, 3, need, controlOk ? 'PASS (fsync off from here)' : 'FAIL');
    need = control.rows + control.reported;

    const last = await round(work, 'final', 'full', 0.5);
    const lost = need - last.rows;
    const lastOk = last.integrity === 'ok' && lost > 0;
    if (!lastOk) failed++;
    row('final', last, 0.5, need, lastOk ? `PASS (control lost ${lost} reported commits, so a loss shows)` : 'FAIL (the control lost nothing: this test cannot see a loss)');
  } catch (error) {
    console.error(`FAIL  ${error.message}`);
    failed++;
  } finally {
    if (running && running.child.exitCode === null && running.child.signalCode === null) {
      running.child.kill('SIGKILL');
      await running.exited;
    }
    for (const big of ['disk.qcow2', 'payload.iso', 'OVMF_VARS.fd']) fs.rmSync(path.join(work, big), { force: true });
  }
  console.log(`\nlogs: ${work}`);
  console.log(failed === 0 ? 'ALL PASSED' : `${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

await main();
