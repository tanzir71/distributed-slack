# How it works

Every device is a full member of the network. It stores the workspace, checks everything it receives, and works with no connection at all. This page follows a message from the keyboard to a teammate's screen, then covers the parts around it.

## A message, step by step

1. **Written.** Your device wraps the message in an *event*: a header, an encrypted body and a signature. The header holds the stream (a channel, for example), your device's id, a sequence number, the hash of your previous event in that stream, and the latest events you had seen from others.
2. **Saved.** The event is on your disk before the app shows it as sent. Being offline changes nothing about this step.
3. **Sent.** Connected devices that may see the channel get it at once.
4. **Compared.** When two devices connect after a time apart, each says how far it has followed every author, for example "device D up to 41". Each author's events form a hash chain, so that short sentence names an exact set of events. The other side sends what is missing.
5. **Checked.** The receiver verifies the signature, the chain, and whether the author was a member. An event that cannot be checked yet waits until the event that explains it arrives.
6. **Shown.** The body is decrypted, stripped to the fields the app knows, and added to a local SQLite database that the interface and the search read from.

The squares next to your message count the devices that said they have it. They are signed statements, not guesses.

## Order without a server

Slack has one machine that decides the order. Here each event carries a *hybrid logical clock*: the time, corrected so that a reply always sorts after what it replies to. A device whose clock runs more than five minutes ahead is not followed. A message written offline is placed where it arrived, with a label that says when it was written, so that nobody misses it.

Edits, reactions, pins and votes are separate events. The latest one wins, and every device works that out the same way. Notes use [Yjs](https://yjs.dev), which merges edits made at the same time.

## Membership

Who belongs, and with which role, is decided by replaying one signed log, the *control stream*. All devices replay it by the same rules, so they agree without asking anyone. The hard part is two people acting at the same moment without knowing about each other:

- Removing someone cancels what that person did at the same time without knowing it.
- Taking a role away cancels what was done at the same time with that role.
- If two people remove each other, the higher role wins, then whoever joined first.
- If two devices of one person remove each other, both are out, because nothing tells which of them was stolen.

The rules live in [`membership.ts`](../src/core/membership.ts), and the tests include two owners who remove each other while disconnected.

## Keys

- Every device has its own keys. A person's identity key signs a certificate for each of their devices.
- Members share a key for the public channels. Each private channel and direct message has its own.
- A key is delivered sealed to each person's devices, inside the same synced log.
- When someone is removed, the remaining members' devices make new keys. The removed person can still read what they already had, and nothing after.
- Removing a device also ends the person's identity key, because the device knew it. Another device of theirs makes the next one, sends it to the rest, and signs the change into the control stream. The person stays the same: their id is the hash of their first identity key.
- An invite link contains a one-off key that can be cancelled. You can invite someone without giving them the history.

The algorithms are listed in [security.md](security.md).

## Connections

[`transport.ts`](../src/core/transport.ts) uses iroh, which identifies a device by its public key and speaks QUIC. Devices learn addresses in three ways: from each other, from encrypted announcements on the local network, and from iroh's public lookup service. If no direct path exists, a relay passes the encrypted traffic on. You can switch relays off or name your own in the settings.

A device keeps up to 24 connections. In a larger team, messages travel through teammates who are connected to both sides.

## Files

A file is cut into pieces. Each piece is encrypted with a key that travels only inside the message, and is named by its hash. Any device with a piece can hand it on, so a popular file has many sources. Files up to 25 MB are fetched on their own, and larger ones when someone asks. You can change that limit.

## Calls

Calls use the browser's own WebRTC engine. Normally that needs outside servers to connect two people. Muster gives WebRTC a local address instead and carries its packets over the connection the two devices already have. If chat works between two people, so do calls. Each person sends to everyone else, which suits small groups.

## The always-on device

It runs the same sync code as everyone else and is never given a key to any content. An admin's device gives it a signed list of the devices to serve. It stores encrypted events and file pieces up to the space you allow, and passes them to whoever is missing them.

## The interface

The engine and the interface are separate programs that talk over a local connection. In the desktop app both run inside Electron. `npm run dev` runs the engine alone and lets a browser show the interface. The local server listens only on your own computer and requires a secret cookie, the right host name and the right origin, so that websites you visit cannot reach it.

## Where things are

| Folder | What is in it |
|---|---|
| [`src/core`](../src/core) | The engine: events, sync, membership, keys, files, network |
| [`src/keeper`](../src/keeper) | The always-on device |
| [`src/bot`](../src/bot) | The bot |
| [`src/node`](../src/node) | Several workspaces at once, the local server, Slack import, export |
| [`src/electron`](../src/electron) | The desktop app: window, tray, notifications, links, screen picker |
| [`src/ui`](../src/ui) | The interface, in React |
| [`demo`](../demo) | Maya's team |
| [`test`](../test) | Engine tests in one process, and `test/ui` with real browsers and connections |

There is no build step for the engine: Node runs the TypeScript files as they are.
