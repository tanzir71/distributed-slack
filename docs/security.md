# Security

**No outside expert has reviewed this code.** The building blocks are standard, but the way they are put together is new, and that is where mistakes hide. Treat it as an experiment until someone qualified has looked at it.

## What is protected

| From | What they get |
|---|---|
| Someone watching the network | Encrypted traffic, its size and its timing |
| A relay | The same, plus the public keys and internet addresses of the two devices it connects |
| iroh's lookup service | Which public key is at which internet address. Not which workspace, and no names |
| The always-on device, or whoever steals it | Encrypted messages and files, their sizes and times, and which devices take part in which stream. No names, no text, no keys to content |
| Someone on your local network | That some device announced itself. The announcement is encrypted, and its label changes every hour |
| A member outside a private channel | Nothing, not even that the channel exists |
| A removed member | What they already had, and nothing written after others learned of the removal |
| A member who sends malformed data | An entry that is ignored. Everything from others is checked and trimmed in [one place](../src/core/ops.ts) |
| A website you visit | No access to the app running on your computer |

## Algorithms

Signatures use ECDSA P-384 with SHA-384. Keys are delivered with ECDH P-384 combined with ML-KEM-768, so that recorded traffic stays closed even if one of the two is broken later, including by a quantum computer. Contents use AES-256-GCM, with keys derived by HKDF-SHA-384. Signatures are not post-quantum. Everything carries a version number so the set can be replaced.

## What is not protected

- **There is no forward secrecy for single messages.** Keys change when people leave, not with each message. Someone who gets a member's keys can read all the history those keys cover, if they also have the encrypted messages.
- **The local database is not encrypted.** Someone who can read your files can read your messages. Turn on your system's disk encryption.
- **Keys on disk depend on your system.** The desktop app locks them with Windows' data protection, the macOS Keychain or the Linux keyring. On the first start, the key that locks the others stays readable for about ten seconds, until the system has saved its own. A Linux system without a keyring gives little protection. The browser version, the bot and the always-on device store their keys in plain files.
- **Deleting is a request.** Devices that run this code erase the message and its files. A changed copy, a backup or a screenshot will not.
- **A lost device keeps your account key.** All your devices share one identity key, and new team keys are also sealed to it so that a recovery kit can work. Removing a device cuts its connections, and others stop sending to it once they hear. Someone who takes a removed device apart could still open keys they get hold of, or add a new device in your name. If a device is stolen, have an owner remove you as a person and join again: that changes the keys for good.
- **An invite link is a key.** Whoever has it can join until it is used, cancelled or out of date. Send it privately and compare the safety words afterwards.
- **Link previews contact the site** from the sender's device. Readers never do. Private addresses are refused, and you can switch previews off.
- **Members can see each other's internet address,** because they connect directly.
- **The installer is not signed and does not update itself.**

## Reporting a problem

Please use [a private report](https://github.com/tanzir71/distributed-slack/security/advisories/new) on GitHub, not a public issue.
