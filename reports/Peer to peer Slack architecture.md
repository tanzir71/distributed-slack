# Rebuilding Slack without a trusted server

Yes, a peer-to-peer Slack can be built, and it can cover nearly all of what a small team does in Slack each day. It needs two concessions. The first is an optional always-on device, owned by the team, that stores encrypted messages it cannot read; without it, a message cannot travel between two people who are never online together, and a webhook has no address to call. The second is a small push service run by the app's publisher, because iPhones have no other general way to wake for a new message. Channels, threads, reactions, search, files, canvases and small calls all survive. Guaranteed deletion, instant offboarding and compliance controls do not, because every member holds a copy. The networking is ready: iroh reached 1.0 in June 2026. The hard part is deciding who is a member when admins are offline and disagree, and no project reviewed here has solved that at Slack's scale. The recommended design is a native app using iroh connections, one signed event log per channel, standard MLS encryption and a blind team device, with a stated limit of about **100 people per workspace**. All statuses below are as of 23 December 2026.

## Predecessors that began serverless added an always-on machine

The closest precedent is Quiet, an open-source team chat that syncs over Tor and describes itself as an alternative to Slack. Its README states the core constraint: messages reach everyone only if there is "continuous liveness", an unbroken chain of online peers ([Quiet README](https://github.com/TryQuiet/quiet)). Its maintainers later added a storage server to support iOS notifications, speed up joining and offer a path other than Tor ([Quiet issue 2443](https://github.com/TryQuiet/quiet/issues/2443)). That server went into production in **version 8.0.0** ([Quiet changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)). Keet has blind peers ([Keet](https://support.keet.io/security-and-privacy/blind-peering/)), Briar has a Mailbox app for a spare Android phone ([Briar](https://briarproject.org/news/2023-briar-mailbox-released/)), and Berty has replication devices ([Wesh protocol](https://berty.tech/docs/protocol/)). A new product should ship this device from its first release and explain it openly.

| Project | State in December 2026 | Lesson |
|---|---|---|
| Quiet | Active, unaudited, "~30-100 members is the limit" ([README](https://github.com/TryQuiet/quiet)) | Versions 10 and 11 did not migrate existing communities, and version 10 disabled member removal and key rotation ([changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)) |
| Keet | Active, company-funded | Needing a majority of admin devices to agree on order made joins slow, so it was replaced ([Keet](https://support.keet.io/release-notes/autobee-deep-dive/)) |
| Briar | Maintenance mode since July 2026 | Battery use, unreliable Android background operation and lack of funding nearly ended it ([Briar](https://briarproject.org/news/2026-maintenance-mode/)) |
| Manyverse (Scuttlebutt) | No commits since August 2024 ([repository](https://gitlab.com/staltz/manyverse)) | Permanent logs caused out-of-memory crashes on phones and gigabyte first downloads ([Manyverse](https://www.manyver.se/blog/2023-03-05)) |
| P2P Matrix | Restarted July 2026 as a prototype | It dropped its custom overlay network and adopted iroh ([Are We P2P Yet](https://arewep2pyet.com/)) |
| Chaft, Dissent | Very young, tiny teams | Both independently chose iroh for connections and MLS for keys ([Chaft](https://github.com/Jurshsmith/chaft), [Dissent](https://github.com/Kaakati/dissent)) |

Three patterns stand out. First, honest size limits cluster near 100. SimpleX designed its groups for "not more than 100 or so" ([SimpleX](https://forgejo.multed.com/android-apps-mirrors/SimpleX-Chat/src/branch/stable/blog/20250114-simplex-network-large-groups-privacy-preserving-content-moderation.md)), Session caps them at 100 ([Session](https://sessionapp.zendesk.com/hc/en-us/articles/4439174358297-What-are-groups)), and Delta Chat advises against more than 150 ([Delta Chat](https://delta.chat/en/help)). Keet claims thousands ([Keet](https://support.keet.io/keet-groups/create-a-group/)), but no published measurement supports that. Second, the recurring failures are joining a large or old group, unbounded history and member removal. Third, users do not pay for these projects by default. Session claims 1.7 million monthly users and still announced its closure in 2026 before cancelling it ([Session](https://getsession.org/donate)). Hosting the always-on device is the most natural source of revenue, because teams need one anyway.

**No product reviewed combines** channels, threads, local search, working member removal, mobile push and a self-hostable blind device. That is the gap. The strongest argument against filling it is that a small self-hosted server already solves most of the problem. Zulip gives self-hosters every feature free, with mobile push capped at 10 users unless the group qualifies as a community ([Zulip](https://zulip.com/plans/)), and Element's free self-hosted bundle has unlimited history, push and a design size of about 100 users ([Element](https://element.io/blog/when-chat-history-matters-most/)). Most teams leaving Slack today are better served by one of these. A peer-to-peer product has to win on what they do not offer: no server that must stay up, full use with no internet, and a complete searchable copy on every desktop. Cost is a weaker argument. A 50-person team pays about $4,350 a year for Slack Pro at the annual rate of **$7.25 per user per month** ([Slack pricing](https://slack.com/pricing)).

## Messaging survives, but guarantees and company controls do not

Slack is a central machine for ordering messages and distributing them. One in-memory channel server owns each channel, regional gateways push to clients, and Slack says messages cross the world in 500 ms ([Slack Engineering](https://slack.engineering/real-time-messaging/)). Removing that machine removes four things at once: one agreed order, a store that is always on, a place to catch up, and one permission check. The verdicts below are engineering judgements that follow from those losses.

| Slack feature | Verdict | What changes without a server |
|---|---|---|
| Channels, threads, reactions, edits | Survives | Order is causal, so late messages can sort above ones already read |
| Private channels, guests | Survives | Access comes from holding the channel key, so each membership change needs a key change |
| Direct messages | Needs the team device | With two people, nobody else can carry the message |
| Search | Improves | Instant, private and offline, but limited to what the device has synced |
| Unread state across your devices | Survives | Travels in a private encrypted log between your own devices |
| Presence, typing | Changes | Presence means "reachable from here", shown with a last-seen time |
| Files | Changes | Any holder can serve a file, but it is unavailable when every holder is offline |
| Canvases | Survives | A good fit for conflict-free replicated data types (CRDTs), which merge concurrent edits |
| Huddles | Changes | Direct for two people, small mesh groups, then a forwarding device |
| Bots, workflows, webhooks | Needs the team device | Something must be awake, reachable and able to run each step only once |
| iOS notifications | Needs a gateway | Apple's push service is the only general way to wake the app |
| Message deletion | Weakens | Becomes a signed request that honest clients carry out |
| Single sign-on | Changes | An identity provider can vouch at join time, but that provider is a server |
| Offboarding | Weakens | New messages are cut off, but synced history stays on the leaver's laptop |
| Retention, legal hold, data-loss prevention | Breaks | No one can prove what every copy contains |
| App marketplace | Breaks | No central review, installation or revocation |

**Search is where this design beats Slack for small teams.** Every desktop already holds the history, and SQLite's full-text index is well proven: its documentation shows a 1,636 MiB email corpus producing an index of 134 to 743 MiB, depending on the detail kept ([SQLite](https://sqlite.org/fts5.html)). Text volume is modest too. Workers at large companies average more than 200 Slack messages a week ([Vox, hosted by the University of Washington](https://courses.cs.washington.edu/courses/cse481p/23sp/readings/W6S2/productivity-slack-google-microsoft-facebook-RaniMolla.pdf)). At 40 per workday, a 50-person team writes roughly 500,000 messages a year. Files, not messages, will fill disks, so phones should download them on demand.

**Huddles will not match Slack's paid limit of 50 people** ([Slack Help](https://slack.com/help/articles/4402059015315-Use-huddles-in-Slack)) without a forwarding device. In a full mesh, each person uploads a separate stream to every other participant. WebRTC consultant Tsahi Levent-Levi argues that a media server performs better from three people upward and guesses, untested, that audio-only mesh could reach about ten ([BlogGeek.me](https://bloggeek.me/webrtc-p2p-mesh/)). Signal shows the way past that limit: its forwarding server handled encrypted calls for up to 40 people in 2021 without being able to read them ([Signal](https://signal.org/blog/how-to-build-encrypted-group-calls/)). Sensible defaults are mesh video up to four people, mesh audio up to about eight, and the team device beyond that. No controlled benchmark on current hardware was found, so these cut-offs need testing.

**Regulated companies should be excluded as first users.** Slack's legal hold preserves messages even after a user deletes them ([Slack Help](https://slack.com/intl/en-gb/help/articles/4401830811795-Create-and-manage-legal-holds)). An archive device that belongs to every channel could capture records, but it could not prove that nothing is missing, and it would break the promise of private direct messages. Better first users are small studios, field teams with poor connectivity, and groups that want a backup channel when their main tools fail. That ranking is reasoning rather than market data; no evidence was found of teams paying for serverless chat.

## The networking is ready; the cryptography is still moving

### Transport: choose iroh, and plan for relays

iroh connects devices by public key, tries for a direct path and falls back to an encrypted relay automatically ([iroh docs](https://docs.iroh.computer/concepts/nat-traversal.md)). It is the only one of the three main candidates whose **1.0 release promises wire compatibility across all 1.x versions**, and it has official Swift and Kotlin bindings ([iroh](https://iroh.computer/blog/v1)). It can also connect devices on an office network with no internet, once local discovery is switched on ([iroh docs](https://docs.iroh.computer/connecting/local-address-lookup.md)). Phones add a hurdle: iOS requires an entitlement that Apple grants on request ([Apple](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.networking.multicast)), and apps targeting Android 17 need a runtime permission ([Android](https://developer.android.com/privacy-and-security/local-network-permission)).

How often direct connections succeed is less certain than vendors suggest. iroh claims about nine in ten network configurations ([iroh docs](https://docs.iroh.computer/concepts/nat-traversal.md)). The only independent large-scale measurement covers a different stack, libp2p, and found **70% ± 7.1%** across more than 4.4 million attempts ([arXiv 2604.12484](https://arxiv.org/abs/2604.12484)). ProbeLab's researchers say they have seen no study supporting the 90% claims from iroh and Holepunch ([ProbeLab](https://probelab.io/blog/can-libp2p-punch-through-nats/)). Plan for 10 to 30% of device pairs needing a relay, and run your own, because iroh's free relays are rate limited and carry no service guarantee ([iroh docs](https://docs.iroh.computer/iroh-services/relays/public.md)).

One requirement would change this choice. In a browser tab, every iroh connection passes through a relay, and there is no official npm package for the browser build ([iroh docs](https://docs.iroh.computer/languages/wasm-browser.md)). If a web client with direct connections is essential, use libp2p, which supports browser-to-browser links over WebRTC ([libp2p](https://libp2p.io/docs/webrtc/)). Otherwise, build native desktop and mobile apps and treat the web client as relay-only.

### Data: signed events for chat, CRDTs only for canvases

Chat consists of small, independent, permanent events, which makes it a poor match for one large collaborative document. Internal tests by the makers of Loro, a CRDT library, show the cost: 10,000 chat turns take 27.7 MiB with history, and trimming "barely" helps when authors alternate ([Loro](https://github.com/loro-dev/loro/blob/main/context/memory-analysis.md)). The better structure is a signed event graph per channel. Each event names the hashes of the latest events its author had seen, and a local SQLite database turns the graph into the screen the user sees. An edit, reaction or deletion is a new event pointing at the original.

Those hash links matter for security as well as order. Per-author counters fail when someone cheats by signing two different messages with the same number, which leaves two honest peers believing they agree when they do not ([Kleppmann](https://martin.kleppmann.com/papers/bft-crdt-papoc22.pdf)). For display order, a hybrid logical clock stays close to real time while keeping replies after the messages they answer ([Kulkarni et al.](https://cse.buffalo.edu/tech-reports/2014-04.pdf)).

Sync needs two layers. Gossip pushes live messages, but it never reaches a device that was asleep, so each pair must also compare what it holds on reconnecting. Range-based set reconciliation does this by comparing fingerprints of message ranges and splitting only those that differ, in **about three round trips for a million items**, by one implementer's calculation ([Log Periodic](https://logperiodic.com/rbsr.html)). Canvases should use Yjs 13.6, the current stable line ([npm](https://www.npmjs.com/package/yjs)), with its updates carried as signed channel events. Automerge's newest sync layer rests on a component whose own README says not to use it in production ([Subduction](https://github.com/inkandswitch/subduction)).

### Encryption: use standard MLS and add a rule for forks

MLS (RFC 9420) is the only standardized group encryption protocol in the field. It was measured at about 0.1 seconds to process a change in a 10,000-member group, though on an ideal network with a central broker ([arXiv 2502.18303](https://arxiv.org/html/2502.18303v2)). Its difficulty is ordering: the group must agree on one key change per epoch, and most deployments use a server to break ties ([RFC 9750](https://www.rfc-editor.org/rfc/rfc9750.html)).

The fully decentralized alternatives are not ready. Both IETF drafts have expired ([DeMLS](https://datatracker.ietf.org/doc/draft-kohbrok-mls-dmls/), [DiMLS](https://datatracker.ietf.org/doc/draft-xue-distributed-mls/)). Keyhive says not to use it in production ([Keyhive](https://github.com/inkandswitch/keyhive)). p2panda's encryption library is unaudited ([docs.rs](https://docs.rs/crate/p2panda-encryption/latest)).

The practical route is the one Marmot takes: standard MLS plus a fixed rule that lets every device pick the same branch after a fork, whatever order the messages arrived in. Marmot allows five commits of rewind and says plainly that "settled" is a local state, not global finality ([Marmot](https://github.com/marmot-protocol/marmot/blob/HEAD/protocol-core/convergence.md)). The details are easy to get wrong. A March 2026 audit found that its library was choosing by arrival order, which could split a group permanently; the flaw is now fixed ([Least Authority](https://leastauthority.com/wp-content/uploads/2026/03/Least-Authority-White-Noise-MDK-Final-Audit-Report.pdf)). With a team device online to put key changes in sequence, forks become rare, and the branch rule covers the times it is unreachable.

History needs its own policy. A device newly added to an MLS group gets no old messages, and any added history mechanism may weaken the protocol's protections ([RFC 9750](https://www.rfc-editor.org/rfc/rfc9750.html)). Teams expect history, so keep separate archive keys, rotated on every membership change and handed to new members according to a visible per-channel setting. The cost should be stated openly: a stolen device exposes every archive it could read.

**Do not commit permanently to today's default curves.** In December 2026 the NSA flagged EdDSA and every elliptic curve except P-384 and P-521 for replacement, which covers the X25519 and Ed25519 keys used throughout this field. Neither the advisory nor the follow-up government statement says what prompted it, and nothing is publicly known to be broken ([Keyhive](https://www.inkandswitch.com/keyhive/notebook/09/)). The post-quantum MLS suites are not final either: the draft is still in IETF review, with a "Not ready" security assessment ([IETF](https://datatracker.ietf.org/doc/draft-ietf-mls-pq-ciphersuites/)).

This has a direct effect on the design. Keyhive's planned hybrid signatures grow from 64 bytes to **about 3.4 KB** ([Keyhive](https://www.inkandswitch.com/keyhive/notebook/09/)). At one signature per message, the 500,000-message team above would store about 1.7 GB of signatures a year, far more than its text. A single signature would also nearly fill iroh-gossip's default 4,096-byte message ([source code](https://github.com/n0-computer/iroh-gossip/blob/main/src/proto.rs)). The answer is to give every key and signature a version number, sign batches of hash-linked events rather than each one, and use gossip mainly to announce that a channel has something new.

### Identity: membership rules are the real security boundary

Give each device its own key, and give each person a stable random ID that points to a changeable set of devices. Keybase proved this pattern with signed, append-only histories ([Keybase](https://book.keybase.io/docs/teams/puk)). The serious bugs in comparable systems are mostly missing checks on who may change that history, not broken ciphers. Before version 9.0.0, Quiet's membership changes were unsigned, invitations could be replayed, and its "untrusted" storage server could add itself as a full member ([Quiet changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)).

Two admins who remove each other while offline expose a problem with no neutral answer. Existing systems let the senior admin win ([local-first-web/auth](https://github.com/local-first-web/auth/blob/main/packages/auth/src/team/membershipResolver.ts)), remove both ([p2panda](https://docs.rs/p2panda-auth/latest/p2panda_auth/)), or give the creator permanent authority ([Matrix](https://matrix.org/blog/2025/08/project-hydra-improving-state-res/)). Keyhive warns that if every top-level admin is revoked, the workspace is "permanently bricked" ([Keyhive design](https://github.com/inkandswitch/keyhive/blob/main/design/keyline/README.md)). The recommended rule is an owner role above admins, with its key stored safely offline. Mutual removal suspends both admins until an owner decides, so whoever acts first gains nothing.

## Failures become small and frequent, so the interface must show them

Slack's 26 February 2025 outage lasted about nine and a half hours ([Slack Status](https://slack-status.com/2025-02-26)). A peer-to-peer design swaps rare shared outages like that for many small local ones, such as a message that has reached three of seven people. "Never goes down" would be a false promise. The honest one is that the app always tells you what has happened to your message.

| Failure | Response | What remains unsolved |
|---|---|---|
| Nobody else is online | Keep the message locally, retry quietly, suggest a team device | Delivery still waits for an overlap |
| No direct path between two devices | Use the relay, or pass the message through a third teammate | The relay operator sees addresses and timing |
| Messages arrive late | Group them where they arrived, labelled with when they were written | Two people can briefly see different orders |
| Key changes fork the group | Pick a branch by fixed rule, then automatically reissue any lost removal | Devices away past the rewind window must rejoin |
| Two admins remove each other | Suspend both until an owner decides | A lost owner key leaves no arbiter |
| A removed member back-dates a message | Reject anything outside the history recorded at removal | Honest late messages from that person can be lost too |
| A member loses every device | Teammates vouch for a new key | A rogue admin could take over a name, so announce every key change |
| The team device is compromised | It holds only ciphertext and can never become a member | It still learns who connects, when and how much |
| One laptop is stolen | Disk encryption, device revocation, new keys | Everything already synced to it is exposed |
| A release changes the data format | Version every event and test migrations from the first release | Very old clients must update before they can sync |

### Show four delivery states, never a bare "sent"

Signal defines "Sent" as having reached its service ([Signal](https://support.signal.org/hc/en-us/articles/360007320751-How-do-I-know-if-my-message-was-delivered-or-read)), a state that does not exist here. Four states are true without a server: "Saved on this device", "Reached 3 of 7", "Reached everyone" and "Needs attention". The second matters most, because it tells people it is safe to close the laptop. A copy on the team device should count and be named, since testers of Briar's Mailbox could not tell whether a message had reached it ([Briar issue 2399](https://code.briarproject.org/briar/briar/-/issues/2399)). The count is always a minimum, because confirmations also travel from peer to peer ([Decent Patterns](https://raw.githubusercontent.com/decentpatterns/library/HEAD/content/patterns/network-health-indicator.md)). No study tests whether people understand partial delivery, so this needs early user testing.

Late messages should never slip in unseen above the reader. Element's label, "Originally sent" followed by the time, is the clearest shipped treatment found ([Element pull request 11739](https://github.com/matrix-org/matrix-react-sdk/pull/11739)). Show late messages as a group at the point of arrival, link to their original place, and count them as unread whatever their timestamp. A good acceptance test comes from a Quiet user's complaint: whatever I send should appear below everything I have already seen ([Quiet issue 958](https://github.com/TryQuiet/quiet/issues/958)).

### Make joining quick and verification automatic

Quiet's joining screen warns that the first connection "might take 30 seconds, 10 minutes, or even longer" ([Quiet source](https://raw.githubusercontent.com/TryQuiet/quiet/HEAD/packages/desktop/src/renderer/components/LoadingPanel/TorJoiningPanel.tsx)). A better flow puts the workspace and inviter's names in the invitation, queues the request if nobody is online, then loads people and channels first, recent messages second and older history in the background.

Verification should be part of joining. In one study, **none of 20 people** verified a contact in standard Signal, while 18 of 20 succeeded with prompts and redesigned steps ([SOUPS 2018](https://www.usenix.org/system/files/conference/soups2018/soups2018-vaziripour.pdf)). A QR code scanned in person, or a link plus a short spoken code, can verify both sides at once.

Recovery should not depend on memory: only 51% of participants recalled a 12-word phrase after seven days ([SOUPS 2026](https://www.usenix.org/system/files/soups2026-ambati.pdf)). Offer a second linked device first, approval by teammates second, and a printed recovery kit third. Teammate approval needs upkeep. In a study of website passwords, 4 of the 11 people who relied on real trustees failed to recover ([CHI 2024](https://repo.uni-hannover.de/bitstreams/7719e3a0-aaad-4991-b72c-4c5c10be2f76/download)).

### Be honest about deletion and removal

A delete dialog should say that every teammate's device will be asked to remove the message, that offline devices will do so when they reconnect, and that anyone may already have copied it. Afterwards, show progress such as "Removed from 5 of 7 devices"; Signal's "Partially deleted, tap for details" is a precedent ([Signal source](https://raw.githubusercontent.com/signalapp/Signal-Android/main/app/src/main/res/values/strings.xml)). The remove-member dialog should say that the person keeps what they already have.

This is also a legal design constraint. European regulators say "technical impossibility cannot be invoked to justify non-compliance", and they advise keeping personal data off permanent chains even when it is encrypted or hashed ([EDPB Guidelines 02/2025](https://www.edpb.europa.eu/system/files/2026-07/edpb_guidelines_202502_blockchain_v2_en.pdf)). That guidance concerns blockchains, so applying it to chat is an analogy rather than legal advice. It supports storing message bodies outside the signed log, where they can be erased while the log stays intact. The log should refer to each body by a keyed hash, because a plain hash can itself count as personal data.

## Recommended architecture: equal devices, one blind helper

```mermaid
flowchart LR
  A["Laptop A"] <-->|"direct, over LAN or internet"| B["Laptop B"]
  A <--> S["Team device<br/>ciphertext store, relay,<br/>key-change ordering, call forwarding"]
  B <--> S
  N["Integration member<br/>bots, workflows, webhooks"] <--> S
  W["Outside services"] -->|HTTPS| N
  S -->|"generic alert"| G["Push gateway<br/>run by the app publisher"]
  G --> P["Apple or Google push"]
  P --> M["Phone"]
  M <-->|"fetch, then decrypt locally"| S
```

| Layer | Choice | Main risk and safeguard |
|---|---|---|
| Client | Shared Rust core with native desktop and mobile shells | Phones are light clients and never count as storage |
| Connections | iroh 1.x, a self-hosted relay, local network discovery | Hole-punching rate unproven; the relay covers failures |
| Live delivery | iroh-gossip, one topic per workspace | Still pre-1.0 ([releases](https://github.com/n0-computer/iroh-gossip/releases)); pin the version |
| Catch-up | Range-based reconciliation per channel, newest first | Needs a well-built fingerprint index |
| Chat data | Signed event graph per channel, bodies stored separately | Verify each event once, then index it |
| Local view | Encrypted SQLite with full-text search | Performance on mid-range phones is unmeasured |
| Canvases | Yjs updates inside signed events | Old text stays in history until compacted |
| Encryption | OpenMLS per channel, fixed fork rule, separate archive keys | Custom rules need an external audit |
| Membership | Signed log with owner, admin, member, guest, integration and store roles | The most important code to audit first |
| Files | Encrypt, then hash, then fetch chunks from any holder | iroh-blobs is not production quality by its own account ([README](https://github.com/n0-computer/iroh-blobs)); keep it replaceable |
| Calls | WebRTC mesh, then blind forwarding on the team device | Size limits need testing |
| Push | Small gateway run by the app's publisher | The one unavoidable central service for iOS |

**The team device needs to be two identities, not one.** A blind store must never hold channel keys, but a webhook arrives as readable text and a bot has to read and write messages. Combining them would quietly hand the "untrusted" machine the keys. Run integrations as a separate, visible member with keys only for the channels it has been given. Both can share the same hardware, which can be an old laptop or a small cloud server at about €6 a month, according to a third-party price table ([Northflank](https://northflank.com/blog/hetzner-cloud-server-price-increases)). If both do share a machine, whoever controls it can reach the integration's channels, so sensitive channels should not have integrations.

**Push is the exception to "no central service".** Apple says an app cannot simply keep running in the background ([Apple Developer Forums](https://developer.apple.com/forums/thread/685525)), and advises against sending more than two or three silent pushes an hour ([Apple](https://developer.apple.com/documentation/usernotifications/pushing-background-updates-to-your-app)). The workable path is a visible alert with generic text, which a notification extension replaces with content decrypted on the phone ([Apple](https://developer.apple.com/documentation/usernotifications/unnotificationserviceextension)). Push credentials belong to the app's publisher, so teams cannot host this part themselves. Encrypt push tokens to the gateway alone. Quiet copied them to every member, which let any member send arbitrary lock-screen text to another ([Quiet changelog](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)).

A fully featured version is a matter of building in the right order. Start with the three problems that have hurt earlier projects: **joining a workspace that holds a year of history, two offline admins making conflicting changes, and removing a member.** Each needs automated tests that split the network, reorder messages and skew clocks. Next come the event log, sync, search and the full message interface, which together make a usable product on a local network. The team device, files and push follow, then calls, canvases and integrations. An outside audit should look at membership and invitation code before the cipher layer, and it should happen before anyone at real risk is invited to rely on the product. Two measurements would settle the biggest unknowns: loading a million messages on a mid-range Android phone, and running about 300 devices, or 100 people with three each, through realistic disconnections. No published figure covers either.

## Conclusion

The useful question is not whether Slack can lose its server, but which of the server's jobs need trust. Very few do. Storing, relaying, ordering key changes and waking phones can all be done by machines that cannot read a message. The one job that does need trust, deciding who belongs, moves to the team itself. That makes the owner's key and the membership log more important than any networking choice.

It also changes what the product should promise. "No servers" fails the first time a teammate closes a laptop. "No server that can read your messages, and none you cannot replace" holds for everything except the phone alert, and Slack cannot make that promise. A team that needs certainty about every copy should stay with a central system. A small team that values owning its history, and accepts seeing "Reached 3 of 7" from time to time, now has the parts to build an alternative.
