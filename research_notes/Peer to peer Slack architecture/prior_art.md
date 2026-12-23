# Prior art: peer-to-peer, serverless and decentralized team/group chat (status as of 2026-12-23)

Reading notes for the report writer:
- **[V]** = vendor/maintainer claim, not independently verified. **[M]** = measured or observed by me (GitHub/GitLab API or source file, checked 2026-12-23). **[3P]** = third-party source.
- "Commits in 2026" and release dates come from the repository APIs. They measure activity, not quality.
- Best single precedent for this project: **Quiet**. Read its section first.

## How does each product transport, store, sync and encrypt, and is it still maintained?

### Takeaway
Quiet is the longest-running product found that is built explicitly as a P2P Slack replacement, and in 2025-2026 it added an optional always-on server because pure P2P did not deliver iOS push, fast joins or reliable sync. Of the older generation, Jami and Keet are actively developed, Briar is in maintenance mode, Berty looks like dependency upkeep, Cabal is a near-dormant volunteer project, SSB/Manyverse is effectively dead, and P2P Matrix restarted in 2026 as an insecure prototype.

### Cited Findings

**Status and architecture table**

| Product | Transport | Storage / sync | Encryption | Latest release / activity | Status |
|---|---|---|---|---|---|
| Quiet | Tor onion services; optional QSS server | OrbitDB (CRDT) on IPFS/Helia | Signature chain, encrypted entries | 11.3.1, 2026-10-28 | Active, beta, unaudited by its own README |
| Keet | Direct P2P on Holepunch's own stack | Per-peer append-only logs merged by Autobee | E2EE [V] | Mobile 4.28.2, 2026-12-18 | Active, company-funded |
| Briar | Tor, Wi-Fi, Bluetooth, memory card | Direct device sync | E2EE | 1.5.24, 2026-10-30 | Maintenance mode since 2026-07-09 |
| Berty | IPFS, BLE, mDNS | OrbitDB (CRDT) | Symmetric ratchet per member | v2.472.2, 2026-11-16 | Mostly dependency bumps |
| Jami | DHT discovery, direct P2P, TURN | One Git repository per conversation | E2EE [V] | stable/20261218 | Active |
| Cabal/Cable | Transport-agnostic P2P | Hash-addressed signed posts | Encrypted peer channel | Desktop v8.0.0, 2023-12-11 | Near-dormant, volunteer |
| SSB/Manyverse | P2P gossip, pubs, rooms | Single-writer append-only log per identity | Private messages encrypted | Beta, 2024-08-07 | Effectively ended |
| P2P Matrix | Was Pinecone overlay; now Iroh over BLE | Matrix room DAG in an embedded server | None yet in Neutrino | Prototype | Restarted July 2026 |

