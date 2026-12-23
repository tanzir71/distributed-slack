# Slack feature and architecture mapping to a peer-to-peer equivalent

All sources accessed 23 December 2026. Tags: **[Slack]** = Slack/Salesforce's own claim. **[Indep]** = independent reporting or a primary source outside Slack. **[Vendor]** = a company with something to sell. **[Measured]** = a benchmark run for these notes.

## 1. Architecture: how does Slack deliver messages today, and at what scale and latency?

### Takeaway
Slack is a central ordering-and-fan-out machine: client posts to a web API, one in-memory channel server owns each channel, and regional gateway servers push to websockets. Slack claims delivery "across the world in 500ms" (April 2023). A P2P design has to replace four things Slack gets free from that server: one place that orders messages, an always-on store, a catch-up cache, and a single permission check.

### Cited Findings
**Message path [Slack, April 2023]**
- Send path: client → Webapp API → Admin Server → the one Channel Server (CS) that owns the channel by consistent hash → every Gateway Server (GS) worldwide subscribed to that channel → client websockets — [Slack Engineering, Real-time Messaging, 11 Apr 2023](https://slack.engineering/real-time-messaging/)
- Channel Servers are stateful, in-memory and hold some channel history. "At peak times, about 16 million channels are served per host." "Channel" here is an abstract ID that can also stand for a user, team, enterprise, file or huddle, so this is not 16M chat channels — [same post](https://slack.engineering/real-time-messaging/)
- The same post's conclusion says "tens of millions of channels per host, tens of millions of connected clients, and our system delivers messages across the world in 500ms." The post does not reconcile 16M with "tens of millions", and does not say whether 500ms is a median or a tail figure — [same post](https://slack.engineering/real-time-messaging/)
- Gateway Servers hold user info and websocket subscriptions, run in multiple regions, and can be drained to the nearest healthy region. Clients enter through Envoy at the nearest edge — [same post](https://slack.engineering/real-time-messaging/)
- A failed Channel Server is replaced in under 20 seconds; affected channels see elevated delivery latency during that time — [same post](https://slack.engineering/real-time-messaging/)
- Presence Servers are separate, in-memory, and users are hashed to them. Clients only receive presence for users visible on screen — [same post](https://slack.engineering/real-time-messaging/)
- Typing indicators are "transient events": never persisted, routed GS → CS → GSs — [same post](https://slack.engineering/real-time-messaging/)

**Flannel edge cache [Slack, May 2017; old figures]**
- Flannel is an application-level cache at edge points of presence. It returns a slim startup payload and answers client queries on demand. Startup payload shrank 7x for a 1.5K-user team and 44x for a 32K-user team. Peak: 4 million simultaneous connections and 600K client queries per second — [Slack Engineering, Flannel, 31 May 2017](https://slack.engineering/flannel-an-application-level-edge-cache-to-make-slack-scale/)
- Moving presence to pub/sub cut presence events received by clients by 5x — [same post](https://slack.engineering/flannel-an-application-level-edge-cache-to-make-slack-scale/)

**Storage: Vitess [Slack, December 2020]**
- 2.3 million queries per second at peak (about 2M reads, 300K writes). Median query latency 2 ms, p99 11 ms. Vitess served 99% of query load — [Slack Engineering, Scaling Datastores with Vitess, 1 Dec 2020](https://slack.engineering/scaling-datastores-at-slack-with-vitess/)
- The original design put each workspace on one MySQL shard. Large customers outgrew the biggest hardware, and a shard outage took down every customer on it. Slack moved to sharding by other keys such as channel ID — [same post](https://slack.engineering/scaling-datastores-at-slack-with-vitess/)

**Cellular architecture [Slack, August 2023]**
- Trigger: a 30 June 2021 network fault in one availability zone still caused user-visible errors. Critical services were siloed per zone so a zone can be drained; the goal was to remove as much traffic as possible within 5 minutes — [Slack Engineering, Cellular Architecture, 22 Aug 2023](https://slack.engineering/slacks-migration-to-a-cellular-architecture/)
- Most core compute runs in AWS us-east-1. The availability target is 99.99%, i.e. under 1 hour of total downtime a year — [same post](https://slack.engineering/slacks-migration-to-a-cellular-architecture/)

**Usage**
- September 2019: more than 5 billion weekly actions; paid users averaged nine hours connected and about 90 minutes active per workday [Slack; "actions" is wider than messages] — [Slack blog](https://slack.com/intl/en-ba/blog/news/work-is-fueled-by-true-engagement)

### Inferences
- The 500ms bar is reachable P2P when both devices are online and directly connected. The hard case is the recipient being offline, not speed.
- Slack's original "one workspace per shard" model failed because of very large customers. A P2P product aimed at teams under about 100 people avoids the problem Flannel, Vitess and cells were built to solve.
- Slack's own choices are useful design hints: send presence only for people on screen, never persist typing, and load history lazily.

### Gaps
- No newer Slack connection, QPS or latency figures than those above were found. Do not present the 2017 and 2020 numbers as current.
- No current (2025–2026) Slack daily active user figure was found.

## 2. Motivation: outages, pricing, history limits, API terms, AI and data use

### Takeaway
There is a documented reason to leave in every category: repeated multi-hour outages, a 20% Business+ list-price rise in June 2025, 90-day hiding plus one-year deletion on Free, and terms that bar vendors from bulk export or long-lived indexes. But none of the evidence shows that affected teams chose P2P; they moved to, or considered, self-hosted or other central tools.

### Cited Findings
**Outages: Slack's own incident records unless noted**

| Date | What happened | Cause as stated | Source |
|---|---|---|---|
| 4 Jan 2021 | Down from about 7:00am PST, degraded from 9:15am, network normal at 10:40am | Overloaded AWS Transit Gateway; monitoring failed with it | [Slack Engineering](https://slack.engineering/slacks-outage-on-january-4th-2021/) |
| 30 Sep 2021 | slack.com unresolvable for up to 24 h for "less than 1%" of online users | Failed DNSSEC rollout | [Slack Engineering](https://slack.engineering/what-happened-during-slacks-dnssec-rollout/) |
| 22 Feb 2022 | Many users could not start Slack from just after 6am PT; no end time given | Consul upgrade emptied caches; database overload cascaded | [Slack Engineering](https://slack.engineering/slacks-incident-on-2-22-22/) |
| 26 Feb 2025 | 6:45am–4:13pm PST (about 9.5 h): messages, threads, login. Events API affected until 27 Feb; backlogged events were not replayed | Database maintenance plus a "latent defect in our caching system"; about 50% of instances relying on the database unavailable | [Slack Status](https://slack-status.com/2025-02-26) |
| 20 Oct 2025 | AWS us-east-1 failure; Slack named among affected services | DNS for the DynamoDB endpoint | [ThousandEyes, Indep](https://www.thousandeyes.com/blog/aws-outage-analysis-october-20-2025) |
| 27–28 May 2026 | Global, all clients: messaging, workflows, apps, canvases. Began 22:21 UTC 27 May, fully resolved 14:13 UTC 28 May | "Following an infrastructure change, a cascading scheduling failure" | [Slack Status](https://slack-status.com/2026-05-27) |
| 1 Oct 2026 | Free workspaces blocked from sending, 5:39am–11:59am PT | Feature toggle made an app integration loop, pushing workspaces over the free message-volume limit | [Slack Status](https://slack-status.com/2026-10-01) |
| 22 Oct 2026 | 16:08–16:26 UTC: real-time connections dropped, delivery delayed for some customers | Mass disconnect and reconnect; trigger not stated | [Slack Status](https://slack-status.com/2026-10-22) |
| 11 Nov 2026 | From about 7:24am PST; errors normal at 16:15 UTC (about 1 h); monitoring continued for hours after | "A recent database change as the likely trigger", database storage ran short | [Slack Status](https://slack-status.com/2026-11-11) |

- Slack's public status feed listed 14 incidents plus one maintenance notice created between 26 June and 17 December 2026; many were narrow (image previews, admin search) — [Slack Status API](https://slack-status.com/api/v2.0.0/history)
- SLA: 99.99% uptime applies only to Business+, Enterprise-level and GovGrid plans, with credits of 10x the amount paid for the downtime — [Slack SLA](https://slack.com/intl/en-au/terms/service-level-agreement)

**Current pricing (confirmed 23 December 2026) [Slack]**

| Plan | Annual billing, per user per month | Monthly billing | Key limits |
|---|---|---|---|
| Free | $0 | $0 | 90 days of history, 10 apps, 1:1 huddles only |
| Pro | $7.25 | $8.75 | Unlimited history and apps, group huddles |
| Business+ | $15 | $18 | SAML SSO, SCIM, exports of all messages |
| Enterprise+ | Contact sales | Contact sales | Audit logs, DLP, legal holds |

- Sources for the table: [Slack pricing](https://slack.com/pricing) and [Slack plans and features](https://slack.com/help/articles/115003205446-Slack-plans-and-features)
- 17 June 2025: Business+ rose from $12.50 to $15 (annual billing) and $15 to $18 (monthly); Pro did not change; AI features were bundled in; Enterprise+ was created — [Slack announcement](https://slack.com/blog/news/june-2025-pricing-and-packaging-announcement)
- No list-price increase in 2026 was found in this search.

**Free-plan history**
- Announced 18 July 2022, effective 1 September 2022: 90 days of history replaced the older cap of 10,000 messages and 5 GB of files — [TidBITS, Indep](https://tidbits.com/2022/07/27/examining-slacks-new-free-plan-restrictions-and-motivations/)
- Content over 90 days old is hidden and returns if you upgrade. Since 26 August 2024, content over one year old "may be deleted on a rolling basis" — [Slack Help, usage limits](https://slack.com/help/articles/115002422943-Message-file-and-app-limits-on-the-free-version-of-Slack) and [Slack Help, free-plan limits](https://slack.com/help/articles/27204752526611-Feature-limitations-on-the-free-version-of-Slack)
- Free workspaces can also be blocked for "sending too many messages or files in a short period of time". Slack publishes no number — [Slack Help](https://slack.com/help/articles/115002422943-Message-file-and-app-limits-on-the-free-version-of-Slack)

**API and data-access terms**
- 29 May 2025: for commercially distributed apps outside the Marketplace, `conversations.history` and `conversations.replies` dropped to 1 request per minute and 15 messages per request — [Slack changelog](https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps/)
- Not affected: internal customer-built apps, Marketplace apps, and installs made before 29 May 2025 — [conversations.history reference](https://docs.slack.dev/reference/methods/conversations.history/). Some search summaries say older installs were due to move on 3 March 2026; Slack's current docs do not support that, so do not repeat it.
- Current API terms (effective 10 October 2025) bar third-party apps from training an LLM on API data, from bulk export of messages and files without an additional agreement, and from "persistent copies, archives, indexes, or long-term data stores" when using certain search/data APIs — [Slack API Terms](https://slack.com/terms-of-service/api)
- Independent reading: Glean and similar tools can no longer keep a long-term Slack index — [Reuters citing The Information](https://finance.yahoo.com/news/salesforce-blocks-ai-rivals-using-014746612.html); [Hunton law firm](https://www.hunton.com/privacy-and-information-security-law/salesforce-locks-down-slack-data-time-to-review-your-slack-api-terms)
- The replacement, a Real-time Search API plus a Slack MCP server, was announced on 17 February 2026 — [Slack changelog](https://docs.slack.dev/changelog/2026/02/17/slack-mcp)

**AI and data use**
- May 2024: users found that Slack used customer data for machine-learning models by default, with opt-out only by email from a workspace owner — [TechCrunch, 17 May 2024, Indep](https://techcrunch.com/2024/05/17/slack-under-attack-over-sneaky-ai-training-policy/)
- Slack's reply: those were non-generative models (emoji and channel suggestions, search ranking), and customer data did not train LLMs — [ITPro](https://www.itpro.com/uk/technology/artificial-intelligence/slack-refutes-claims-that-customer-data-is-used-to-train-ai-models)
- Policy today: no generative-model training on customer data without opt-in consent. Predictive models still use messages, content and files by default, and opting out still means emailing Slack — [Slack privacy principles](https://slack.com/trust/data-management/privacy-principles)

**Dependence on the vendor**
- Hack Club (teen coding nonprofit), September 2025: told to pay $50,000 within a week and about $200,000 a year, up from $5,000, or lose the workspace and its history — [heise, 19 Sep 2025](https://heise.de/-10662698). The annual figure is also reported as $195,000 — [WebProNews](https://www.webpronews.com/hack-club-accuses-slack-of-extortionate-pricing-in-190k-hike). Slack's CEO intervened and better terms were restored.
- Kubernetes community, June 2025: told its sponsored workspace would become a standard free one on 20 June, then "WILL NOT BE DOWNGRADED" — [Kubernetes blog](https://kubernetes.io/blog/2025/06/16/changes-to-kubernetes-slack/)
- Disney, July 2024: a leak of about 1.1 TB from Slack channels, reported by the WSJ as 44 million messages, 18,800 spreadsheets and at least 13,000 PDFs. Disney then planned to leave Slack — [Entrepreneur citing WSJ](https://www.entrepreneur.com/business-news/disney-ditching-slack-after-44-million-messages-leaked-memo/480157). The claimed way in was an employee's compromised computer, not a failure of Slack's servers.

### Inferences
- A 50-person team pays about $4,350 a year on Pro and $9,000 on Business+ at annual list prices. That is modest, so cost alone is a weak reason for a small company to accept a less complete tool.
- The February 2025 outage alone (about 9.5 h) was roughly ten times the yearly downtime a 99.99% target allows.
- The strongest honest pitch is "your history cannot be hidden, deleted, repriced or switched off by a vendor". "Never goes down" is not honest: P2P swaps one large shared outage for many small ones, whenever the right peers are offline.
- The Disney case cuts both ways. P2P puts a full copy on every laptop, so one compromised device still leaks everything that person can read.

### Gaps
- Slack gave no root-cause detail for the May, October and November 2026 incidents at the time of access.
- The status page for 27 May 2026 gives "05:45 UTC, May 27" as the time service was largely restored, which is before the stated start; it is probably 28 May.
- Slack's incident window for 20 October 2025 was not confirmed on its own status page.
- A dev.to "postmortem" of a March 2026 Istio-related Slack outage could not be verified and is excluded.
- The Hack Club and Disney figures come from press reports and the parties involved, not from Slack.

## 3. Feature by feature: what survives, changes or breaks without a server?

### Takeaway
Messaging features survive, with weaker guarantees. Offline delivery, iOS notifications, guaranteed deletion and inbound webhooks need at least one always-on machine. Company controls (SSO, DLP, legal hold, audit) depend on a central authority. The practical design is P2P plus an optional always-on peer that the team owns.

### Cited Findings
**The closest existing product shows where it hurts: Quiet (P2P team chat over Tor)**
- Practical size today is about 30–100 members; 1,000+ is a goal after version 1.0 — [Quiet README](https://github.com/TryQuiet/quiet)
- Missing or planned: DMs, private channels, threads, reactions, mentions, search, message deletion, member removal, account recovery, multi-device — [Quiet README](https://github.com/TryQuiet/quiet)
- Delivery needs "continuous liveness": an unbroken chain of online peers between sender and recipient. The community owner must be online for anyone to join — [Quiet README](https://github.com/TryQuiet/quiet); [Quiet FAQ](https://github.com/TryQuiet/quiet/wiki/Quiet-FAQ)
- It is unaudited, and its README says it "probably won't replace your Slack or Discord yet" — [Quiet README](https://github.com/TryQuiet/quiet)

**Notifications**
- iOS push must pass through Apple's service and the app developer's server, even if everything else is P2P — [Briar iOS research notes](https://code.briarproject.org/briar/public-mesh-research/-/wikis/iOS-Research-Notes)
- Briar's answer on an iOS version is "Probably not"; without push, the best iOS allows is waking about every 15 minutes — [Briar FAQ](https://code.briarproject.org/briar/briar/-/wikis/FAQ) (read as a search excerpt; the page blocked direct fetching)
- Quiet's iOS build has no notifications, and its FAQ says iOS push needs a central server — [Quiet README](https://github.com/TryQuiet/quiet); [Quiet FAQ](https://github.com/TryQuiet/quiet/wiki/Quiet-FAQ)

**Deletion**
- Matrix, which is federated, has the same limit. Its spec says that after an account is erased, users who could already see the messages "are still able to see unredacted copies" and "other servers might still serve unredacted copies" — [Matrix client-server spec](https://spec.matrix.org/latest/client-server-api/)
- The Eclipse Foundation's Matrix server tells users it forwards erasure requests to other servers but "we cannot guarantee they will forget your data" — [Eclipse Foundation consent page](https://matrix.eclipse.org/_matrix/consent)

**Receipts, typing, presence**
- Matrix treats typing and read receipts as ephemeral events outside the room timeline — [Matrix client-server spec](https://spec.matrix.org/latest/client-server-api/). Slack also never persists typing — [Slack Engineering](https://slack.engineering/real-time-messaging/)

**Apps and webhooks**
- Incoming webhooks are HTTPS POSTs to `hooks.slack.com` — [Slack docs](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/)
- The Events API sends to a public HTTPS URL or over Socket Mode, expects a reply within 3 seconds, and retries 3 times — [Slack docs](https://docs.slack.dev/apis/events-api/)

**Identity, guests, compliance**
- Deactivating a member removes them from channels and signs them out of all workspaces — [Slack Help](https://slack.com/intl/en-gb/help/articles/204475027-Deactivate-a-member%E2%80%99s-account)
- SAML SSO and SCIM start at Business+ (Free and Pro need a connected Salesforce org). DLP, audit logs and legal holds are Enterprise+ only — [Slack plans and features](https://slack.com/help/articles/115003205446-Slack-plans-and-features)

### Inferences
Verdicts below are engineering judgement built on the evidence above, not published findings.

| Feature | Verdict | What changes without a server |
|---|---|---|
| Public channels | Works | Every member replicates the channel log. Order is causal, not one server clock, so late messages can appear above ones already read |
| Private channels | Works, harder | Privacy comes from group encryption keys, not a server check. Every membership change needs a key change |
| DMs | Works, delivery risk | With two people there are few peers to relay, so both must overlap online or a store-and-forward peer is needed |
| Threads | Works | A reply is a message pointing to its parent; handle a reply arriving before its parent |
| Reactions | Works | A natural fit for a mergeable set |
| Edits | Works | Needs a rule for conflicting edits; the old version stays in other copies |
| Deletes | Changes | Becomes a request to hide or purge. A modified or offline client can keep the content |
| Presence | Changes | "Reachable from me right now", not a global truth. Show "last synced" as well |
| Typing indicator | Works | Send directly to connected peers, never store |
| Unread state across devices | Works, extra work | Needs a private encrypted log synced between one person's own devices; stale if they never overlap online |
| Search | Works, arguably better | Local index over local history: fast, offline, private. Cannot find what the device never synced |
| Files | Changes | Content-addressed chunks from any peer that has them. Unavailable if every holder is offline; needs pinning and storage limits |
| Huddles | Small only | Direct for 2, audio mesh for small groups, a relay or SFU beyond (section 4) |
| Canvases | Works | Collaborative documents suit CRDTs well |
| Workflows | Changes | Scheduled or triggered steps need a machine that is on, and only one runner, or steps fire twice |
| Bots | Changes | A bot is a peer with its own key on an always-on machine. Per-app scopes need cryptographic enforcement |
| Incoming webhooks | Breaks without a gateway | Outside services need a stable public HTTPS address; the team's always-on peer can provide it |
| App marketplace | Breaks | No reviewer, central install or revocation; Slack's integration catalogue does not carry over |
| Slack Connect | Changes | Inviting an outside key into a channel is easy; two companies' policies on one channel is not |
| SSO | Hybrid | An identity provider can vouch for a key at join time, but that provider is a server |
| SCIM offboarding | Partly breaks | New messages can be cut off by changing keys; history already on the device cannot be recalled |
| Guest accounts | Works | A guest is a key with access to one channel and its history from the join point |
| Retention | Changes | Each client deletes by policy; it cannot be proven across all copies |
| eDiscovery, legal hold | Breaks without an archive peer | See section 6 |
| DLP | Weaker | Only on-device checks before sending; no central inspection point |
| Push on iOS | Breaks without a relay | A small push gateway is unavoidable; send content-free wake-ups |

- Design consequence: one optional "team peer" (a spare PC, NAS or cheap VPS running the same software, holding only encrypted data where possible) fixes offline delivery, file availability, webhooks, bots, workflows, larger calls and push at once. The product should say plainly when a workspace has none.
- Quiet's own missing list (deletion, member removal, multi-device, recovery) shows which features are hard, not merely unfinished. A new project should prototype these first.

### Gaps
- No measured P2P-versus-Slack comparison of delivery rate or delay was found.
- Quiet's README gives no release date, so how current its limits are is unknown.
- The deletion evidence is from Matrix, which uses servers. Nothing was found that measures how often deletes are honoured in a P2P chat.

## 4. Huddles: practical limits of WebRTC full mesh versus an SFU

### Takeaway
Direct calls are right for 2 people, and full-mesh video is a poor choice from 3 upward. Audio-only mesh is plausible to roughly 10, but that figure is an expert's guess. Slack's own paid huddles allow 50 people and run on Amazon's servers.

### Cited Findings
- Slack huddles: 2 people on Free; up to 50 on paid plans, with at most 25 on video and two sharing screens — [Slack Help](https://slack.com/help/articles/4402059015315-Use-huddles-in-Slack)
- Huddles are built on the Amazon Chime SDK — [AWS customer page](https://aws.amazon.com/chime/chime-sdk/customers/). A standard Chime SDK session supports 250 attendees — [AWS docs](https://docs.aws.amazon.com/chime-sdk/latest/dg/chime-sdk-faq.html)
- Tsahi Levent-Levi (BlogGeek.me): in all cases of 3 or more users, a media server performs better. Mesh needs one encoder per viewer, and many laptops handle only 3–4 hardware H.264 streams. At 1.5 Mbps per viewer, 10 viewers need about 15 Mbps up. He has not seen a mesh service work well in production — [BlogGeek.me, 2 Nov 2020](https://bloggeek.me/webrtc-p2p-mesh/)
- He guesses audio-only mesh at about 10 users "should be possible", untested — [same article](https://bloggeek.me/webrtc-p2p-mesh/)
- Jitsi uses a direct connection for two people and moves all media to its bridge when a third joins — [Jitsi blog](https://jitsi.org/blog/p2p4121/)
- Signal: full mesh "works for very small calls, but does not scale to many participants". Its SFU forwards end-to-end encrypted media it cannot read, for up to 40 people at the time — [Signal blog, 15 Dec 2021](https://signal.org/blog/how-to-build-encrypted-group-calls/)

### Inferences
- Upload per person in a mesh of N is (N − 1) × stream bitrate, against 1 × with an SFU. At 1.5 Mbps video: 3 people = 3 Mbps, 5 = 6 Mbps, 10 = 13.5 Mbps.
- Suggested product limits: video mesh to 3–4, audio mesh to about 8, then switch to an SFU on the team peer or on a well-connected member's desktop. Signal's design shows that SFU can stay blind to the content.
- The 50-person Slack limit is not matched by any mesh design and should not be promised.

### Gaps
- No controlled benchmark of mesh size on 2025–2026 hardware was found. The cut-offs are expert opinion and vendor guidance.

## 5. Search: how big is a team's history, and is a local index feasible?

### Takeaway
Yes, comfortably. Text for a 50-person team is tens to low hundreds of megabytes a year, and a test on 5 million synthetic messages gave a 286 MB index with recent-first searches around 1 ms. Files, not messages, are the storage problem.

### Cited Findings
**Message volume (no authoritative Slack figure exists)**
- More than 200 Slack messages per employee per week at large companies, about 40 per workday — [Vox reading hosted by the University of Washington, citing Time Is Ltd](https://courses.cs.washington.edu/courses/cse481p/23sp/readings/W6S2/productivity-slack-google-microsoft-facebook-RaniMolla.pdf). The same figure is credited to Gartner for 2019 elsewhere — [New York Law Journal](https://www.law.com/newyorklawjournal/2023/02/03/the-risks-of-collaboration/)
- The same law article gives about 110 messages per user per day with no source — [New York Law Journal](https://www.law.com/newyorklawjournal/2023/02/03/the-risks-of-collaboration/)
- Microsoft: the average worker receives 153 Teams messages per weekday. This is Teams, not Slack, and counts messages received, not sent — [Microsoft Work Trend Index, June 2025](https://microsoft.com/en-us/worklab/work-trend-index/breaking-down-infinite-workday)
- A very large case: Disney's leak was reported as 44 million messages in about 1.1 TB including files — [Entrepreneur citing WSJ](https://www.entrepreneur.com/business-news/disney-ditching-slack-after-44-million-messages-leaked-memo/480157)

**Message length**
- No workplace average was found. In WhatsApp refugee groups, 75% of text messages were 16 words or fewer — [arXiv 2005.05883](https://arxiv.org/pdf/2005.05883). A dating-app study found a mean of about 58.7 characters — [arXiv 1607.03320](https://arxiv.org/pdf/1607.03320)

**Index size and working examples**
- SQLite's docs: a 1,636 MiB email corpus gave an FTS5 index of 743 MiB with full detail, 340 MiB with column detail and 134 MiB with none — [SQLite FTS5 docs](https://sqlite.org/fts5.html)
- A developer indexing 1.73 million patent records reported about 2 minutes to build and about 40% added to database size — [dev.to](https://dev.to/soytuber/from-30-seconds-to-3-milliseconds-replacing-like-with-fts5-on-17m-patent-records-2bo7)
- Element already searches encrypted rooms this way: the desktop app keeps a local index, and the feature must be switched on — [KIT Matrix docs](https://docs.matrix.kit.edu/en/messaging/search/index.html)

### Inferences
**[Measured] SQLite 3.50.4 FTS5, external-content table, synthetic messages averaging 76 characters, on this Windows PC (AMD Ryzen-class CPU), 23 December 2026**

| Messages | Raw text | Message table | FTS5 index | Index build | Newest-first search, p95 | Relevance-ranked search, p95 |
|---|---|---|---|---|---|---|
| 500,000 | 38 MB | 56 MB | 30 MB | 3 s | under 1 ms | 2–184 ms |
| 5,000,000 | 382 MB | 573 MB | 286 MB | 34 s | under 2 ms | 28 ms to 2.2 s |

- The slow ranked results come from very common words. Default to newest-first and rank only when asked, or cap the candidates scored.
- Limits of the test: random generated words, a warm cache, no encryption at rest, a desktop CPU. Phones and an encrypted database will be slower.
- Sizing: 50 people × 40 messages × 250 days = 500,000 messages a year, or about 86 MB with its index. At 110 a day it is about 1.4 million, or about 240 MB. Ten years stays at roughly 1–2.5 GB. Signatures, message IDs and sync metadata add to this and were not measured.
- Disney-scale history (44M messages) would extrapolate to about 7.5 GB with its index: possible on a laptop, not on a phone. At about 25 KB per message overall in that leak, files dominate, so fetch files on demand.

### Gaps
- No published Slack figure for messages per user per day or bytes per message was found.
- Tantivy was not tested, and no comparable published chat benchmark for it was found.

## 6. What do regulated or IT-managed companies need that P2P struggles to provide?

### Takeaway
They need provable control over every copy: complete capture, holds that survive user deletion, access logs and instant offboarding. P2P spreads copies on purpose. An archive peer can capture records, but proving that capture is complete, and wiping a leaver's device, stay unsolved. This group should be ruled out as first users.

### Cited Findings
- **Legal hold (Enterprise+ only):** Slack keeps messages and files for named people even if they edit or delete them and whatever the retention setting. Up to 1,000 people per hold. Slack Connect conversations and emoji reactions are excluded — [Slack Help](https://slack.com/intl/en-gb/help/articles/4401830811795-Create-and-manage-legal-holds)
- **eDiscovery and DLP:** the Discovery API lets approved third-party apps export or act on messages and files, for security and compliance only — [Slack Help](https://slack.com/help/articles/360002079527-A-guide-to-Slacks-Discovery-APIs)
- **Audit logs:** a read-only API tracks 150+ event types, but not message content — [Salesforce Trailhead](https://trailhead.salesforce.com/content/learn/modules/slack-apis-for-automating-and-managing-your-org/use-discovery-and-audit-logs-apis)
- **US broker-dealers, SEC Rule 17a-4:** electronic records must meet either a write-once standard or an audit-trail alternative in force since 3 January 2023, plus undertakings from a third party or a designated executive to give regulators access — [SEC FAQ](https://www.sec.gov/tm/faq-rule-amendments-broker-dealer-security-based-swap); [FINRA chart](https://www.finra.org/sites/default/files/2022-12/rule-17a-4-amendments.pdf)
- **Penalties are real:** SEC and CFTC fines for off-channel messaging and recordkeeping had passed $2.6 billion by early 2024 — [Bloomberg Law commentary by Theta Lake's Marc Gilman, a compliance vendor](https://news.bloomberglaw.com/insurance/secs-recordkeeping-fines-offer-lessons-to-compliance-officers)
- **Slack itself gates this:** companies need its top tier for audit logs, DLP and legal holds — [Slack plans and features](https://slack.com/help/articles/115003205446-Slack-plans-and-features)

### Inferences

| Requirement | With an archive peer | Without one |
|---|---|---|
| Complete record | Possible if the archive is a member of every channel and DM; members must be told | Not possible |
| Legal hold | Possible on the archive copy | Not possible |
| Proof nothing is missing | Partial: hash-linked logs show gaps in what was received, not messages never sent to it | Not possible |
| Audit log | Actions that produce signed events are well covered; reading a local copy leaves no trace | Same, but unverified |
| Offboarding | Keys rotate, future access ends | Same; past data stays on the device either way |
| Remote wipe | Only a request the client may ignore, or device management | Same |
| DLP | On-device checks only | Same |

- Signed, hash-linked messages give stronger proof of who wrote what than a server log. That is a real advantage, but it does not replace completeness.
- An archive that reads every DM breaks the end-to-end privacy pitch, so one product cannot fully serve both journalists and banks.

### Gaps
- SEC enforcement totals and policy for 2025–2026 were not found; $2.6 billion is a 2024 figure.
- No legal or regulatory opinion on P2P chat as a compliant record system was found.

## 7. Who would be the best first users, and what is the evidence of demand?

### Takeaway
Best fit: small, privacy-motivated or badly connected groups of about 5–50 people with no compliance duty and at least one always-on computer. Evidence shows strong demand for owning your chat, and sharp bursts of demand for offline messaging. No evidence was found of teams paying for serverless team chat.

### Cited Findings
**Poor or cut connectivity**
- Bitchat (Bluetooth mesh chat) surged around the January 2026 shutdowns: more than 28,000 downloads in Uganda per Apptopia — [Gizmodo](https://gizmodo.com/jack-dorseys-bitchat-sees-downloads-spike-in-uganda-over-internet-shutdown-worries-2000706828). Its developer claimed hundreds of thousands, unverified — [Cointelegraph](https://cointelegraph.com/news/bitchat-cant-be-blocked-uganda-dev-says)
- Usage in Iran more than tripled in the same month — [Reuters via Al-Monitor, 14 Jan 2026](https://www.al-monitor.com/originals/2026/01/ugandans-iranians-turn-dorseys-messaging-app-bitchat-web-crackdowns)
- Ditto, which sells P2P sync for apps at the edge, raised an $82M Series B at a $462M valuation in March 2025. This shows money for offline sync infrastructure, not for chat — [TechCrunch](https://techcrunch.com/2025/03/12/ditto-lands-82m-to-synchronize-data-from-the-edge-to-the-cloud)

**Journalists and activists**
- Freedom of the Press Foundation (updated 12 June 2026): Slack is not end-to-end encrypted, can read messages and complies with US legal orders. It suggests Signal for sensitive work and Matrix or Wire in the long term — [FPF](https://freedom.press/digisec/blog/journalists-how-private-are-your-slack-messages-really/)
- Nieman Lab (September 2025) raises the same encryption concern for newsrooms — [Nieman Lab](https://www.niemanlab.org/2025/09/its-2025-do-you-know-how-secure-your-newsroom-is/)

**Open-source and volunteer communities**
- Kubernetes and Hack Club both had their terms threatened by the vendor in 2025 (section 2). Hack Club began moving to Mattermost, a self-hosted server — [Reclaim The Net](https://reclaimthenet.org/hack-club-slack-dispute-highlights-risks-of-vendor-lock-in). CNCF project staff proposed that Kubernetes look at moving to Discord — [Kubernetes blog](https://kubernetes.io/blog/2025/06/16/changes-to-kubernetes-slack/)
- Zulip said 93% of active organisations on its own free plan would lose out under a 90-day rule [Vendor, competitor] — [Zulip blog, Aug 2022](https://blog.zulip.com/2022/08/26/why-slacks-free-plan-change-is-causing-an-exodus/)

**Backup channel during incidents**
- Mattermost and Element both sell "out-of-band" chat for when main systems are down [Vendor] — [Mattermost](https://mattermost.com/solutions/use-cases/out-of-band-incident-response/); [Element](https://element.io/solutions/out-of-band-communications)

### Inferences

| Group | Fit | Why | Main blocker |
|---|---|---|---|
| Small studios and agencies (5–30) | Best first target | Large local files, often one office network, a spare PC to act as team peer, no legal hold | Expect integrations and easy guest access |
| Field, ship, clinic or event teams | Strong | LAN or Bluetooth sync works with no internet; the benefit is obvious | Phone-first, so iOS background limits hurt most |
| Journalists, activists | Strong need, high risk | No vendor to subpoena | Needs an independent audit first; mistakes cause real harm |
| Incident-response backup | Good second use | Used beside Slack, so gaps matter less | Rarely used, easy to forget |
| Large open-source communities | Poor at first | Motive is clear, but thousands of mostly silent members do not suit full replication (Quiet: 30–100) | Scale, moderation, public web archive |
| Regulated or IT-managed firms | Exclude | Section 6 | Compliance |

- When teams got angry at Slack, they looked at self-hosted or other central tools, not P2P. The real competitor is Mattermost, Zulip or Matrix on a small server, and the pitch must beat that: no server to run, works with no internet, still works when the vendor disappears.
- Reasons to switch: owned history, offline and LAN use, no per-seat fee, private local search, no vendor able to read messages.
- Reasons not to switch: Slack's app catalogue, reliable mobile push, 50-person huddles, admin control, guaranteed delivery to people who are offline, and account recovery.

### Gaps
- No survey, sales figure or retention data for P2P team chat was found. Demand is inferred from neighbouring products.
- Crisis downloads (Bitchat) are bursts of consumer use, not proof of lasting team use.
- No evidence specific to small studios was found; that recommendation is reasoning, not data, and should be tested with interviews.
