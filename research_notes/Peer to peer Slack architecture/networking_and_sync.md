# Networking and data sync for a peer-to-peer team chat (as of 23 December 2026)

Evidence labels used below: **[vendor]** = claimed by the project itself; **[independent]** = measured by someone who does not ship the library; **[source code]** = read from the code or package registry on 2026-12-23. Version dates come from the GitHub and npm registries, queried 2026-12-23.

## 1. Transport and discovery: iroh vs libp2p vs Hyperswarm/HyperDHT

### Takeaway
iroh is the only one of the three with a declared 1.0 (15 June 2026), official Swift and Kotlin bindings, and a built-in relay fallback. libp2p is the only one with independent hole-punching data (about 70%) and the only one with direct browser-to-browser links. The 90–95% figures from iroh and Holepunch are vendor claims that no published study backs.

### Cited Findings

**Hole punching**

| Stack | Figure | Type and date | Source |
| - | - | - | - |
| libp2p DCUtR | 70% ± 7.1%, conditional on a relay reservation and public address discovery already succeeding. 4.4M+ attempts, 85,000+ networks, 167 countries | [independent], peer reviewed, ACM IMC, Oct 2026. Data collected 1 Dec 2022 – 1 Jan 2023 | [arXiv 2604.12484](https://arxiv.org/abs/2604.12484), [collection dates in the 2025 preprint](https://arxiv.org/html/2510.27500v1) |
| libp2p DCUtR, by NAT type | 82.9% port-restricted cone (3,042 of 3,669); 39.7% symmetric (213 of 536, which the authors doubt); 37.0% address-and-port-dependent filtering with mapping unresolved (1,126 of 3,042) | [independent], ProbeLab, 3 Aug 2026 | [ProbeLab](https://probelab.io/blog/can-libp2p-punch-through-nats/) |
| iroh | "Roughly 9 out of 10 network configurations" connect directly | [vendor], docs, no method given | [iroh docs](https://docs.iroh.computer/concepts/nat-traversal.md) |
| iroh | "It's normal to see 95% of data transferred in a connection pass directly" | [vendor], 15 Jun 2026. Share of bytes, not of connections | [iroh 1.0 post](https://iroh.computer/blog/v1) |
| iroh at Strada (media file transfer) | 90.7% of traffic direct: 136.1 TB direct, 13.9 TB relayed, July 2026 | [vendor] customer case study. Share of bytes | [iroh/Strada](https://iroh.computer/solutions/delta-chat) |
| HyperDHT | "roughly 95% direct connections and only ~5% relayed" on typical consumer networks | [vendor], 4 Mar 2026, no method given | [Pear blog](https://pears.com/news/p2p-from-scratch-part-1-the-internet-is-hostile/) |

- ProbeLab says of the iroh and Holepunch claims of 90%+: "we haven't seen a study backing those numbers" — [ProbeLab, Aug 2026](https://probelab.io/blog/can-libp2p-punch-through-nats/)
- TCP and QUIC punch equally well (about 70% each), and 97.6% of successful punches work on the first attempt — [arXiv 2604.12484](https://arxiv.org/abs/2604.12484)
- About 29% of the data points in that study were excluded because an earlier stage failed, so the end-to-end rate from a cold start is lower than 70%. Volunteer clients may also bias the result upward — [arXiv 2510.27500](https://arxiv.org/html/2510.27500v1)
- About 36% of NAT'd peers that advertise DCUtR on the public IPFS network never obtain a relay reservation, so they cannot even attempt a punch — [ProbeLab](https://probelab.io/blog/can-libp2p-punch-through-nats/)
- HyperDHT refuses one case outright: both peers behind randomizing NATs (error `HOLEPUNCH_DOUBLE_RANDOMIZED_NATS`). With one randomized side it opens 256 sockets and sends up to 1,750 probes over about 35 seconds — [source code: connect.js](https://github.com/holepunchto/hyperdht/blob/main/lib/connect.js), [holepuncher.js](https://github.com/holepunchto/hyperdht/blob/main/lib/holepuncher.js)

**Relay fallback**

- iroh: connections begin through a relay and move to a direct path. If punching fails, traffic stays on the relay automatically. Relays are stateless and forward encrypted packets only — [NAT traversal](https://docs.iroh.computer/concepts/nat-traversal.md), [relays](https://docs.iroh.computer/concepts/relays.md)
- iroh's free public relays are "suitable for development and hobby use only", have no SLA, are rate limited, and can see IP addresses, connection times and data volume — [iroh public relays](https://docs.iroh.computer/iroh-services/relays/public.md)
- The iroh relay is open source, ships as a binary and a Docker image, and gets TLS certificates automatically. The self-hosting guide is community maintained and full configuration docs are "not published currently" — [self-hosted relay](https://docs.iroh.computer/iroh-services/relays/self-hosted.md)
- libp2p: default relayed connections in go-libp2p are cut at 2 minutes or 128 KB per direction, with 128 reservations per relay. They exist to coordinate a punch, not to carry chat. Sustained fallback needs your own relay with raised limits — [source code: resources.go](https://github.com/libp2p/go-libp2p/blob/master/p2p/protocol/circuitv2/relay/resources.go)
- Hyperswarm: relaying needs a third always-on machine running `blind-relay`, whose key you configure on the peers. It is used only when a direct connection cannot be made — [Pear relay guide](https://docs.pears.com/p2p/how-to/connect-to-peers/relay-connections-through-a-blind-relay.md)
  - Conflict: the Pear blog says DHT nodes themselves relay when punching fails — [Pear blog](https://pears.com/news/p2p-from-scratch-part-1-the-internet-is-hostile/). In the code, Hyperswarm returns no relay unless `relayThrough` is set — [source code: hyperswarm index.js](https://github.com/holepunchto/hyperswarm/blob/main/index.js). Plan to run a relay.

**Discovery**

- iroh: peers are dialled by public key. The default preset publishes signed records to DNS/Pkarr servers run by n0, the company behind iroh, and these can be self-hosted. The BitTorrent Mainline DHT and mDNS are optional add-ons — [address lookup](https://docs.iroh.computer/concepts/address-lookup.md), [DNS lookup](https://docs.iroh.computer/connecting/dns-address-lookup.md)
- HyperDHT/Hyperswarm: peers find each other by 32-byte topic or public key over a Kademlia-style DHT that starts from Holepunch bootstrap nodes. You can run a private DHT on a server with a public IPv4 address and two open ports — [Pear explainer](https://docs.pears.com/p2p/explanation/peer-to-peer-demystified.md), [private DHT](https://docs.pears.com/p2p/how-to/connect-to-peers/run-your-own-dht-network.md)

**Browser support**

- iroh compiles to WebAssembly, but every browser connection goes through a relay (still end-to-end encrypted). There is no official npm package for the browser build — [iroh browser docs](https://docs.iroh.computer/languages/wasm-browser.md)
- libp2p supports direct browser-to-browser links over WebRTC, using a libp2p relay for the initial handshake — [libp2p WebRTC docs](https://libp2p.io/docs/webrtc/), [js-libp2p webrtc](https://github.com/libp2p/js-libp2p/tree/main/packages/transport-webrtc). WebTransport works browser-to-server only — [libp2p WebTransport post](https://libp2p.io/blog/2022-12-19-libp2p-webtransport/)

**Languages, versions, maturity, users**

| | iroh | libp2p | Hyperswarm / HyperDHT |
| - | - | - | - |
| Latest stable | [1.7.0, 10 Dec 2026](https://github.com/n0-computer/iroh/releases); bindings [2.0.0, 21 Dec 2026](https://github.com/n0-computer/iroh-ffi/releases) | go [0.55.0, 21 Dec 2026](https://github.com/libp2p/go-libp2p/releases); rust [0.57.1, 15 Oct 2026](https://github.com/libp2p/rust-libp2p/releases); js [3.6.0, 19 Dec 2026](https://www.npmjs.com/package/libp2p) | hyperswarm [4.17.2, 22 Sep 2026](https://www.npmjs.com/package/hyperswarm); hyperdht [6.37.0, 24 Nov 2026](https://www.npmjs.com/package/hyperdht) |
| 1.0? | Yes, [15 Jun 2026](https://iroh.computer/blog/v1), with wire compatibility promised across all 1.x | Go and Rust still 0.x | Past 1.0 by number; no comparable compatibility promise found |
| Languages | Rust, plus official [Python, Node.js, Swift, Kotlin](https://iroh.computer/blog/v1); [C and Go](https://docs.iroh.computer/llms.txt) via bindings | Separate Go, Rust and JavaScript implementations | JavaScript, on Node or the [Bare runtime](https://docs.pears.com/bare.md) for desktop and mobile |
| Users | [200M+ endpoints created in 30 days on public relays](https://iroh.computer/blog/v1) [vendor]; [Delta Chat realtime channels](https://fosdem.org/2025/schedule/event/fosdem-2025-5853-delta-chat-from-e-mail-messaging-to-peer-to-peer-realtime-networking/), still on [iroh 0.35](https://github.com/chatmail/core/blob/main/Cargo.toml); Strada | IPFS; [Lighthouse (Ethereum), Substrate/Polkadot, Forest (Filecoin)](https://github.com/libp2p/rust-libp2p#notable-users); Quiet team chat | [Keet](https://keet.io), Holepunch's own chat app |

- "Endpoints created" counts keys, not people or devices. iroh separately says it runs on "millions of devices" — [iroh 1.0 post](https://iroh.computer/blog/v1)
- iroh's higher-level protocols are **not** 1.0: [iroh-gossip 0.103.0 (16 Nov 2026)](https://github.com/n0-computer/iroh-gossip/releases), [iroh-blobs 0.104.1 (4 Nov 2026)](https://github.com/n0-computer/iroh-blobs/releases), [iroh-docs 0.100.0 (27 May 2026)](https://github.com/n0-computer/iroh-docs/releases). The iroh-blobs README still says this version "is not yet considered production quality" — [iroh-blobs README](https://github.com/n0-computer/iroh-blobs)
- iroh 1.x has already shipped security fixes: a relay fix in [1.0.2](https://iroh.computer/blog/iroh-1-0-2) and TLS library advisories in 1.4.0 that require rebuilding self-hosted relays — [iroh 1.4.0 notes, 20 Oct 2026](https://github.com/n0-computer/iroh/releases/tag/v1.4.0)
- iroh has multipath QUIC in 1.0, so a connection can hold several routes and switch between them as networks change — [iroh 1.0 post](https://iroh.computer/blog/v1)
- p2panda (0.8.3, 8 Dec 2026) is a Rust toolkit on top of iroh aimed at offline-first apps, with sync, encryption and access control. It says its APIs are "not yet considered stable for production use" — [p2panda](https://github.com/p2panda/p2panda)

### Inferences
- For a native desktop and mobile app, iroh fits best on maturity of the core, mobile bindings and relay behaviour. The trade is that gossip, blobs and docs on top of it are pre-1.0 and need version pinning.
- Choose libp2p if full participation from a browser tab without a relay carrying the data is a hard requirement.
- Choose Hyperswarm if the team wants one JavaScript stack that already includes logs, multi-writer merge, blind peers and a push path.
- Plan for 10–30% of peer pairs needing a relay. The low end is vendor claims, the high end is the independent libp2p result. Same-office pairs do better (LAN) and corporate or carrier-grade NAT pairs do worse.
- In a mesh, a failed pair is not a lost message: if A and C cannot connect but both reach B, B passes the data on.

### Gaps
- No independent hole-punching measurement exists for iroh or HyperDHT. The three stacks' numbers are not comparable with each other (configurations vs bytes vs connections).
- ProbeLab says its results agree with the 70% average, but its published table sums to 4,940 of 8,354 (59%). The post does not explain the difference.
- I found no Holepunch documentation for running Hyperswarm inside a browser tab, and did not confirm whether a supported route exists.
- No user counts for Keet were found.

## 2. LAN discovery and working with no internet

### Takeaway
iroh and libp2p can find peers over mDNS and keep working on an isolated LAN. HyperDHT cannot do so out of the box, because it needs a reachable DHT node first. Both mobile platforms now gate local network access behind a permission or entitlement.

### Cited Findings
- iroh mDNS is optional and off by default. It works on Wi-Fi, Ethernet or a phone hotspot, and does not work in browsers — [iroh mDNS](https://docs.iroh.computer/connecting/local-address-lookup.md)
- iroh has two mDNS crates with **incompatible** discovery formats: `iroh-mdns-address-lookup` ([0.6.1, 20 Oct 2026](https://crates.io/crates/iroh-mdns-address-lookup)), which limits multicast traffic in large meshes, and `iroh-mdns-peer-lookup`, which uses standard DNS-SD and suits brief mobile wake-ups. All clients must use the same one — [iroh mDNS](https://docs.iroh.computer/connecting/local-address-lookup.md)
- iroh 1.0 added "full local-first configurations" to connect to local devices "without internet access" — [iroh 1.0 post](https://iroh.computer/blog/v1). Version 1.4.0 fixed address updates on networks with no relay — [iroh 1.4.0](https://github.com/n0-computer/iroh/releases/tag/v1.4.0)
- iroh also lists Bluetooth LE and Tor as supported transports — [compatibility](https://docs.iroh.computer/compatibility.md)
- libp2p mDNS: peers query `_p2p._udp.local` and answer with their addresses. A private network uses its own service name, so teams do not see each other's peers. The spec is still a Working Draft (r2, 2021) — [libp2p mDNS spec](https://github.com/libp2p/specs/blob/master/discovery/mdns.md). In JavaScript it is Node.js only — [@libp2p/mdns](https://github.com/libp2p/js-libp2p/tree/main/packages/peer-discovery-mdns)
- HyperDHT has a LAN shortcut, not LAN discovery. When both peers show the same public IP, they try each other's local addresses, but only after exchanging a handshake through the DHT — [source code: connect.js](https://github.com/holepunchto/hyperdht/blob/main/lib/connect.js)
- A private HyperDHT needs its own bootstrap node plus a second persistent node, which takes about 30 minutes to qualify unless forced — [private DHT guide](https://docs.pears.com/p2p/how-to/connect-to-peers/run-your-own-dht-network.md)
- iOS: sending or receiving multicast needs an entitlement that Apple must approve on request — [Apple multicast entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.networking.multicast)
- Android 17 (API 37): local network access, including mDNS, is blocked by default for apps targeting it, and needs the `ACCESS_LOCAL_NETWORK` runtime permission — [Android local network permission](https://developer.android.com/privacy-and-security/local-network-permission)

### Inferences
- With iroh or libp2p, two laptops on one office switch can keep chatting with the internet down, as long as each already holds the team's membership data and keys. Joining for the first time offline also needs the invite to carry keys and local addresses.
- Office Wi-Fi that isolates clients or filters multicast will defeat mDNS. Caching each teammate's last known LAN address and accepting a QR code are cheap backups.

### Gaps
- No published measurement of mDNS success rates on corporate Wi-Fi was found.
- A code search of Holepunch's GitHub organisation returned no mDNS results. That is weak evidence of absence, not proof.

## 3. Data model: signed logs, hash-linked DAGs and CRDT libraries

### Takeaway
Chat is mostly independent, immutable events, so a signed event log or DAG with simple per-message rules fits better than putting a channel inside one CRDT document. CRDT libraries earn their place for shared text such as canvases, and nearly all published CRDT benchmarks measure text editing rather than chat.

### Cited Findings

**Append-only signed logs**
- Hypercore ([11.43.2, 22 Dec 2026](https://www.npmjs.com/package/hypercore)) is a signed, append-only log per writer that can be downloaded sparsely. The format is declared long-term stable from version 10 — [Hypercore README](https://github.com/holepunchto/hypercore)
- Autobase ([7.28.2, 8 Sep 2026](https://www.npmjs.com/package/autobase)) merges many writers' logs into one deterministic order, then runs your `apply` function to build a view. It can **reorder already-seen messages** when new causal information arrives, so side effects such as notifications must stay outside `apply` — [Autobase reference](https://docs.pears.com/p2p/reference/building-blocks/autobase.md)
- In Autobase, everything up to `signedLength` has been signed by a quorum of "indexer" writers and will not change again — [Autobase reference](https://docs.pears.com/p2p/reference/building-blocks/autobase.md)
- Secure Scuttlebutt has largely stalled: [ssb-db2](https://www.npmjs.com/package/ssb-db2) last released 21 Nov 2023, and the [Manyverse](https://github.com/staltz/manyverse) app was last updated in Aug 2024 [source code]

**Hash-linked DAGs**
- Matrix: each event lists its parents in `prev_events`, which gives a partial order over the room — [Matrix server spec](https://spec.matrix.org/v1.17/server-server-api/). Synapse sorts by depth, then by arrival order — [Synapse DAG docs](https://matrix-org.github.io/synapse/latest/development/room-dag-concepts.html)
- P2P Matrix restarted in 2026: homeservers embedded in clients, funded by the Dutch government, with work beginning in April — [Matrix Conference 2026](https://cfp.2026.matrix.org/matrix-conference-2026/talk/7GYBAP/)
- OrbitDB ([4.0.4, 9 Dec 2026](https://www.npmjs.com/package/@orbitdb/core)) stores a Merkle DAG of entries and orders concurrent ones by Lamport clock — [OrbitDB OpLog](https://github.com/orbitdb/orbitdb/blob/main/docs/OPLOG.md)
- **Closest precedent:** Quiet ([11.3.1, 28 Oct 2026](https://github.com/TryQuiet/quiet/releases)) is a P2P Slack alternative on OrbitDB, libp2p and Tor. Its README puts the current limit at "~30-100 members", with 1,000+ as a goal — [Quiet README](https://github.com/TryQuiet/quiet)
- Quiet had to stop re-scanning and re-verifying a channel's **whole history on every new message**, fixed in 11.1.0 (21 Sep 2026) by indexing accepted messages — [Quiet changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)
- Quiet versions 10.0.0 and 11.0.0 each started with empty data directories and did not migrate existing communities — [Quiet changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)

**CRDT libraries: versions**

| Library | Latest stable | Note |
| - | - | - |
| Automerge | [3.6.0, 18 Dec 2026](https://github.com/automerge/automerge/releases) | 3.6.0 adds an "attested" mode that signs history with Ed25519 |
| automerge-repo | [3.0.0, 18 Dec 2026](https://github.com/automerge/automerge-repo/releases) | Five days old. Moves storage and networking to Subduction, whose own README says "DO NOT use for production" — [Subduction](https://github.com/inkandswitch/subduction) |
| Yjs | [13.6.33, 23 Sep 2026](https://www.npmjs.com/package/yjs) | [14.0.0 is at rc.31, 14 Dec 2026](https://github.com/yjs/yjs/releases) |
| Loro | [1.21.2, 19 Dec 2026](https://www.npmjs.com/package/loro-crdt) | |

**CRDT libraries: published figures.** All use the "B4" trace, about 260,000 single-character edits producing a 105,000-character document.

| Measure | Yjs 13.6.15 | Loro 1.0.0-beta.2 | Automerge 2.1.10 |
| - | - | - | - |
| Stored size | 227 KB | 231 KB | 129 KB |
| Load (parse) time | 27 ms | 6 ms | 1,185 ms |
| Apply all edits | 2.6 s | 2.3 s | 7.1 s |
| 100× larger trace: size / load | 22.7 MB / 1.27 s | 21.0 MB / 0.07 s | skipped |

- Source: [crdt-benchmarks fork by Loro's author](https://github.com/zxch3n/crdt-benchmarks), MacBook Pro M1 2020 [vendor]. **Outdated:** it predates Automerge 3 and Loro 1.0 stable, and its memory column excludes WebAssembly memory, so ignore the "0 B" entries. The upstream suite by Yjs's author was [last updated April 2024](https://github.com/dmonad/crdt-benchmarks).
- Automerge 3 (July 2025) cut memory by "over 10x". Pasting *Moby Dick* took about 700 MB in version 2 and 1.3 MB in version 3. One document that had not loaded after 17 hours loaded in 9 seconds. The file format is unchanged — [Automerge 3.0](https://automerge.org/blog/automerge-3/) [vendor]
- **The only chat-shaped figures found** are Loro's internal tests of AI-chat-like documents (Nov 2026): 10,000 turns take 27.7 MiB with history or 13.8 MiB as current state only. A cold document costs 1.1 MB of heap, one small import adds 28.8 MB, and one history checkout adds 56–111 MB. Its history trimming "barely" helps "where peers alternate, which is the chat shape" — [Loro memory analysis](https://github.com/loro-dev/loro/blob/main/context/memory-analysis.md) [vendor]

### Inferences

| Need | Signed log or DAG | CRDT document per channel |
| - | - | - |
| Post a message | Natural: one immutable signed event | Works, but adds per-operation metadata |
| Edit or delete | New event pointing at the original; latest by the author wins | Built in, but old text stays in history |
| Reaction | Event keyed by (message, user, emoji); set semantics | Map or set |
| Thread | Parent ID on the event | Nested structure |
| Load only recent messages | Easy: fetch a range | Hard: the document loads as a unit |
| Per-author signatures | Native | Only recent in Automerge (attested mode) |
| Shared canvas or doc | Poor | This is what CRDTs are for |

- Recommended shape: one signed event DAG per channel, projected into local SQLite for display and search, plus a CRDT document only for canvases.
- Pure per-author logs (the SSB style) make reading a channel a merge across every author's log. Event sets per channel avoid that.
- Rough sizing, with **assumed** inputs of 500 people × 50 messages a day × 250 days and about 500 bytes stored per signed message: 6.25 million messages and about 3 GB a year, before files. Phones therefore need partial history.
- Quiet's 30–100 member limit is a warning about the 500-person target. Its stack also carries Tor's latency, so it is not proof that 500 is impossible.

### Gaps
- No independent benchmark compares these options on a chat workload. A prototype that loads 100,000 and 1 million messages on a mid-range Android phone would settle more than any published figure.
- No current benchmark covers Automerge 3.x against Loro 1.2x and Yjs 13.6/14 together.
- No published Hypercore or Autobase storage or throughput figures were found.

## 4. Message ordering with no central clock

### Takeaway
Record causal links (hashes of the latest messages seen) as the truth, and use a hybrid logical clock with a deterministic tie-break to choose display order. Users will still see late messages appear above ones they have already read, and the interface has to show that honestly.

### Cited Findings
- Lamport clocks guarantee that a reply sorts after what it replies to, but carry no real time. OrbitDB breaks ties by Lamport time, then writer ID — [OrbitDB OpLog](https://github.com/orbitdb/orbitdb/blob/main/docs/OPLOG.md)
- Hybrid logical clocks (HLC) keep the causal guarantee while staying close to wall-clock time. Their divergence from physical time is bounded by the clock synchronisation error, and they fit in a 64-bit NTP timestamp — [Kulkarni et al., 2014](https://cse.buffalo.edu/tech-reports/2014-04.pdf). A common layout uses the last 16 bits for the logical part — [Kulkarni et al., 2021](https://arxiv.org/pdf/2104.15099v2)
- Version vectors and per-author sequence numbers are unsafe if a member misbehaves: one author can sign two different messages with the same number, and two honest peers then believe they are in sync when they are not. Hash links avoid this — [Kleppmann, "Making CRDTs Byzantine Fault Tolerant", 2022](https://martin.kleppmann.com/papers/bft-crdt-papoc22.pdf)
- Convergence with any number of misbehaving peers is possible when all operations are safe in any order. Operations that need global agreement are not — [Kleppmann and Howard, 2020](https://arxiv.org/abs/2012.00472)
- Autobase tells an app which prefix of the order is final through a quorum of indexers — [Autobase reference](https://docs.pears.com/p2p/reference/building-blocks/autobase.md)

### Inferences

| What the user will see | Cause | Suggested handling |
| - | - | - |
| A message appears above ones already read | The author was offline; the message sorts by when it was written | Keep its position, add a "3 earlier messages arrived" marker, and count it as unread by arrival rather than position |
| Two people answer the same question without seeing each other | Concurrent sends | Keep both; nothing to fix |
| Two people briefly see different orders | They hold different message sets | Goes away after sync; never reorder what is on screen without a cue |
| A reply appears before its parent | The parent has not arrived | Show a placeholder and fetch by hash |
| A message is dated in the future or far past | A wrong device clock | Reject or clamp HLC values more than a few minutes ahead; show arrival time |
| An edit or delete never reaches someone | They are offline or left the team | Say that delete is a request, not a guarantee |
| Two channels with the same name, two pinned topics, two people taking one username | No global uniqueness | Use IDs underneath and show duplicates with a tag |

- Read markers and unread counts should track message IDs or arrival order. A "last read timestamp", as a central server would use, breaks when old messages arrive late.
- A practical event header is: author key, channel ID, HLC, hashes of the current channel heads, type, payload, signature.
- A quorum that finalises order, as in Autobase, needs a majority of indexers to be active. For chat, eventual order without finality is usually enough. Membership and permission changes are where agreement matters most.

### Gaps
- No user research was found on how people react to late-arriving or reordered messages in P2P chat.

## 5. Sync protocols and their cost at scale

### Takeaway
Use two layers: gossip to push live messages, and pairwise reconciliation to repair gaps on reconnect. For channel event sets, range-based set reconciliation is the best documented fit: about 3 round trips for 1 million items, with no per-peer state to keep.

### Cited Findings

| Method | How it works | Documented cost | Weak point |
| - | - | - | - |
| Range-based set reconciliation | Compare a fingerprint per ID range, split the ranges that differ | About 3 round trips for 1M items and 4 for 1 billion, at 16-way splitting — [Log Periodic](https://logperiodic.com/rbsr.html) (Negentropy's author, calculated) | More round trips than sketch methods; needs an index with range fingerprints |
| Bloom filter over a hash DAG | Send heads plus a Bloom filter of messages since the last sync | 1.03 round trips on average (96.7% need one), about 1 KB overhead per sync, at 10 bits per entry. Simulation with 4 replicas — [Kleppmann and Howard, 2020](https://arxiv.org/abs/2012.00472) | False positives cause retries; both sides walk the graph |
| Version vector | Send the highest sequence number seen per author | One small entry per author; Yjs uses this ("state vector") — [Yjs docs](https://docs.yjs.dev/api/document-updates) | Unsafe with misbehaving authors (section 4) |

- The range-based method was published by Aljoscha Meyer: [arXiv 2212.13567](https://arxiv.org/abs/2212.13567), SRDS 2023 pp. 59–69 per a [2026 follow-up](https://arxiv.org/abs/2603.19820). Rounds grow logarithmically with set size, and data sent grows with the number of differences times a log factor.
- Production use: [iroh-docs](https://github.com/n0-computer/iroh-docs) is built on it, and [Negentropy](https://github.com/hoytech/negentropy) implements it for Nostr, where it is "routinely used" on tens of millions of items — [Log Periodic](https://logperiodic.com/rbsr.html) [vendor]
- Its real cost is local: speed depends on the storage engine computing range fingerprints. Keeping them inside the B+-tree substantially reduces that cost — [Amparore, March 2026](https://arxiv.org/abs/2603.19820)
- Automerge's classic Bloom-filter sync requires "the entire commit graph in memory" and an unpredictable number of rounds, and its authors name server memory use as the largest problem. Sedimentree, used by Subduction, is the replacement and also works on encrypted data — [Sedimentree design](https://github.com/automerge/beelay/blob/main/docs/sedimentree.md)

**Gossip for live delivery**

| Protocol | Default connections | Published behaviour |
| - | - | - |
| HyParView + Plumtree (iroh-gossip) | 5 active, 30 standby peers — [source code](https://github.com/n0-computer/iroh-gossip/blob/main/src/proto/hyparview.rs) | In 10,000-node simulations, recovers from up to 90% of nodes failing within as few as 4 membership rounds — [HyParView, 2007](https://asc.di.fct.unl.pt/~jleitao/pdf/dsn07-leitao.pdf). Near-zero redundant payloads once the tree settles, against 3 extra copies per node for plain flooding — [Plumtree, 2007](https://asc.di.fct.unl.pt/~jleitao/pdf/srds07-leitao.pdf) |
| GossipSub (libp2p) | Target 6, range 4–12, heartbeat 1 s — [spec v1.0](https://github.com/libp2p/specs/blob/master/pubsub/gossipsub/gossipsub-v1.0.md) | Worst-case latency vs duplicates: 245 ms and 100k at degree 4; 185 ms and 227k at degree 8; 161 ms and 480k at degree 16 — [GossipSub paper, 2020](https://arxiv.org/abs/2007.02754) |

- iroh says one gossip topic "scales to a few thousand peers" — [iroh gossip docs](https://docs.iroh.computer/connecting/gossip.md) [vendor]
- iroh-gossip's default maximum message is 4,096 bytes — [source code](https://github.com/n0-computer/iroh-gossip/blob/main/src/proto.rs)
- Plumtree tunes its tree to the first sender, so latency rises when many different people send — [Plumtree, 2007](https://asc.di.fct.unl.pt/~jleitao/pdf/srds07-leitao.pdf)

### Inferences
- 500 peers is well inside published gossip limits. Message rate is not the constraint; phones that join and leave constantly are.
- Suggested design: one gossip topic per workspace carrying small signed events or "channel X has new heads" hints, then a direct fetch for anything over 4 KB, then range reconciliation per channel at connect and every few minutes.
- Compare one top-level fingerprint per channel first, so an idle workspace with 200 channels syncs in one round trip.
- Gossip alone is not enough. It does not deliver to peers that were offline, so reconciliation is mandatory.
- Ordering the reconciliation key by time then hash lets a phone reconcile only the last 30 days.

### Gaps
- No published bandwidth or battery figures were found for a mobile chat client on iroh-gossip or GossipSub.
- HyParView and Plumtree results are 2007 simulations, not measurements of the iroh implementation.

## 6. Offline delivery: always-on peers, blind relays and seeders

### Takeaway
Without at least one always-on peer, a message cannot travel between people who are never online together. A single small server that stores only ciphertext closes that gap for roughly €6 a month, and every comparable project has ended up offering one.

### Cited Findings
- Two different roles are often confused — [Pear relay guide](https://docs.pears.com/p2p/how-to/connect-to-peers/relay-connections-through-a-blind-relay.md):
  - A **relay** forwards live traffic between two online peers and stores nothing.
  - A **blind peer** (or seeder, mailbox) stores encrypted data and serves it later.
- Quiet's README states the constraint: messages reach everyone only if there is "a continuous chain of online peers" between sender and recipient — [Quiet README](https://github.com/TryQuiet/quiet)
- **Quiet added a server anyway.** Its storage service (QSS) relays and stores encrypted messages from version 6.6.0 and was enabled in production in 8.0.0 (7 Jul 2026) — [Quiet changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md). The README still says "no servers, just Tor".
- An "untrusted" server is an attack surface. Quiet 9.0.0 fixed a flaw that let QSS add itself as a full member and read everything, and another that let anyone crash it without logging in — [Quiet changelog, issues 3454 and 3442](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)
- Holepunch: a blind peer replicates encrypted logs without holding the keys. The CLI's default disk budget is 100 GB and it clears data when over budget — [blind peering](https://docs.pears.com/p2p/explanation/blind-peering.md), [blind-peer reference](https://docs.pears.com/p2p/reference/helpers/blind-peer.md). Current version [3.22.0, 14 Dec 2026](https://www.npmjs.com/package/blind-peer)
- Briar: the Mailbox app runs on a spare Android phone left on power and Wi-Fi and holds encrypted messages, reached over Tor — [Briar Mailbox, June 2023](https://briarproject.org/news/2023-briar-mailbox-released/)

**Running costs**

| Option | Price | Source |
| - | - | - |
| iroh hosted relays, Pro | $19/month: 10,000 concurrent connections and 100 GB egress, then $0.09/GB | [iroh pricing](https://iroh.computer/pricing), Dec 2026 |
| iroh dedicated relay | $199/month per region on top of Pro: 60,000 connections and 250 GB | [iroh pricing](https://iroh.computer/pricing) |
| Small server (Hetzner CX23 or CAX11, Germany) | €5.49 or €5.99/month since 15 Jun 2026, plus about €0.50 for IPv4, before VAT | [Northflank](https://northflank.com/blog/hetzner-cloud-server-price-increases) (secondary) |
| Traffic on that server | 20 TB/month included in the EU, for CX plans | [Hetzner traffic](https://docs.hetzner.com/robot/general/traffic/) |

### Inferences
- One small EU server can run the relay and the blind store for a 500-person team. At the assumed 3 GB of messages a year, storage is set by files, not chat.
- Offer three choices in the product: none (works while people overlap), a spare always-on computer in the office, or a cheap or hosted server. The app should show which of these is active and whether a message has reached one.
- A blind store still learns metadata: which device keys connect, when, how often, and data sizes. Say so in the product.
- An honest claim is "no server that can read your messages, and none you must depend on", rather than "no servers".

### Gaps
- No published figures were found for how much CPU, memory or bandwidth a blind peer or iroh relay uses per active team.
- Hetzner prices come from a third-party table. Hetzner's own price-adjustment page returned a 404 when checked, so confirm the current price before quoting it.

## 7. Mobile: background limits and push notifications

### Takeaway
A phone cannot be a dependable peer. iOS suspends the app shortly after it leaves the screen, and the only general way to wake it is Apple's push service. Every P2P project examined either runs a small push gateway or gives up timely iOS notifications.

### Cited Findings

**iOS**
- Apple's developer support says of staying running in the background: "You can't." Suspended apps run no code, there is no general way to resume in response to a network request, and swiping the app away blocks background launches until the user reopens it — [Apple Developer Forums 685525](https://developer.apple.com/forums/thread/685525)
- Background ("silent") pushes are low priority and not guaranteed. Apple says not to send "more than two or three per hour", and each gives the app 30 seconds — [Apple background updates](https://developer.apple.com/documentation/usernotifications/pushing-background-updates-to-your-app)
- A notification service extension can modify an *alert* push, for example to decrypt it, within a limited time before it is shown — [Apple UNNotificationServiceExtension](https://developer.apple.com/documentation/usernotifications/unnotificationserviceextension)
- Local Push Connectivity lets an extension hold a connection to a server on a chosen Wi-Fi network without Apple's push service. It needs an entitlement granted by Apple — [Apple local push](https://developer.apple.com/documentation/networkextension/local-push-connectivity)

**Android**
- Doze suspends network access except in maintenance windows. A device idle for long periods gets network "about once a day". Google recommends Firebase Cloud Messaging (FCM) for messages — [Android Doze](https://developer.android.com/training/monitoring-device-state/doze-standby), updated Oct 2026
- For apps targeting Android 15 or later, `dataSync` foreground services stop after 6 hours in any 24 — [foreground service timeouts](https://developer.android.com/develop/background-work/services/fgs/timeout)
- A `remoteMessaging` foreground service type exists, meant for passing text messages between a user's own devices — [service types](https://developer.android.com/develop/background-work/services/fgs/service-types)

**What real projects do**

| Project | iOS | Android |
| - | - | - |
| Quiet | Push added in 7.1.0 through its own push service and Apple — [changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md). (The README still says iOS has no notifications.) | Background app over Tor; background push added in 7.2.0 |
| Keet / Holepunch | Blind peer builds an encrypted payload and passes it to a push gateway — [blind-push 1.3.0, 20 Nov 2026](https://www.npmjs.com/package/blind-push). The [gateway package](https://www.npmjs.com/package/blind-push-gateway) calls itself a proof of concept, but defaults to Keet's app ID | Same path through FCM |
| Delta Chat (email based, not P2P) | Encrypted device token goes to a small central proxy, which triggers a content-free wake-up. Apple sees no content or sender — [Delta Chat help](https://delta.chat/en/help) | FCM, or a background connection with delays "from minutes to hours" |

- Push tokens are sensitive in a P2P design. Quiet replicated every member's token to the whole community, which let any member send arbitrary lock-screen text to another member's iPhone until 9.0.0 — [Quiet changelog, issue 3439](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)

### Inferences
- Treat phones as light clients: fetch recent history from an always-on peer on open, and never count them as storage or as a hop others rely on.
- Recommended push path: sender → always-on peer → push gateway → Apple or Google → phone. Send an alert push with a generic body such as "New message", and let the service extension decrypt the real text locally. Silent pushes alone are too limited for chat.
- The app publisher must run the gateway, because Apple and Google credentials belong to the publisher. Teams can self-host everything except this piece. This is the one unavoidable central dependency for timely iOS notifications.
- Keep push tokens encrypted to the gateway, not replicated to teammates.

### Gaps
- Whether Keet's released iOS app uses the published gateway in production was not confirmed.
- Apple does not publish an exact time limit for the notification extension on the page cited.
- Whether Google Play accepts `remoteMessaging` or `specialUse` services for a P2P chat app was not established.

## 8. File transfer

### Takeaway
All three approaches split files into chunks and verify each against a hash tree, so a file can come from any peer that has it and resume after interruption. The chunking is a solved problem. Keeping a copy online when the uploader closes their laptop is not.

### Cited Findings

| | Chunk verified | Addressed by | Status |
| - | - | - | - |
| iroh-blobs | 16 KiB groups — [source code](https://github.com/n0-computer/iroh-blobs/blob/main/src/store/mod.rs) | 32-byte BLAKE3 hash of the content | [0.104.1, 4 Nov 2026](https://github.com/n0-computer/iroh-blobs/releases); README says not production quality and points to 0.35 |
| Hyperblobs | 64 KB blocks by default — [Hyperblobs README](https://github.com/holepunchto/hyperblobs) | Position within a signed Hypercore, not a content hash | [2.13.0, 15 Oct 2026](https://www.npmjs.com/package/hyperblobs) |
| BitTorrent v2 | 16 KiB blocks, one SHA-256 tree per file — [Wikipedia: torrent file](https://en.wikipedia.org/wiki/Torrent_file) (secondary) | Per-file root hash | WebTorrent [3.0.21, 27 Jul 2026](https://www.npmjs.com/package/webtorrent) |

- iroh-blobs supports range requests, resumable downloads and sequences of blobs, and the requester can ask several providers — [iroh blobs docs](https://docs.iroh.computer/protocols/blobs.md), [iroh-blobs README](https://github.com/n0-computer/iroh-blobs)
- The iroh docs page still describes 1 KiB chunks with 6% overhead as the default, while the code uses 16 KiB groups — [iroh blobs docs](https://docs.iroh.computer/protocols/blobs.md) vs [source code](https://github.com/n0-computer/iroh-blobs/blob/main/src/store/mod.rs)
- iroh's public relay support for 0.35 clients ends on 31 December 2026, so the "production quality" 0.35 line of iroh-blobs cannot rely on those relays after that — [iroh 1.0 post](https://iroh.computer/blog/v1)
- Quiet's attachments use IPFS libraries (Helia) — [source code: backend package.json](https://github.com/TryQuiet/quiet/blob/develop/packages/backend/package.json)

### Inferences
- The message event should carry the file's hash, size, type, a small encrypted thumbnail and a per-file key. Peers fetch the bytes separately.
- Encrypt before hashing. If plaintext is hashed, anyone holding a known file can test whether the team has it. The cost is losing deduplication between workspaces.
- Set policy by device: desktops fetch automatically below a size limit, phones on tap, the always-on peer keeps everything up to a quota.
- Show availability on each file, for example "on 4 devices" or "only on Maya's laptop, offline". This state has no equivalent in Slack.
- With iroh-blobs, pin an exact version and keep it behind an interface so it can be replaced.

### Gaps
- No independent throughput comparison of iroh-blobs, Hyperblobs and BitTorrent was found.
- The BitTorrent v2 details come from a secondary source, not the specification (BEP 52).