**Quiet (TryQuiet)**
- Describes itself as an alternative to Slack, Discord and Element with "no server required"; data syncs between team devices over Tor. TypeScript, Electron plus React Native, GPL-3.0 — [Quiet README](https://github.com/TryQuiet/quiet)
- Messages sync through OrbitDB, a CRDT layer on IPFS; peers gossip hashes and fetch what they lack — [Quiet FAQ](https://github.com/TryQuiet/quiet/wiki/Quiet-FAQ) (the FAQ is visibly older than the product)
- Each community is its own isolated network. The community owner was originally the certificate authority for joins — [Quiet README](https://github.com/TryQuiet/quiet)
- Identity later moved from PKI certificates to a signature chain based on `@localfirst/auth` ("LFA") — [Quiet changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)
- That upstream library is now marked "no longer maintained" and was archived 2026-10-08; TryQuiet keeps its own fork [M] — [local-first-web/auth](https://github.com/local-first-web/auth), [TryQuiet/auth](https://github.com/TryQuiet/auth)
- Activity [M]: 1,220 commits in 2026; stable releases 6.5.1 (Feb) through 11.3.1 (28 Oct). The last commit on the main development branch is 2026-10-27; repository activity after that is dependency bots — [releases](https://github.com/TryQuiet/quiet/releases)
- README still says: "Quiet is not audited and should not be used when privacy and security are critical" — [Quiet README](https://github.com/TryQuiet/quiet). Issues do refer to a "2026 audit" that produced the 9.0.0 fixes; I found no public report or named auditor — [issue #3454](https://github.com/TryQuiet/quiet/issues/3454)

**Keet (Holepunch / Pears)**
- Built on the open-source Pear runtime; Holepunch is backed by Tether [V] — [keet.io](https://keet.io/)
- Every peer appends to its own signed log, and a deterministic function merges the logs into one shared view — [Autobee deep dive](https://support.keet.io/release-notes/autobee-deep-dive/)
- Android, iOS and desktop [V] — [keet.io](https://keet.io/). Mobile 4.28.2 released 2026-12-18 [M] — [keet-mobile-releases](https://github.com/holepunchto/keet-mobile-releases)
- Underlying components are active [M]: Pear v3.8.0 (2026-12-01), Hyperswarm v4.17.2 (2026-09-22) — [pear](https://github.com/holepunchto/pear), [hyperswarm](https://github.com/holepunchto/hyperswarm)
- Members of a group may be able to see each other's IP addresses; Keet recommends a VPN — [Keet security FAQ](https://support.keet.io/security-and-privacy/faq/)

**Briar**
- Syncs directly between devices: Bluetooth, Wi-Fi or memory cards without internet, Tor with it — [How Briar works](https://briarproject.org/how-it-works/)
- Android app plus a separate desktop app. Desktop 0.6.6 was tagged 2026-08-16 [M] — [briar-desktop](https://code.briarproject.org/briar/briar-desktop)
- Release 1.5.24 was tagged 2026-10-30, with commits into December 2026 [M] — [Briar GitLab](https://code.briarproject.org/briar/briar)

**Berty**
- Wesh protocol on IPFS and OrbitDB; works over BLE and mDNS without internet — [Berty README](https://github.com/berty/berty), [Wesh protocol](https://berty.tech/docs/protocol/)
- README warning: "still under active development and should not yet be used to exchange sensitive data" — [Berty README](https://github.com/berty/berty)
- 255 commits in 2026, but the 12 most recent are all dependency bumps or merges of them [M, small sample] — [Berty commits](https://github.com/berty/berty/commits)

**Jami**
- Each conversation is a Git repository; messages are commits and the first commit's hash is the conversation ID. Peers pull directly from each other and validate every commit — [Jami swarm docs](https://docs.jami.net/developer/jami-concepts/swarm.html)
- GNU project, GPLv3+; claims E2EE with perfect forward secrecy [V]. A named release shipped 2026-11-17 and a second Jami Web preview 2026-11-13 — [jami.net](https://jami.net/)
- Latest stable tag is 20261218 [M] — [jami-client-qt](https://git.jami.net/savoirfairelinux/jami-client-qt)

**Cabal**
- Cable is a P2P protocol for private groups with user-defined channels; peers exchange signed posts by content hash. Spec is 1.0-draft8 and "should not be considered stable" — [Cable spec](https://github.com/cabal-club/cable)
- Desktop v8.0.0 dates from 2023-12-11, CLI v13.4.1 from 2021-03-06, with no 2026 commits on either; the newer `cable-client.js` library was last pushed 2026-02-28 [M] — [cabal-desktop](https://github.com/cabal-club/cabal-desktop), [cabal-cli](https://github.com/cabal-club/cabal-cli), [cabal-club org](https://github.com/cabal-club)
- December 2025 update: "quiet as a project", all volunteers, moving from GitHub to Codeberg and sr.ht, with an Erlang implementation by a friend of the project — [Cable 2025 retrospective](https://cabal.codeberg.page/posts/2025-12-19-end-of-year-update.html)

**Secure Scuttlebutt / Manyverse**
- Each identity has an append-only log that cannot be modified after posting; clients gossip with peers — [Scuttlebutt protocol guide](https://ssbc.github.io/scuttlebutt-protocol-guide/)
- Manyverse's last commit is 2024-08-13 [M] — [Manyverse GitLab](https://gitlab.com/staltz/manyverse). The Patchwork client was archived in 2021 [M] — [Patchwork](https://github.com/ssbc/patchwork)

**P2P Matrix**
- Original design (2020-2023): a Dendrite homeserver embedded in the client, over the Pinecone overlay network — [Are We P2P Yet](https://arewep2pyet.com/)
- Work resumed at Element in July 2026 with Dutch Government funding. A new embedded Rust homeserver, Neutrino, uses Iroh over Bluetooth LE inside an Element X Android fork. No overlay network is planned — [Are We P2P Yet](https://arewep2pyet.com/), [This Week in Matrix 2026-07-10](https://www.matrix.org/blog/2026/07/10/this-week-in-matrix-2026-07-10/)
- Neutrino has no E2EE, file transfer, typing notifications or read receipts. Events are unsigned by default, and it does not interoperate with normal Matrix yet — [Neutrino README](https://github.com/element-hq/neutrino)
- Dendrite is in maintenance mode, security fixes only — [element-hq/dendrite](https://github.com/element-hq/dendrite)

**Newer entrants, 2025-2026**
- **Chaft**: "P2P-first team chat for small teams", the closest match to this project's idea. Rust core, Qt desktop, SQLite with full-text search, OpenMLS keys, direct TCP and Iroh transports, optional encrypted replica nodes, AGPL. Unsigned canary builds only; canary.13 on 2026-12-08; 3 GitHub stars [M]. No public relay, discovery or delivery guarantee — [Chaft](https://github.com/Jurshsmith/chaft)
- **Dissent**: P2P Discord alternative in Rust/Tauri on Iroh. Servers and channels are a signed event history; messages use MLS with a draft post-quantum ciphersuite. v0.1.41 on 2026-11-15; 9 stars [M]. Unaudited, no mobile app — [Dissent](https://github.com/Kaakati/dissent)
- **Disquisition**: tagline "a peer-to-peer slack alternative". C++20/Qt desktop with channels, voice and screen share. Chat is "live-only, with optional local saving", so it has no guaranteed shared history — [Disquisition](https://github.com/mmattbtw/disquisition)
- **River (Freenet)**: group chat whose rooms are WebAssembly contracts replicated on the public Freenet network; private rooms are E2EE. 1,315 commits in 2026, desktop release 2026-12-21 [M] — [River](https://github.com/freenet/river)
- **Ghostly**: messenger over WebRTC, Iroh or HyperDHT with documented caps (see next section) — [Ghostly](https://github.com/MiguelMedeiros/ghostly)
- **White Noise / Marmot**: MLS group messaging over Nostr relays, so relay-based rather than P2P. The original Flutter app was retired in favour of native clients that are all "in development" — [White Noise](https://github.com/marmot-protocol/whitenoise)
- **Dash Chat**: pre-alpha, being rebuilt on p2panda — [Dash Chat](https://github.com/dash-chat/dash-chat)
- **Buzz (Block)**: launched 2026-07-21 as an open-source workspace for humans and AI agents. Self-hosted Nostr relay, not P2P. 38,205 stars and 4,019 commits in 2026 [M] — [Block announcement](https://block.xyz/inside/introducing-buzz-where-humans-and-agents-work-together), [Buzz](https://github.com/block/buzz)
- **Ink & Switch**: no team chat product found. Keyhive (group access control and encryption for Automerge) is "pre-alpha", "DO NOT use in production", unaudited. Its sync layer Beelay has been succeeded by Subduction — [Keyhive](https://github.com/inkandswitch/keyhive). The only Keyhive chat found is a proof of concept — [beelay-iroh-chat](https://github.com/Zyell/beelay-iroh-chat)

**Building-block maturity [M]**
- Iroh has passed 1.0: v1.7.0 on 2026-12-10 — [iroh](https://github.com/n0-computer/iroh). `iroh-gossip` (v0.103.0) and `iroh-docs` (v0.100.0) are still pre-1.0 — [iroh-gossip](https://github.com/n0-computer/iroh-gossip), [iroh-docs](https://github.com/n0-computer/iroh-docs)
- p2panda v0.8.3 (2026-12-08): under active development, APIs not stable for production — [p2panda](https://github.com/p2panda/p2panda)

### Inferences
- The field has converged on two choices: Iroh for connectivity and MLS for group keys. Chaft and Dissent use both; P2P Matrix chose Iroh after building its own overlay.
- Low star counts for Chaft, Dissent and Disquisition suggest nobody has yet won this niche. They are weeks-to-months-old projects by very small teams.
- Quiet depends on forks of its auth library and OrbitDB, which is a maintenance burden worth avoiding.

### Gaps
- Whether the Keet application itself is open source: not confirmed. Only the runtime and libraries were seen as open.
- Security claims by Keet, Jami and Berty were not checked against any independent audit.
- The new-entrant search covered GitHub and one web search, so small or non-GitHub projects may be missing.

## What group size limits, performance ceilings, or history-sync problems are documented?

### Takeaway
Honest published ceilings for P2P groups cluster at roughly 30-150 members. The recurring failures are joining a large or old group, unbounded history growth, and removing members, not raw message delivery.

### Cited Findings

| Product | Documented size | Source type |
|---|---|---|
| Quiet | "~30-100 members is the limit"; 1,000+ is a post-1.0 goal | [README](https://github.com/TryQuiet/quiet) [V] |
| Session | 100 per group | [Session support](https://sessionapp.zendesk.com/hc/en-us/articles/4439174358297-What-are-groups) [V] |
| Delta Chat | No hard limit; over 150 "not recommended" | [Delta Chat help](https://delta.chat/en/help) [V] |
| SimpleX groups | Designed for "not more than 100 or so" | [SimpleX, Jan 2025 (mirror)](https://forgejo.multed.com/android-apps-mirrors/SimpleX-Chat/src/branch/stable/blog/20250114-simplex-network-large-groups-privacy-preserving-content-moderation.md) [V] |
| Ghostly | 32 private, 256 community | [README](https://github.com/MiguelMedeiros/ghostly) [V] |
| Jami | No size limit, per a developer (2025) | [Jami forum](https://forum.jami.net/t/limit-to-swarm-size/5164) [V] |
| Keet | "Thousands of members" | [Keet support](https://support.keet.io/keet-groups/create-a-group/) [V], no measurement found |

**Quiet**
- Desktop began to slow at about 3,000 messages because of a state-manager issue (2022 test note; may be fixed) — [issue #832](https://github.com/TryQuiet/quiet/issues/832)
- Still-open issues: messages not syncing reliably between users ([#2413](https://github.com/TryQuiet/quiet/issues/2413)), very slow file downloads ([#2236](https://github.com/TryQuiet/quiet/issues/2236)), slow connection when many members are absent ([#549](https://github.com/TryQuiet/quiet/issues/549))
- Until 11.1.0 the app re-scanned and re-verified a channel's whole history on every new message — [changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)
- A custom sync protocol with set reconciliation was proposed in May 2026 under the title "[new stack] quiet-sync" — [issue #3227](https://github.com/TryQuiet/quiet/issues/3227)
- Versions 10 and 11 each started from new data directories; existing communities were **not migrated** — [changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)
- Version 10 **disabled member, device and role removal and key rotation**, making those operations inert even if a modified client sends them — [changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md), [#3471](https://github.com/TryQuiet/quiet/issues/3471)
- Security holes fixed in 9.0.0 (September 2026) included: unsigned membership changes that let any member forge admin promotions; members posting as other members; replayable invitations; and private-channel takeover through unvalidated keys — [changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)

**Keet**
- Under Autobase, fast joining needed a **majority of indexers (typically admins)** to agree on ordering. If enough admins were offline, the room stopped being indexed and joins became slow — [Autobee deep dive](https://support.keet.io/release-notes/autobee-deep-dive/)
- Keet 4.22.0 replaced it with Autobee, where one trusted admin's state is enough. The stated cost is loss of permanent finality and of protocol-level trust; the app now enforces trust — [Autobee deep dive](https://support.keet.io/release-notes/autobee-deep-dive/)
- Migrated rooms are stored twice on each device and the old copy is never reclaimed. Clients that are too old freeze on upgraded rooms — [Autobee deep dive](https://support.keet.io/release-notes/autobee-deep-dive/)

**Berty / Wesh**
- Each new member exchanges a secret with every existing member, so joins become "very expensive" as groups grow; the spec says a member limit may be needed — [Wesh protocol](https://berty.tech/docs/protocol/)
- No member removal; the documented workaround is recreating the group. No post-compromise secrecy — [Wesh protocol](https://berty.tech/docs/protocol/)

**Jami**
- A 62-member swarm had only 33 successful joins, and nobody new could join for about two months in 2025. A developer blamed a malformed repository, not size — [Jami forum](https://forum.jami.net/t/limit-to-swarm-size/5164)
- An "infinite re-clone loop on permanently malformed swarm repository" has been open since 2026-06-10 — [jami-daemon #1185](https://git.jami.net/savoirfairelinux/jami-daemon/-/issues/1185)
- History cannot be deleted, and conflicting bans during a network partition are unresolved — [Jami swarm docs](https://docs.jami.net/developer/jami-concepts/swarm.html)

**SSB / Manyverse**
- Maintainer's 2023 account: too much data for some devices, out-of-memory crashes on mobile, new users downloading gigabytes and waiting for indexes, and no comprehensive solution — [Manyverse, March 2023](https://www.manyver.se/blog/2023-03-05)
- The successor protocol PZP was designed to fix the gaps: storage capped at about 100 MB by default, multi-device from the start, safe concurrent posting, deletion, and easier invites — [PZP launch](https://www.manyver.se/blog/2024-07-03)

**Dissent**
- If two members change the encryption group at once, the MLS group can split and each side sees the other's messages as locked. Splits are detected but recovery is not built — [Dissent known limits](https://github.com/Kaakati/dissent)

**SimpleX**
- The sender's client sends every message separately to each member, which is costly in traffic and battery — [SimpleX, Jan 2025 (mirror)](https://forgejo.multed.com/android-apps-mirrors/SimpleX-Chat/src/branch/stable/blog/20250114-simplex-network-large-groups-privacy-preserving-content-moderation.md)

### Inferences
- Design for about 100 members per workspace and say so. That covers small teams and matches what others can honestly support.
- The hard problems to prototype first are: joining a workspace with a year of history, two admins changing membership while offline, and removing a member.
- Never require a quorum of user devices for routine progress. Keet tried it and backed out.
- Avoid single-writer-per-identity logs and undeletable history; SSB's successor removed both.
- Version the data format with a migration path from day one. Quiet's resets would be unacceptable for a team's work history.

### Gaps
- No independent benchmark was found for any product: message latency, sync time by history size, or battery.
- Quiet's 30-100 figure is a README statement of unknown date, with no published test behind it.
- Keet's largest real room size and any hard cap are unknown.
- Briar and Cabal: no documented group size limit found.

## How does each handle "everyone else is offline"?

### Takeaway
Every serious project ended up with an always-on node that stores ciphertext it cannot read. What differs is who runs it, and whether the product admits it needs one.

### Cited Findings

| Product | Mechanism | Who runs it |
|---|---|---|
| Quiet | Originally overlapping online time only; now optional QSS | Quiet's own server for now |
| Keet | Blind peers holding encrypted room copies | Anyone; Keet does not say who runs the defaults |
| Briar | Mailbox app on a spare Android device | The user |
| Berty | Replication device, stores but cannot decrypt | The user |
| Jami | Any always-on Jami device in the conversation | The user |
| Dissent | `dissent-seeder`, holds no keys | Anyone |
| Chaft | Optional encrypted replica node | The team |
| River | Freenet network nodes cache rooms | The public network |
| P2P Matrix | Store-and-forward, unfinished | n/a |

**Quiet: the pivot to a server**
- Maintainer's stated reasons for QSS: support iOS notifications, speed up joining, and provide an alternative to Tor for moving community data. The plan was opt-in, with a choice of own server, no server, or Quiet's; initially only Quiet's server is allowed — [issue #2443](https://github.com/TryQuiet/quiet/issues/2443)
- Timeline from the [changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md) and [releases](https://github.com/TryQuiet/quiet/releases): first QSS sync in 6.x (2025), message relay in 6.6.0 (February 2026), iOS push in 7.1.0 (May 2026), "Enable QSS on prod" in 8.0.0 (July 2026)
- The server meant to be untrusted could **add itself as a full member without an invitation and read everything shared with members**. Fixed in 9.0.0 — [#3454](https://github.com/TryQuiet/quiet/issues/3454)
- An unauthenticated client could also crash a QSS instance, cutting sync and push for every community on it. Fixed in 9.0.0 — [changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)
- QSS currently assumes a single serving process; horizontal scaling is an open issue — [#3362](https://github.com/TryQuiet/quiet/issues/3362)
- The homepage still says "Quiet simply doesn't have servers" — [tryquiet.org](https://tryquiet.org/)

**Others**
- Keet: a blind peer keeps an encrypted copy with no key and cannot add or alter messages — [Keet blind peering](https://support.keet.io/security-and-privacy/blind-peering/). Even so, an admin's device "needs to be online regularly", and a group whose only admin leaves may become unusable — [Keet admin responsibilities](https://support.keet.io/keet-groups/admin-responsibilities/)
- Pears docs are blunt: "Peer-to-peer availability is not automatic"; without a seeder, data can become unreachable though the keys still exist — [Pears availability](https://docs.pears.com/explanation/availability-and-blind-peering/)
- Briar Mailbox needs a spare Android device left on power and Wi-Fi — [Briar Mailbox](https://briarproject.org/download-briar-mailbox/). Its last tag is 1.0.9, from July 2024 [M] — [briar-mailbox](https://code.briarproject.org/briar/briar-mailbox)
- Berty replication devices can verify and store messages but not read or send them — [Wesh protocol](https://berty.tech/docs/protocol/)
- Jami's FAQ suggests one participant run Jami on an often-online device — [Jami FAQ](https://docs.jami.net/user/faq.html)
- Jami's battery-friendly Android mode needs a DHT proxy plus push through Google/Firebase, UnifiedPush or Apple — [Jami FAQ](https://docs.jami.net/user/faq.html)
- Dissent states plainly: "You can only catch up when another member, or a seeder, is reachable" — [Dissent](https://github.com/Kaakati/dissent)
- P2P Matrix lists push notifications for P2P devices as not started — [Are We P2P Yet](https://arewep2pyet.com/)

### Inferences
- Ship the blind always-on peer as a first-class part of the product, in the onboarding flow, and self-hostable from the first release. Quiet added it late, after building its identity on "no servers".
- "Untrusted" must be enforced by the membership protocol. A storage node needs a separate identity type that can never act as a member, which is the fix Quiet adopted.
- iOS push forces some central component. Say so up front rather than claiming zero servers.

### Gaps
- Who operates Keet's default blind peers, how many exist, and how long they keep data: not stated.
- Quiet's current in-app QSS consent flow was not tested; #2443 is still open.

## Which target teams/workspaces with channels, and what Slack features do they lack?

### Takeaway
Only Quiet, plus very young projects (Chaft, Dissent, Disquisition), target channel-based workspaces peer to peer. None documents the full Slack basics of threads, search, reliable member removal, mobile push and integrations together.

### Cited Findings
- **Quiet has**: channels, private channels, participant-only DMs, profiles, multi-device linking, files and images, invite links, and apps for macOS, Windows, Linux, Android and iOS (via TestFlight per its README) — [changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md), [README](https://github.com/TryQuiet/quiet)
- **Quiet lacks or has open**: member removal (disabled in v10), multiple communities ([#1096](https://github.com/TryQuiet/quiet/issues/1096)), reactions ([#572](https://github.com/TryQuiet/quiet/issues/572)), mentions ([#82](https://github.com/TryQuiet/quiet/issues/82)); search, threads and moderation are listed as post-1.0 — [README](https://github.com/TryQuiet/quiet)
- Quiet's own summary: "It lacks basic features and probably won't replace your Slack or Discord yet", though the team uses it daily as a Slack replacement — [README](https://github.com/TryQuiet/quiet)
- The README's "planned" list is out of date: DMs, private channels and iOS notifications have shipped since — compare [README](https://github.com/TryQuiet/quiet) with [changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)
- **Chaft**: workspaces, public and private channels, local full-text search, attachments. Desktop only, no public relay or discovery — [Chaft](https://github.com/Jurshsmith/chaft)
- **Dissent**: servers, channels, private channels, roles, mentions, replies, reactions, edits, pins, voice and screen share. No mobile app and no audit — [Dissent](https://github.com/Kaakati/dissent)
- **Cabal**: channels within a group, plus a moderation layer in the protocol — [Cable spec](https://github.com/cabal-club/cable)
- **Keet**: rooms, admin and moderator roles, broadcast feeds, calls, files — [Keet support](https://support.keet.io/keet-groups/). I saw no workspace-with-channels structure in the group docs I read.
- **Briar**: private groups are threaded, but only the creator can invite and the group dissolves if the creator leaves — [Briar manual](https://briarproject.org/manual/)
- **Jami, Berty, Session, SimpleX, Delta Chat**: aimed at personal and group messaging. Delta Chat gives all group members equal rights — [Delta Chat help](https://delta.chat/en/help)
- **Buzz** (relay-based) already covers channels, threads, DMs, canvases, media, search, audit log and workflows; push notifications are still listed as pending — [Buzz README](https://github.com/block/buzz)

### Inferences
- The open gap: a workspace with channels, threads and local search; offline-first; a blind always-on peer that the team can host in minutes; working member removal; and honest limits of about 100 people. No product found delivers all of these.
- Local full-text search is where P2P can beat Slack, because every device already holds the history.
- Chaft is the direct competitor to watch: same concept, early, desktop only.
- Buzz's traction suggests demand for an open, self-owned Slack alternative, and that AI-agent participation is now part of the category.

### Gaps
- An open GitHub issue does not prove a feature is missing from the current build. I did not install and test any app.
- No product's docs were checked for enterprise needs such as SSO, retention policy or legal export in P2P mode.

## Which projects shut down, stalled or pivoted, and why?

### Takeaway
The stated causes are funding, maintainers' lives and motivation, and problems that would need a rewrite: battery, background operation and storage growth. No maintainer statement I read blamed a lack of user demand.

### Cited Findings

| Project | What happened | Stated reason |
|---|---|---|
| Briar | Decided in 2025 to shut down; reversed to maintenance mode, 2026-07-09 | High battery use, unreliable Android background operation, missing backup and attachments, hard contact adding; no funding or long-term plan — [Briar](https://briarproject.org/news/2026-maintenance-mode/) |
| Manyverse / SSB | Lead left April 2024; successor PZP launched July 2024, then activity stopped | Not burnout: no longer shared the 2016 mission, family, wanted market pay after seven years on donations — [Staltz](https://www.manyver.se/blog/2024-04-05) |
| PZP | Uncertain from launch | "80%+ of the project's manpower" left with the lead; donations could not sustain a developer — [PZP launch](https://www.manyver.se/blog/2024-07-03) |
| P2P Matrix | Hiatus December 2023, resumed July 2026 | "On hiatus until there's dedicated funding" — [Matrix 2023 update](https://matrix.org/blog/2023/12/25/the-matrix-holiday-update-2023/); resumed with Dutch Government money — [TWIM](https://www.matrix.org/blog/2026/07/10/this-week-in-matrix-2026-07-10/) |
| Pinecone | Overlay abandoned; last release v0.11.0, 2022-12-06 [M] | New plan uses Iroh and smaller meshes — [Are We P2P Yet](https://arewep2pyet.com/), [Pinecone](https://github.com/matrix-org/pinecone) |
| Session | Announced closure for 2026-07-08, then cancelled | Funding; continues into 2027 with a smaller team — [Session](https://getsession.org/donate) |
| Quiet | Pivoted from pure P2P to an optional server | iOS push, join speed, Tor as sole path — [#2443](https://github.com/TryQuiet/quiet/issues/2443) |
| Keet | Replaced its sync engine | Majority-based indexing made joins slow — [Autobee](https://support.keet.io/release-notes/autobee-deep-dive/) |
| Cabal | Slowed to volunteer pace | Volunteers' lives — [Cable 2025](https://cabal.codeberg.page/posts/2025-12-19-end-of-year-update.html) |
| @localfirst/auth | Archived 2026-10-08 | No reason given in the README — [repo](https://github.com/local-first-web/auth) |

- Session needed about $1 million; paid staff left on 9 April 2026, and Vitalik Buterin pledged 128 ETH [3P] — [Yellow](https://yellow.com/news/1-million-users-donate-to-rescue-session-messenger-from-shutdown)
- Session claims 1.7 million monthly active users and still nearly closed [V] — [Session](https://getsession.org/donate)
- Matrix's team called its earlier parallel bets "wildly optimistic" and said uptake had not turned into funding — [Matrix 2023 update](https://matrix.org/blog/2023/12/25/the-matrix-holiday-update-2023/)
- The PZP author argued that developers should join forces instead of building separate but similar projects — [PZP launch](https://www.manyver.se/blog/2024-07-03)

### Inferences
- Usage does not fund these projects. A plausible revenue path is hosting the blind always-on peer, which users need anyway.
- Do not build a custom overlay network. Matrix did, then dropped it for Iroh.
- Mobile background operation is a product-killing risk. Test it before committing to mobile P2P.

### Gaps
- Berty: no maintainer statement found on slowing down; its status here is inferred from commit content.
- Briar's shutdown decision is dated only as "last year" in the July 2026 post.

## How do federated or relay-based alternatives differ, and why might a team pick them?

### Takeaway
They put an always-on server or relay in the path, which removes the offline problem and gives reliable push, search and admin control. Most teams wanting to leave Slack today are better served by Zulip, Mattermost or Element than by any P2P app.

### Cited Findings

| Option | Model | Why a team might pick it | Main drawbacks |
|---|---|---|---|
| Matrix / Element | Federated homeservers, E2EE | Unlimited history, federation, calls | Someone runs a server |
| Zulip | Self-hosted, central | All features free to self-host; topic threading | Server admin can access data |
| Mattermost | Self-hosted, central | Closest to Slack; paid SSO tiers | Free tier cut back in v11 |
| SimpleX | Relays, no user identifiers | Strong metadata privacy | Groups built for about 100; not a workspace |
| Session | Decentralized storage nodes | No phone or email | 100-member cap; funding risk |
| Delta Chat | Email-style relays | Cheap relays, multi-device | Flat groups; no forward secrecy yet |
| Buzz | One Nostr relay per community | Slack-like, agent-native, very active | No E2EE documented for channels |

**Matrix / Element**
- Element's free ESS Community bundle: AGPL, unlimited history and push, sized for about 100 users [V, competitor comparison] — [Element, January 2026](https://element.io/blog/when-chat-history-matters-most/)
- Synapse v1.167.1 and Element Web v1.12.38 both shipped 2026-12-17 [M] — [Synapse](https://github.com/element-hq/synapse), [Element Web](https://github.com/element-hq/element-web)

**Mattermost**
- The free Entry edition shows only the latest 10,000 messages; older ones stay in the database but cannot be viewed or searched. It is a commercial licence, suited to teams under 50. Team Edition targets under 250 users and has lost SSO — [Mattermost editions](https://docs.mattermost.com/product-overview/editions-and-offerings)
- v12.2.1 shipped 2026-12-16 [M] — [Mattermost](https://github.com/mattermost/mattermost)

**Zulip**
- Self-hosting is free with all features. Mobile push is capped at 10 users unless the group qualifies as a community; paid self-hosted plans start at $3.50 per user per month — [Zulip plans](https://zulip.com/plans/)
- 13.5 shipped 2026-12-11; 4,605 commits in 2026 [M] — [Zulip](https://github.com/zulip/zulip)

**SimpleX**
- Client-server network of disposable relays; user data lives on devices and messages stay on relays only until received — [SimpleX README](https://github.com/simplex-chat/simplex-chat)
- Channels (v6.5 beta, April 2026) scale by relays that **can read the content**; the promise is participant privacy, not secrecy — [SimpleX v6.5](https://simplex.chat/blog/20260430-simplex-channels-v6-5-consortium-crowdfunding-freedom-of-speech.html)
- Trail of Bits audited apps and protocol in 2026: 49 issues marked resolved, 12 partially, 14 remaining. The vendor says fixes are in v7.1.4 — [SimpleX, November 2026](https://simplex.chat/blog/20261121-simplex-chat-security-audit-trail-of-bits-security-process.html)

**Delta Chat**
- Relays hold messages while devices are offline and store no group state; no perfect forward secrecy yet, with Autocrypt v2 planned to add it — [Delta Chat help](https://delta.chat/en/help)
- Default relay configuration deletes messages after 20 days [M] — [chatmail/relay](https://github.com/chatmail/relay)
- Core v2.73.0 shipped 2026-12-21 [M] — [chatmail/core](https://github.com/chatmail/core)

**Session**
- Up to 100 people per group; messages are stored on its decentralized network — [Session support](https://sessionapp.zendesk.com/hc/en-us/articles/4439174358297-What-are-groups)

**Buzz**
- Teams can self-host or use Block's hosted version — [Block announcement](https://block.xyz/inside/introducing-buzz-where-humans-and-agents-work-together)
- I found no mention of E2EE for channel messages in its README or architecture document [M] — [Buzz](https://github.com/block/buzz). A third-party code walkthrough says DMs are not NIP-44 encrypted [3P, low confidence] — [Instagit](https://instagit.com/block/buzz/nip-17-gift-wraps-nip-44-encrypted-dms-buzz-handling.md)

### Inferences
- P2P's defensible advantages over self-hosting: no server administrator who can read everything, no required ops work, full offline use, and history that survives a vendor.
- P2P's weaknesses against self-hosting: push, web access, guaranteed delivery, admin control and compliance.
- Mattermost's 10,000-message cap makes "your history is yours, unlimited" a timely message.
- Best-fit users are small, privacy-sensitive or poorly connected teams, not companies that need compliance tooling.

### Gaps
- Zulip's and Mattermost's server-side access to message content was not separately sourced; it is marked in the table as a general property of central servers.
- Session's offline message retention period was not confirmed.
- No independent study comparing team adoption or satisfaction across these tools was found.
- NLnet, OTF or academic evaluations comparing these systems: none found in the searches run.
