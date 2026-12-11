// The core's API, written down once. Fastify checks every request against it before the
// route runs (400 bad_request otherwise), sends only the fields it lists, and TypeScript
// takes each route's types from it. The desktop (src/lib/core.ts) and the phone app
// (neuron/lib) read these answers.
import Type, { type TProperties, type TSchema } from 'typebox';

// Text a person or a phone sends: never empty, and no longer than max.
const text = (max: number) => Type.String({ minLength: 1, maxLength: max });
// A request body: all of these fields. Fastify drops any other field before the route sees it.
const body = <T extends TProperties>(properties: T) => Type.Object(properties, { additionalProperties: false });
const nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
// A device id in the address (/v1/devices/:id, /v1/approvals/:id).
const DeviceId = Type.Object({ id: text(64) });

// Every error: { error: <code>, message: <text a person can read> } (answerErrors, server.ts).
const ErrorAnswer = Type.Object({ error: Type.String(), message: Type.String() });
// A route's answers: what it sends when all goes well, and the errors any route can send.
const answers = <T extends Record<number, TSchema>>(ok: T) => ({ ...ok, '4xx': ErrorAnswer, '5xx': ErrorAnswer });
// 204: the route sends no body.
const NoBody = Type.Unsafe<undefined>({ type: 'null' });

const User = Type.Object({
  id: Type.Integer(),
  username: Type.String(),
  name: Type.String(),
  role: Type.Union([Type.Literal('owner'), Type.Literal('admin'), Type.Literal('member'), Type.Literal('child')]),
  recoveryKeyConfirmed: Type.Boolean(),
});
const signedIn = { user: User, token: Type.String() };
const Session = Type.Object({ id: Type.Integer(), startedAt: Type.String(), lastUsedAt: Type.String(), current: Type.Boolean() });

const device = {
  id: Type.String(),
  name: Type.String(),
  platform: Type.String(),
  status: Type.Union([Type.Literal('pending'), Type.Literal('active'), Type.Literal('revoked'), Type.Literal('denied')]),
  pairedAt: Type.String(),
  lastSeenAt: nullable(Type.String()),
};
const Device = Type.Object(device);
// Where the Hub listens for phones.
const HubPlace = Type.Object({ name: Type.String(), port: Type.Integer(), addresses: Type.Array(Type.String()) });

// The core's own state and its backups (coreStatus and systemInfo, server.ts).
const status = { version: Type.String(), schemaVersion: Type.Integer(), uptimeSeconds: Type.Integer() };
// A restore test of the newest backup (testBackup, backup.ts).
const BackupTest = Type.Object({
  at: Type.String(),
  file: Type.String(),
  ok: Type.Boolean(),
  locked: Type.Boolean(),
  seconds: Type.Number(),
  users: Type.Integer(),
  phones: Type.Integer(),
  hubKey: Type.Boolean(),
  problem: nullable(Type.String()),
});
const system = {
  ...status,
  backups: Type.Object({
    folder: Type.String(),
    listingUnavailable: Type.Optional(Type.Boolean()),
    chosenFolderMissing: nullable(Type.String()),
    count: Type.Integer(),
    latestAt: nullable(Type.String()),
    locked: Type.Boolean(),
    lastFailure: nullable(Type.Object({ at: Type.String(), message: Type.String() })),
    lastTest: nullable(BackupTest),
    testDue: Type.Boolean(),
  }),
};
const Activity = Type.Object({
  entries: Type.Array(
    Type.Object({ id: Type.Integer(), at: Type.String(), actor: Type.String(), action: Type.String(), detail: nullable(Type.String()) }),
  ),
});

// The desktop's API, on the core's Unix socket (buildServer).
const extensions = { response: answers({ 200: Type.Object({ extensions: Type.Array(Type.Object({
  format: Type.Integer(), id: Type.String(), name: Type.String(), description: Type.String(),
  category: Type.String(), featured: Type.Optional(Type.Boolean()), version: Type.Integer(), fields: Type.Array(Type.String()),
})) }) }) };
export const desktop = {
  extensions,
  health: { response: answers({ 200: Type.Object({ status: Type.Literal('ok'), ...status }) }) },
  household: { response: answers({ 200: Type.Object({ setUp: Type.Boolean() }) }) },
  setup: {
    body: body({ name: text(64), username: text(64), password: text(256) }),
    response: answers({ 201: Type.Object({ ...signedIn, recoveryKey: Type.String() }) }),
  },
  login: { body: body({ username: text(64), password: text(256) }), response: answers({ 200: Type.Object(signedIn) }) },
  recover: {
    body: body({ username: text(64), recoveryKey: text(64), newPassword: text(256) }),
    response: answers({ 200: Type.Object({ ...signedIn, recoveryKey: Type.String() }) }),
  },
  me: { response: answers({ 200: Type.Object({ user: User }) }) },
  newRecoveryKey: { body: body({ password: text(256) }), response: answers({ 200: Type.Object({ recoveryKey: Type.String() }) }) },
  confirmRecoveryKey: { response: answers({ 204: NoBody }) },
  logout: { response: answers({ 204: NoBody }) },
  sessions: { response: answers({ 200: Type.Object({ sessions: Type.Array(Session) }) }) },
  endOtherSessions: { response: answers({ 200: Type.Object({ ended: Type.Integer() }) }) },
  system: { response: answers({ 200: Type.Object(system) }) },
  activity: { response: answers({ 200: Activity }) },
  testBackup: { body: body({ recoveryKey: text(64) }), response: answers({ 200: Type.Object({ test: BackupTest }) }) },
  pairing: { response: answers({ 201: Type.Object({ qr: Type.String(), expiresAt: Type.String(), hub: HubPlace }) }) },
  // network: null when the Hub does not listen for phones.
  devices: { response: answers({ 200: Type.Object({ devices: Type.Array(Device), network: nullable(HubPlace) }) }) },
  removeDevice: { params: DeviceId, response: answers({ 204: NoBody }) },
};

// The phones' API, on the home network and the family VPN (buildDeviceServer).
export const phone = {
  extensions,
  health: { response: answers({ 200: Type.Object({ status: Type.Literal('ok'), hub: Type.String() }) }) },
  pair: {
    body: body({ code: text(64), name: text(64), platform: Type.Literal('android'), publicKey: text(256) }),
    response: answers({ 201: Type.Object({ device: Device, hub: Type.Object({ id: Type.String() }) }) }),
  },
  challenge: {
    body: body({ deviceId: text(64) }),
    response: answers({ 200: Type.Object({ challenge: Type.String(), expiresAt: Type.String() }) }),
  },
  token: {
    body: body({ deviceId: text(64), challenge: text(64), signature: text(256) }),
    response: answers({ 200: Type.Object({ token: Type.String(), expiresAt: Type.String() }) }),
  },
  me: { response: answers({ 200: Type.Object({ device: Device, user: User }) }) },
  // With the Hub's addresses, home first.
  system: { response: answers({ 200: Type.Object({ ...system, addresses: Type.Array(Type.String()) }) }) },
  activity: desktop.activity,
  devices: { response: answers({ 200: Type.Object({ devices: Type.Array(Type.Object({ ...device, current: Type.Boolean() })) }) }) },
  removeDevice: desktop.removeDevice,
  approvals: { response: answers({ 200: Type.Object({ devices: Type.Array(Device) }) }) },
  decide: {
    params: DeviceId,
    body: body({ approve: Type.Boolean(), signature: text(256) }),
    response: answers({ 200: Type.Object({ device: Device }) }),
  },
};
