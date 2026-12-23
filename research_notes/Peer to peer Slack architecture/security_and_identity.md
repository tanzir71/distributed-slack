# End-to-end encryption, identity and access control for a serverless P2P team chat (as of 23 December 2026)

Reading notes for the writer:
- "DMLS" names two different drafts. This file uses the June 2026 overview draft's terms: **DeMLS** = Decentralized MLS (Kohbrok, FREEK-based), **DiMLS** = Distributed MLS (Xue/Lukefahr/Hale).
- FS = forward secrecy (stealing today's keys does not reveal old messages). PCS = post-compromise security (the group heals after a key theft or a removal).
- Statements marked "search summary only" were not checked against the full source because the site blocked fetching. ePrint and nsa.gov/defense.gov returned HTTP 403.

## 0. Late-breaking: December 2026 warning about 256-bit elliptic curves (affects every scheme below)

### Takeaway
On 1-2 December 2026 the NSA told operators to accelerate the move to post-quantum cryptography, with an inventory list that flags EdDSA and every elliptic curve except P-384 and P-521. Nobody has published what was found, but a new design should not lock itself to X25519/Ed25519-only suites, which are the defaults in almost every P2P stack covered here.

### Cited Findings
- The advisory ("Immediate Actions to Push Toward Post-Quantum") flags EdDSA and curves other than P-384/P-521 for ECDH or ECDSA. In practice that covers P-256 and the Curve25519 family. A joint ONCD/NSA/CISA statement says AI companies disclosed discoveries affecting some cryptography in use, but that these "do not present an immediate and widespread threat". Neither document says what was found — [Ink & Switch, Keyhive notebook 09, 9 Dec 2026](https://www.inkandswitch.com/keyhive/notebook/09/)
- Anthropic and OpenAI published a joint statement on 5 December 2026: their researchers separately found weaknesses in mathematics underlying some internet cryptography; NIST's post-quantum standards are unaffected; methods are withheld. This is a self-report with no independent verification or technical detail — [Anthropic/OpenAI joint statement](https://www.anthropic.com/news/joint-statement-cryptography)
- Filippo Valsorda (2 Dec 2026) *infers* that P-256, X25519 and Ed25519 are "likely broken or significantly weaker than believed", and notes the NSA suggests X25519MLKEM768 where a hybrid is needed. He describes the post as hastily drafted interpretation — [words.filippo.io](https://words.filippo.io/nsa-advisory/)
- Bruce Schneier (3 Dec 2026) reads it as a weakness in elliptic-curve systems, not a complete break that exposes operational systems. Commenters dispute the inference, noting P-256 was left off the NSA list as early as 2015 — [schneier.com](https://schneier.com/blog/archives/2026/12/nsa-urging-transition-to-post-quantum-cryptography.html)
- MLS post-quantum suites are not yet an RFC. draft-ietf-mls-pq-ciphersuites-08 (18 Nov 2026) defines 11 suites; it is in "IESG Evaluation - Defer" with 2 DISCUSS positions, a "Not ready" security-directorate review (10 Dec 2026), and is on the 7 January 2027 telechat. Only three suites use post-quantum signatures (0x0020 ML-DSA-44, 0x0021 ML-DSA-65, 0x0022 ML-DSA-87); the other eight give authenticity against classical attackers only — [IETF datatracker](https://datatracker.ietf.org/doc/draft-ietf-mls-pq-ciphersuites/)
- OpenMLS supports these suites behind a feature flag. Version 0.10.0 (23 Nov 2026) broke wire compatibility for PQ groups against 0.9.x, and the unreleased branch changes the code points again to match draft -08 — [OpenMLS CHANGELOG](https://github.com/openmls/openmls/blob/main/CHANGELOG.md)
- Keyhive plans to move identities from Ed25519 to hybrid ML-DSA-65 + ECDSA P-384, and key agreement from X25519 to hybrid ML-KEM-768 + ECDH P-384, landing "in early 2027". Size and speed cost: signature 64 bytes → ~3.4 KB; signed delegation ~170 bytes → ~9.6 KB; BeeKEM update for 256 members ~2.3 KB → ~30 KB; native signing 11 µs → 707 µs; verifying 28 µs → 551 µs — [Keyhive notebook 09](https://www.inkandswitch.com/keyhive/notebook/09/)
- Marmot (MLS over Nostr) already recommends the hybrid suite 0x0020 for new groups and marks it provisional, but its account identity proofs and transport signatures stay classical — [Marmot security considerations](https://github.com/marmot-protocol/marmot/blob/HEAD/security-considerations.md)
- p2panda-encryption has no post-quantum protection and is exposed to harvest-now-decrypt-later — [docs.rs p2panda-encryption 0.8.3](https://docs.rs/crate/p2panda-encryption/latest)

### Inferences
- Treat algorithm agility as a hard requirement: version every key, signature and group; allow group re-creation under a new suite; do not make a raw 32-byte Ed25519 public key the permanent user ID.
- Plan message and membership-log budgets around ~3.4 KB signatures. That makes per-message signatures expensive, so batch signing matters.
- Hybrid key exchange (ML-KEM + X25519) protects confidentiality if either half holds, so X25519 inside a hybrid is less worrying than Ed25519 as the only identity signature.

### Gaps
- The nature, cost and affected curve sizes of the attack are not public. I could not open the NSA PDF or press release directly (HTTP 403), so the wording above comes from Keyhive, Valsorda and Schneier.
- I found no published Signal, Briar or SimpleX response.

## 1. Group encryption: MLS, its ordering assumption, and the decentralized variants

### Takeaway
MLS is the only standardized, widely implemented group key protocol, but it needs all members to agree on one Commit per epoch, which a serverless network cannot guarantee. Every decentralized variant is research-stage or an expired individual draft; each one pays for tolerance of concurrency with weaker forward secrecy, linear cost, or bespoke fork rules.

### Cited Findings

**How MLS works and why it wants ordering**
- MLS (RFC 9420, July 2023, Proposed Standard) and its architecture document (RFC 9750, April 2025, Informational) are the finished standards — [IETF MLS WG documents](https://datatracker.ietf.org/wg/mls/documents/)
- Members sit in a ratchet tree; a Commit moves the group to a new epoch. The group must agree on one Commit per epoch. Most deployments use a strongly consistent Delivery Service that breaks ties — [RFC 9750](https://www.rfc-editor.org/rfc/rfc9750.html)
- RFC 9750 also allows an *eventually consistent* Delivery Service: clients wait briefly and apply a deterministic tie-breaker, or apply at once and keep the previous state for a while. Any retained fork state must be deleted in time or forward secrecy suffers — [RFC 9750 §5.2.2](https://www.rfc-editor.org/rfc/rfc9750.html)
- MLS also assumes an Authentication Service that binds identities to keys. It can be a PKI, manual fingerprint checking, or key transparency; if compromised it allows impersonation — [RFC 9750 §4](https://www.rfc-editor.org/rfc/rfc9750.html)
- OpenMLS ships two fork-recovery helpers: `readd` (remove and re-add forked members; needs to know who forked) and `reboot` (new group, everyone re-invited). It does not detect forks for you — [OpenMLS book](https://book.openmls.tech/user_manual/fork-resolution.html)

**Status table, late 2026**

| Scheme | What it is | Status and date | Source |
|---|---|---|---|
| MLS RFC 9420 | Tree-based group keys, one Commit per epoch | **Standard**, July 2023 | [IETF](https://datatracker.ietf.org/wg/mls/documents/) |
| OpenMLS | Rust MLS library | Production library; 0.10.0 on 23 Nov 2026 | [CHANGELOG](https://github.com/openmls/openmls/blob/main/CHANGELOG.md) |
| Overview draft (draft-xue-mls-decentralized-00) | Compares DeMLS and DiMLS | Individual, Informational; 26 June 2026; expires 28 Dec 2026 | [IETF](https://datatracker.ietf.org/doc/html/draft-xue-mls-decentralized-00) |
| DeMLS (draft-kohbrok-mls-dmls-03) | MLS + puncturable PRF so forks can be processed; based on FREEK | Individual draft, last revised 20 Oct 2025, **expired and archived** April 2026 | [IETF](https://datatracker.ietf.org/doc/draft-kohbrok-mls-dmls/) |
| DiMLS (draft-xue-distributed-mls-02) | Every member owns a one-sender "Send Group" | Individual draft, last revised 20 Oct 2025, **expired and archived** April 2026 | [IETF](https://datatracker.ietf.org/doc/draft-xue-distributed-mls/) |
| FREEK / Fork-Resilient CGKA | Academic basis of DeMLS (Alwen, Mularczyk, Tselekounis) | Peer reviewed, CRYPTO 2023 | [ePrint 2023/394](https://eprint.iacr.org/2023/394) |
| DCGKA (Weidner, Kleppmann, Hugenroth, Beresford) | Per-member ratchets over pairwise channels | Peer reviewed with proofs, ACM CCS 2021; Java prototype | [CCS'21 PDF](https://www.cl.cam.ac.uk/~arb33/papers/WeidnerEtAl-DecentralisedGroupKeyAgreement-CCS2021.pdf) |
| p2panda-encryption | Rust library following the DCGKA approach | 0.8.3 on 8 Dec 2026; **unaudited**, API unstable | [docs.rs](https://docs.rs/crate/p2panda-encryption/latest) |
| BeeKEM / Keyhive | Concurrent TreeKEM variant + capability graph | Security paper ePrint 2026/1434; crates released monthly (beekem 0.10.0, 1 Dec 2026); **pre-alpha, unaudited** | [Keyhive README](https://github.com/inkandswitch/keyhive), [docs.rs beekem](https://docs.rs/crate/beekem/0.9.0) |
| Matrix decentralised MLS | matrix-dmls library, Element Web proof of concept | Tracker last updated 20 June 2025; not integrated in the Rust crypto crate; specs still in progress | [arewemlsyet.com](https://arewemlsyet.com/) |
| Matrix "Project Tachyon" | Layers all of Matrix over decentralised MLS | Element-funded research, presented 21 Oct 2026 | [Matrix Conference 2026](https://cfp.2026.matrix.org/matrix-conference-2026/talk/7GYBAP/) |
| Marmot | Standard MLS over Nostr relays + deterministic branch selection | Spec actively edited (last commit 20 Dec 2026); MDK library audited March 2026 | [Marmot spec](https://github.com/marmot-protocol/marmot), [audit](https://leastauthority.com/wp-content/uploads/2026/03/Least-Authority-White-Noise-MDK-Final-Audit-Report.pdf) |

**How the decentralized variants differ**
- DeMLS keeps MLS performance, plus about 10 kB of local storage per retained commit and a 32-byte epoch identifier per message. The puncturable PRF stops the same `init_secret` being derived twice, so old state can be kept with less damage to FS — [draft-xue-mls-decentralized-00](https://datatracker.ietf.org/doc/html/draft-xue-mls-decentralized-00)
- DiMLS cannot fork for honest members, because each member alone orders their own group. The cost is linear update overhead — [draft-xue-mls-decentralized-00](https://datatracker.ietf.org/doc/html/draft-xue-mls-decentralized-00). It does not specify adding members after setup or re-admitting removed or offline members, and one offline member can block deletion of old keys — [draft-xue-distributed-mls-02](https://www.ietf.org/archive/id/draft-xue-distributed-mls-02.html)
- Element's MLS specialist compared them at FOSDEM 2026: decentralized MLS is O(log n) per operation but fork management can be expensive, storage is potentially unbounded, and choosing membership across forks is an open question. Distributed MLS is O(n) per operation, loses shared membership and shared group context, but is "more ready to use" — [Hubert Chathi slides](https://www.uhoreg.ca/documents/fosdem-2026/__/dmls_vs_dmls.html)
- DCGKA needs only causal order. It explicitly rules out consensus or majority voting, because a partitioned minority must keep working. A removed user can still send to members who have not yet heard about the removal — [CCS'21 PDF §2](https://www.cl.cam.ac.uk/~arb33/papers/WeidnerEtAl-DecentralisedGroupKeyAgreement-CCS2021.pdf)
- BeeKEM keeps both public keys when two members update the same tree node at once ("conflict keys"). Keyhive rejected Causal TreeKEM because it needs unusual cryptography (BLS-style operations) without a good Rust library, and rejected DCGKA because it is linear and aimed at ~100 members — [Keyhive notebook 02](https://www.inkandswitch.com/keyhive/notebook/02/)
- **Conflicting statements on BeeKEM forward secrecy.** The January 2025 post says BeeKEM alone provides FS ([notebook 02](https://www.inkandswitch.com/keyhive/notebook/02/)). The current README says it does **not**, because members keep old secrets ([beekem README](https://github.com/inkandswitch/keyhive/blob/main/beekem/README.md)), and the July 2026 post agrees, adding that the implementation keeps old secrets indefinitely (κ = ∞) ([notebook 06](https://www.inkandswitch.com/keyhive/notebook/06/)). Use the later statements.
- Notebook 06 says older decentralized schemes (Causal TreeKEM and Weidner et al.) are open to "cross-fork attacks", where compromising one member exposes keys from concurrent updates; retaining more old state to survive partitions makes this worse — [notebook 06](https://www.inkandswitch.com/keyhive/notebook/06/)
- Keyhive's own threat model lists four open code gaps: a revoked member can re-seat a fresh key (G1); an adder can seat a key it holds itself (G2); even a relay can evict readers from the key tree (G3, denial of service); and only the revoker's own replica removes a revoked reader from the tree (G4) — [Keyhive threat model, "Known Gaps"](https://github.com/inkandswitch/keyhive/blob/main/design/threat_model.md)

**Making standard MLS work without a server: the Marmot example**
- Marmot treats Commits as a log and picks one canonical branch deterministically, by effective depth, then witness evidence, then fixed identity and digest tie-breaks. Its constants: at most 5 commits of rewind, 5 past epochs of message decryption, 1 s quiescence, 5 s maximum collection window — [Marmot convergence spec](https://github.com/marmot-protocol/marmot/blob/HEAD/protocol-core/convergence.md)
- It states plainly that "settled" is local, not final, and that agreement is not guaranteed under permanent delivery suppression or loss beyond the retention window — [same](https://github.com/marmot-protocol/marmot/blob/HEAD/protocol-core/convergence.md)
- The March 2026 audit found the shipped library resolved concurrent Commits by arrival order, which could "cause permanent group state divergence". Rated High, now resolved — [Least Authority MDK audit, Issue K](https://leastauthority.com/wp-content/uploads/2026/03/Least-Authority-White-Noise-MDK-Final-Audit-Report.pdf)

**Sender keys (WhatsApp, Signal groups, Megolm)**
- Each member has their own symmetric chain, sent to others over pairwise channels. Concurrent sending is easy and state is O(n). There is no PCS mechanism; recovery happens only after a removal, when every member must generate and distribute a new key. The authors conclude sender keys are not suitable for a PCS-secure messenger — [Balbás, Collins, Gajland (preliminary version)](https://ar5iv.labs.arxiv.org/html/2301.07045); peer-reviewed version at [ASIACRYPT 2023, ePrint 2023/1385](https://eprint.iacr.org/2023/1385)
- Healing a compromise costs O(n²) pairwise messages with sender keys, against O(n) in DCGKA. Matrix's Megolm is a sender-key variant that is "purposely not forward secret" — [CCS'21 PDF §3](https://www.cl.cam.ac.uk/~arb33/papers/WeidnerEtAl-DecentralisedGroupKeyAgreement-CCS2021.pdf)

### Inferences
- **Choice in one table (my synthesis):**

| Option | Works fully partitioned? | FS | PCS | Cost of key change | Maturity | Main thing it cannot do |
|---|---|---|---|---|---|---|
| MLS + one ordering peer per workspace | No; key changes wait for that peer | Yes | Yes | ~log n | Standard | Change membership while the orderer is unreachable |
| MLS + deterministic branch rule (Marmot style) | Partly; losers of a fork are rolled back | Bounded by the retention window | Yes | ~log n | Standard core, bespoke rules, audited once | Handle peers offline longer than the window without a rejoin |
| Sender keys | Yes | Partial | Only on removal | n² | Deployed at huge scale | Heal quietly after device theft |
| DCGKA (p2panda) | Yes | Yes for its message scheme; optional for its data scheme | Yes | n | Proven on paper; unaudited code | Scale far past a few hundred devices |
| BeeKEM (Keyhive) | Yes | **No** | Yes | log n common case, n worst case | Pre-alpha; unaudited; open gaps | Protect old history after a key theft |

- Slack users expect searchable history, so FS over stored messages is mostly given up anyway. PCS on removal is the property that matters for offboarding.
- A sensible path is to hide the scheme behind an interface, ship audited MLS with a deterministic branch rule or an optional ordering peer, and track Keyhive's 1.0 and audit. I would not ship Keyhive in production today, given its own warnings.
- Encrypt per channel, not per workspace, so private channels stay private and key changes stay small.

### Gaps
- I could not open the BeeKEM paper (HTTP 403). The abstract, seen through a search summary only, says it is the first decentralized scheme with logarithmic common-case updates plus security proofs, and that its implementation is "competitive with OpenMLS" — [ePrint 2026/1434](https://eprint.iacr.org/2026/1434).
- I did not find a release status for Causal TreeKEM as a usable library.

## 2. Published scale and performance figures

### Takeaway
MLS has real measurements to 10,000 members. Decentralized schemes have published measurements only to about 128, and none under real P2P network conditions.

### Cited Findings
- **MLS (OpenMLS testbed):** a commit in a 10,000-member group takes about 0.1 s to process; maximum latency was about 0.3 s. Computation grows linearly in practice, not logarithmically, mostly from ratchet-tree handling. The test used a central broker on an ideal network; decentralized delivery was **not** tested — [arXiv 2502.18303](https://arxiv.org/html/2502.18303v2)
- RFC 9750 targets groups up to tens of thousands of clients — [RFC 9750](https://www.rfc-editor.org/rfc/rfc9750.html)
- **DCGKA at 128 members:** create 43.4 kB, update 39.6 kB, add 75.5 kB, remove 39.3 kB total traffic; under 100 ms CPU per client (under 50 ms at 64 members); 139 bytes constant overhead per message. Measured in Java on one machine with simulated networking — [CCS'21 PDF §8](https://www.cl.cam.ac.uk/~arb33/papers/WeidnerEtAl-DecentralisedGroupKeyAgreement-CCS2021.pdf)
- DCGKA's stored state can grow without bound if some member never comes online to acknowledge — [CCS'21 PDF §2.1](https://www.cl.cam.ac.uk/~arb33/papers/WeidnerEtAl-DecentralisedGroupKeyAgreement-CCS2021.pdf)
- **BeeKEM at 256 members:** an update is ~2.3 KB today and ~30 KB with post-quantum hybrids; a hybrid update takes about 8-12 ms natively — [Keyhive notebook 09](https://www.inkandswitch.com/keyhive/notebook/09/)
- Keyhive's *design targets* (not measurements): tens of thousands of documents, millions of readers, thousands of writers, hundreds of admins — [Keyhive notebook 01](https://www.inkandswitch.com/keyhive/notebook/01/)
- **Quiet**, the closest shipping Slack-like P2P app, says "~30-100 members is the limit" today — [Quiet README](https://github.com/TryQuiet/quiet)

### Inferences
- Count devices, not people. A 100-person team with 3 devices each is a 300-leaf group, already beyond DCGKA's published range.
- Until measured, treat ~100 people per workspace as the credible ceiling for a fully P2P release.

### Gaps
- No published benchmark of DeMLS, DiMLS or p2panda-encryption. No published test of any scheme under realistic churn, NAT traversal and partition.

## 3. History: how new members read old messages

### Takeaway
You cannot have both strong forward secrecy and instant history for new members. Real systems either give up forward secrecy (Keyhive), or let an existing member hand over old keys (Matrix), or give no history (plain MLS).

### Cited Findings
- **MLS:** a newly added device gets no history. Applications can add a history mechanism outside MLS, but it may weaken FS and PCS — [RFC 9750 §6.7](https://www.rfc-editor.org/rfc/rfc9750.html)
- **Keyhive "causal encryption":** each encrypted chunk contains the keys of its direct predecessors, so one key opens everything before it. Anyone with access now automatically has all prior history, and the design doc lists forward secrecy as "no" — [Keyhive causal encryption design](https://github.com/inkandswitch/keyhive/blob/main/design/causal_encryption.md)
- Keyhive names forward secrecy an explicit non-goal, because CRDT documents cannot be rebuilt with gaps — [Keyhive threat model](https://github.com/inkandswitch/keyhive/blob/main/design/threat_model.md)
- **Matrix:** encrypted history sharing (MSC4268) entered the spec in v1.19 on 8 July 2026, replacing an earlier proposal with stricter rules on which devices may receive keys and a bulk key format — [Matrix v1.19](https://matrix.org/blog/2026/07/08/matrix-v1.19-release/)
- Element shipped it on 13 May 2026. It is a per-room admin setting, **off by default** for new encrypted rooms. The inviting member's client supplies the keys, so people who join on their own through a Space get no history — [Element blog](https://element.io/blog/seamless-encrypted-history-sharing-arrives-in-element)
- **p2panda** offers both: "Data Encryption" (one shared key, rotated on removal; late joiners can read older content; FS only if the app deletes old keys) and "Message Encryption" (per-message ratchet with FS) — [docs.rs p2panda-encryption](https://docs.rs/crate/p2panda-encryption/latest)
- **Marmot** keeps only 5 past epochs decryptable and says longer offline history needs a separate mechanism — [Marmot security considerations](https://github.com/marmot-protocol/marmot/blob/HEAD/security-considerations.md)

### Inferences
- Make history a per-channel policy shown in the UI: "new members see everything" (default for public channels), "from join date" (default for private channels), and "disappearing" (keys deleted on a schedule).
- Separate transport keys (forward secret) from archive keys (rotated per epoch, wrapped for current members). Then FS holds on the wire while history stays readable, and the trade-off is honest: a stolen device exposes every archive that device could read.

### Gaps
- No study found measuring how often serverless history hand-over fails because no key-holding member is online.

## 4. Identity: device keys, linking, recovery, verification

### Takeaway
The proven pattern is one key per device, tied together by a signed append-only log. Without a server, losing every device and every backup means losing the identity, and studies show people are bad at manual key checks.

### Cited Findings

**Models**
- **Keybase per-user keys:** each device has its own key. A per-user seed is encrypted to each device; revoking a device creates a new generation, encrypted to the remaining devices and recorded in the user's signature chain. Adding a device needs no rotation — [Keybase book](https://book.keybase.io/docs/teams/puk). Keybase still relied on a server to store and serve these boxes (same source, inferred from the design).
- Paper keys are Keybase's backup for losing all devices — [Keybase book](https://book.keybase.io/account). Users who lose all keys must reset and start over; Keybase itself calls resets dangerous — [Keybase new key model](https://keybase.io/blog/keybase-new-key-model) (search summary only)
- **local-first-web/auth:** signature chain with roles, device keys, key rotation and Seitan-style single-use invites. **Its final release, v7.0.0 on 8 October 2026, marked it "no longer maintained", and the repository is archived** — [GitHub](https://github.com/local-first-web/auth)
- **Keyhive:** keys are the only principals. A person is a group of device keys behind a proxy identity ([notebook 01](https://www.inkandswitch.com/keyhive/notebook/01/)). Binding keys to people, key recovery and key storage are explicit non-goals ([threat model](https://github.com/inkandswitch/keyhive/blob/main/design/threat_model.md))
- **UCAN:** spec still being edited (last commit 22 Oct 2026) — [ucan-wg/spec](https://github.com/ucan-wg/spec). The separate revocation spec is at v1.0.0-rc.1, last changed July 2025 — [ucan-wg/revocation](https://github.com/ucan-wg/revocation)
- **DIDs:** W3C DID v1.1 is a Candidate Recommendation Snapshot of 5 March 2026, not expected to advance before 5 April 2026 — [W3C](https://www.w3.org/TR/2026/CR-did-1.1-20260305). I found no confirmation that it has become a Recommendation.
- **Quiet** added linking of a user's own devices only in 11.0.0 (18 Sept 2026), with no migration from 10.x — [Quiet CHANGELOG](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)

**Usability and failure rates**
- 21 of 28 participants failed to compare keys correctly in Signal, and most believed they had succeeded — [EuroUSEC 2016](https://www.ndss-symposium.org/wp-content/uploads/2018/03/09-when-signal-hits-the-fan-on-the-usability-and-security-of-state-of-the-art-secure-mobile-messaging.pdf). Small sample, and the Signal interface has changed since.
- With 162 participants, people wrongly accepted near-matching fake fingerprints **13.2%** of the time at 20 digits, **30.9%** at 40 digits and **43.5%** at 60 digits, the length Signal and WhatsApp use. The fakes differed in only one 5-digit chunk, so this is a worst case — [Turner et al., ARES 2023](https://eprints.whiterose.ac.uk/200111/8/The_Effect_of_Length_on_Key_Fingerprint_Verification_Security_and_Usability_Accepted_Manuscript.pdf)
- Recovery codes for an encrypted email service (281 survey responses, 197 Reddit support requests): most people saved the code, but problems included lost codes, codes that did not work, and the belief that support could restore data — [USENIX Security 2024](https://www.usenix.org/conference/usenixsecurity24/presentation/h%c3%b6ltervennhoff)
- Briar's 2023 audit flagged that contacts added remotely, not by QR code, cannot verify each other's keys — [Radically Open Security, Briar audit](https://opentech.fund/wp-content/uploads/2024/06/report_briar-android.pdf)

### Inferences
- Avoid digit comparison. Use QR scans in person, and single-use invite secrets that bind the new member's key to the inviter, so verification is a side effect of joining.
- Recovery options without a server: (1) a second linked device, (2) a printed recovery key, (3) admin re-admission: the team vouches for a *new* key and hands back channel history. Option 3 suits companies best because the team already knows the person. It also means any admin can take over a name, so show key changes loudly to the channel.
- Require at least two of these at sign-up; a single device with no backup is the default way to lose an account.
- Use a stable random user ID that points to a changeable key set, so keys can rotate and move to post-quantum algorithms.

### Gaps
- No published key-loss or recovery failure rate for Element/Matrix, Briar, Quiet or Keet. No published figure for how often teams actually complete verification.

## 5. Permissions when peers are offline and changes conflict

### Takeaway
All peers can be made to reach the *same* answer without a server, but no rule makes that answer *fair*, and no peer can ever know it is final. Systems pick one of three rules for admins who remove each other: the senior wins, both go, or the creator always wins.

### Cited Findings

| System | Two admins remove each other at once | Other concurrent actions by a removed admin | Source |
|---|---|---|---|
| local-first-web/auth | **Seniority:** the least senior member's actions are dropped | Dropped, along with everything depending on them | [membershipResolver.ts](https://github.com/local-first-web/auth/blob/main/packages/auth/src/team/membershipResolver.ts) |
| p2panda-auth 0.8.3 | **Both removed** ("strong removal"); the rule can be replaced | Invalidated, along with everything depending on them | [docs.rs](https://docs.rs/p2panda-auth/latest/p2panda_auth/) |
| Keyhive (Keyline) | **Both removals stand**, permanently; a parent role repairs it | A revocation signed by a removed admin still counts | [threat model T4](https://github.com/inkandswitch/keyhive/blob/main/design/threat_model.md), [Keyline design](https://github.com/inkandswitch/keyhive/blob/main/design/keyline/README.md) |
| Matrix room v12 | **Creator has effectively infinite power** and can fix it | Changes can be rolled back when a concurrent ban wins | [Project Hydra](https://matrix.org/blog/2025/08/project-hydra-improving-state-res/) |
| Marmot | One MLS branch wins; the losing Commit is discarded | Admin list may never be empty | [admin policy](https://github.com/marmot-protocol/marmot/blob/HEAD/app-components/admin-policy-v1.md) |

- Keyhive warns that if all top-level admins revoke each other, the workspace is "permanently bricked": data stays, but no new permission can ever be granted. Its mitigation is a minimal root role, ideally a single owner with a safely stored key — [Keyline design](https://github.com/inkandswitch/keyhive/blob/main/design/keyline/README.md)
- It also shows that removing an admin is incomplete until the role above is rotated, because a removed admin can keep signing revocations that others must accept — [Keyline edge cases, Findings 5-6](https://github.com/inkandswitch/keyhive/blob/main/design/keyline/edge-cases.md)
- **Back-dating is unsolvable without a trusted clock.** Keyhive cannot tell a genuinely late message from one a removed member back-dated; it records the content seen at removal so later edits can be rejected — [threat model T5](https://github.com/inkandswitch/keyhive/blob/main/design/threat_model.md)
- "Offline and adversarial are indistinguishable": an admin who has not acted looks the same whether offline or colluding — [Keyline edge cases, Finding 7](https://github.com/inkandswitch/keyhive/blob/main/design/keyline/edge-cases.md)
- Peers can never know they hold the full state, so every authorization decision stays tentative — [robin.town, Aug 2024](https://robin.town/blog/distributed-access-control)
- **Matrix's experience:** "state resets", where old membership or permissions reappeared without a valid event, led to State Resolution v2.1 and room version 12 (August 2025). The team says the fix covers the most common cases, not all, and is still exploring "finality" to stop back-dating — [Project Hydra](https://matrix.org/blog/2025/08/project-hydra-improving-state-res/). Tracked as [CVE-2025-49090](https://nvd.nist.gov/vuln/detail/cve-2025-49090)
- Access levels: Keyhive has Relay, Read, Edit, Admin ([notebook 07](https://www.inkandswitch.com/keyhive/notebook/07/)); p2panda has Pull, Read, Write, Manage ([docs.rs](https://docs.rs/p2panda-auth/latest/p2panda_auth/)). The lowest level lets an always-on helper store data it cannot read.
- **Invites:** local-first-web/auth uses single-use invite keys; the invitee proves knowledge without revealing the key, and any member can admit them — [GitHub](https://github.com/local-first-web/auth). Quiet found observers could *replay* an invite proof, and now requires a signature over a single-use challenge — [Quiet CHANGELOG 9.0.0](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)

### Inferences
- Recommended model: one **owner** role above admins (key kept offline or split between founders); admins cannot remove owners; mutual admin removal suspends both until an owner decides. That avoids rewarding whoever strikes first and avoids bricking the workspace.
- Guests: give them keys only for named channels. Role checks alone are not enough, because peers that hold a channel key can read it whatever the role says.
- Read access is enforced by keys; write access is enforced by each peer refusing invalid messages. "Admin-only posting" is therefore a rule honest clients apply, not something cryptography prevents.
- Show pending state in the UI ("removed; 3 of 14 devices have not confirmed").
- "Single use" cannot be guaranteed offline: two partitioned admins can each accept the same invite. Detect it on merge.

### Gaps
- No data found on how often concurrent admin conflicts happen in real teams.

## 6. Deletion, revocation, GDPR and offboarding

### Takeaway
Removal protects *future* messages only. "Delete" is a request that honest, online peers carry out. European regulators have said technical impossibility is not a defence, so erasure must be designed in from the start.

### Cited Findings
- A revoked Keyhive member keeps every key and plaintext they saw; the next key update after removal is unreadable to them — [threat model A2](https://github.com/inkandswitch/keyhive/blob/main/design/threat_model.md)
- In DCGKA, a removed member can keep sending to peers who have not yet received the removal, though confidentiality still holds — [CCS'21 PDF §2.1](https://www.cl.cam.ac.uk/~arb33/papers/WeidnerEtAl-DecentralisedGroupKeyAgreement-CCS2021.pdf)
- Marmot: removal "does not erase those copies", and copies in backups or on hostile peers are outside a client's control — [Marmot security considerations](https://github.com/marmot-protocol/marmot/blob/HEAD/security-considerations.md)
- Quiet's threat model shows a message as deleted only after *every* member's client reports it, because offline members cannot be told; members can still keep copies — [Quiet threat model](https://github.com/TryQuiet/quiet/wiki/Threat-Model)
- **EDPB Guidelines 02/2025 v2.0, adopted 7 July 2026** (about blockchain, but §4.1 likens it to peer-to-peer networks as a neutral technology) — [EDPB PDF](https://www.edpb.europa.eu/system/files/2026-07/edpb_guidelines_202502_blockchain_v2_en.pdf):
  - "technical impossibility cannot be invoked to justify non-compliance" (para 50)
  - Encrypted personal data is still personal data. Deleting the key makes data unintelligible only until the algorithm is broken, or not at all if the key has already leaked (para 51)
  - Erasure must be complied with by design; personal data should be capable of being rendered anonymous on request (paras 102-103)
  - Clear, encrypted or hashed personal data should be kept off the immutable chain (para 104)
  - Nodes may be controllers or joint controllers if they decisively influence purposes and means; the EDPB encourages forming a legal entity that acts as controller (paras 43-44)
- CNIL's earlier guidance accepted that making data almost inaccessible, for example by destroying a key, may approach erasure — [CNIL](https://www.cnil.fr/en/node/1277) (search summary only)
- The UK ICO opened a consultation on draft distributed-ledger guidance on 28 August 2025; I found no final version — [Hunton summary](https://www.hunton.com/privacy-and-information-security-law/uk-ico-launches-consultation-on-distributed-ledger-technologies-guidance)

### Inferences

| Action | Can guarantee | Cannot guarantee |
|---|---|---|
| Remove a member | No access to messages sent under the new key | That they lose anything already synced, or that offline peers stop talking to them at once |
| Delete a message | A signed deletion that honest clients apply when they sync | Erasure from modified clients, screenshots, backups or peers that never return |
| Destroy a key (crypto-shredding) | Unreadable stored ciphertext, if *every* holder deletes the key | Anything if one member kept the key |
| Remote wipe | Works if the official app is online and unmodified | Works on an offline or hostile device |

- Keep message bodies **outside** the immutable signed log: put a hash or reference in the log and the body in a deletable, separately keyed store. This follows the EDPB off-chain advice, though the EDPB says a hash can itself be personal data, so use salted or keyed hashes.
- For a workplace the employer is the likely controller, which makes erasure more workable than on a public chain: one accountable party, known devices. This is my reading, not legal advice.
- Offboarding checklist: remove the member, rotate every channel key they held, revoke all their devices, rotate shared credentials posted in chat, and rely on device management for wiping company hardware.

### Gaps
- No regulator guidance found that addresses P2P *messaging* specifically. The EDPB text is written for blockchains; applying it here is by analogy.

## 7. Metadata: what leaks and what helps

### Takeaway
Encryption hides content, not relationships. Direct P2P reveals IP addresses to teammates, public DHTs reveal them to strangers, and any helper that enforces access must see who is in the group.

### Cited Findings
- **DHTs:** monitoring BitTorrent's DHT for 16 days in 2010 captured 1.5 million torrents and 7.9 million IP addresses — [USENIX WOOT 2010](https://usenix.org/legacy/event/woot10/tech/full_papers/Wolchok.pdf). A passive monitor on IPFS collected data requests from many nodes and could be abused to surveil users — [arXiv 2104.09202](https://arxiv.org/abs/2104.09202) (both from search summaries)
- **Keyhive relays** see document IDs, the membership graph, operation counts, coarse sizes and timing. Relays must see membership to check access. Sizes are padded; timing and traffic analysis are left to the transport — [threat model T8](https://github.com/inkandswitch/keyhive/blob/main/design/threat_model.md)
- **p2panda** sends group control messages unencrypted, so observers can see who is in a group; encrypting them is planned — [docs.rs](https://docs.rs/crate/p2panda-encryption/latest)
- **MLS** can encrypt handshake messages, which hides membership from intermediaries, but headers still show group ID, epoch and message type — [RFC 9750 §8.1](https://www.rfc-editor.org/rfc/rfc9750.html)
- DCGKA's authors note that MLS-style membership hiding does not carry over directly to a decentralized setting — [CCS'21 PDF §2.1](https://www.cl.cam.ac.uk/~arb33/papers/WeidnerEtAl-DecentralisedGroupKeyAgreement-CCS2021.pdf)
- Marmot's reviewers warned that relay operators can link a user's temporary identities by IP address — [Least Authority, Nov 2025](https://leastauthority.com/white-noise-marmot-protocol-review-summary-report/)
- **Tor:** Quiet connects only to community members over Tor onion services — [Quiet README](https://github.com/TryQuiet/quiet). Its threat model still concedes that a removed member can learn when others are online — [Quiet threat model](https://github.com/TryQuiet/quiet/wiki/Threat-Model)
- **Matrix's Project Tachyon** aims to hide rooms from the server entirely by putting everything inside decentralised MLS. Research only — [Matrix Conference 2026](https://cfp.2026.matrix.org/matrix-conference-2026/talk/7GYBAP/)

### Inferences
- For a work chat, teammates seeing each other's IP addresses may be acceptable, but home IPs reveal rough location. Offer "relay only" and "Tor" modes and say what each hides.
- Do not publish stable user IDs or workspace names to a public DHT. Use rotating rendezvous keys derived from a workspace secret; members removed from the workspace must not be able to derive later ones.
- Tor adds delay and makes voice or video impractical; make it an option, not the default.

### Gaps
- No measured latency or battery figures for Tor-based team chat were collected. IP exposure in Keet/Hyperswarm is not documented in any source I found.

## 8. Audits and published vulnerabilities in comparable systems

### Takeaway
Most serious findings are not broken ciphers. They are missing checks on **who is allowed to change membership**, which is the hardest part of a serverless design.

### Cited Findings

| System | Finding | Date | Source |
|---|---|---|---|
| **Matrix / Megolm** | Practically exploitable flaws that together broke confidentiality and authentication against a malicious server; causes included insecure design, protocol confusion and implementation bugs | ePrint April 2023 | [ePrint 2023/485](https://eprint.iacr.org/2023/485.pdf) |
| **Matrix / Megolm** | First formal analysis of the core protocol | IEEE S&P 2024 | [ePrint 2023/1300](https://eprint.iacr.org/2023/1300.pdf) |
| **Matrix vodozemac** | Olm accepted all-zero X25519 results. Matrix confirmed the missing check, disputed the impact, and promised a fix. It also acknowledged 64-bit MAC tags as a trade-off | 17-21 Feb 2026 | [matrix.org](https://matrix.org/blog/2026/02/analysis-of-reported-issues-in-vodozemac/) |
| **Matrix state resolution** | CVE-2025-49090 (state resets), fixed in room version 12 | Aug 2025 | [NVD](https://nvd.nist.gov/vuln/detail/cve-2025-49090) |
| **Quiet** | **Not audited.** 9.0.0 fixed self-found flaws: membership-log entries were *not signed*, so any member could make themselves admin or remove the founder; the storage service could add itself as a member and read everything; invite proofs could be replayed; members could register devices on others' accounts | Before 18 Sept 2026 (9.0.3) | [CHANGELOG 9.0.0](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md), [README](https://github.com/TryQuiet/quiet) |
| **Marmot MDK** (MLS over Nostr) | 40+ issues. Five are rated Critical in the issue write-ups (A, B, C, D, F), including missing admin checks on Commits and member impersonation; all five are resolved. One High issue remains unresolved by the team's choice (X, reusable "last resort" key packages) | 20 March 2026 | [Least Authority](https://leastauthority.com/wp-content/uploads/2026/03/Least-Authority-White-Noise-MDK-Final-Audit-Report.pdf) |
| **OpenMLS** | GHSA-8x3w-qj7j-gqhf: truncated or empty authentication tags accepted; fixed in 0.7.2 / 0.8.0. Three further advisories fixed in 0.10.0 | Feb and Nov 2026 | [CHANGELOG](https://github.com/openmls/openmls/blob/main/CHANGELOG.md) |
| **Briar** | ETH Zürich: remote app crash, duplicate signed messages, weak handshake (not exploitable over Tor); fixed by 1.5.3 | May 2023 | [Briar](https://briarproject.org/news/2023-three-security-issues-found-and-fixed/) |
| **Briar** | Audit: 1 Moderate, 5 Low | Sept-Oct 2023 | [Radically Open Security](https://opentech.fund/wp-content/uploads/2024/06/report_briar-android.pdf) |
| **SimpleX** | Trail of Bits: 2 medium and 2 low issues (2022); protocol design review with no critical issues reported (July 2024) | 2022, 2024 | [Trail of Bits](https://trailofbits.com/library/simplex-chat/), [Privacy Guides](https://discuss.privacyguides.net/t/simplex-network-security-review-of-protocols-design-by-trail-of-bits/21512) |
| **Keet** | No Keet-specific audit or protocol paper found. Holepunch's *Bare runtime* had a pentest with mostly medium-severity issues | July 2026 | [Secfault report](https://bare.pears.com/SecfaultSecurity_Report_Holepunch_Bare_Pentest_v1.0.pdf) |
| **Keyhive** | No audit. Red team and academic review planned with the post-quantum work | Dec 2026 | [notebook 09](https://www.inkandswitch.com/keyhive/notebook/09/) |
| **p2panda-encryption** | "has not yet received a security audit" | Dec 2026 | [docs.rs](https://docs.rs/crate/p2panda-encryption/latest) |

- **Quiet moved away from pure P2P.** It added a Quiet Storage Service (QSS) that stores and relays messages (6.x), then enabled it in production (8.0.0) — [Quiet CHANGELOG](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md)
- **Quiet's README is out of date.** It lists private channels and multi-device as missing, while the changelog shows private channels by 8.0.0 and device linking in 11.0.0. The 9.0.0 notes refer to member removal as something still to ship ("once removal ships"), and I found no later entry adding it through 11.1.0 — [CHANGELOG](https://github.com/TryQuiet/quiet/blob/develop/CHANGELOG.md), [README](https://github.com/TryQuiet/quiet)

### Inferences
- Budget an external audit for the membership and invite code first, before the cipher layer.
- Test rules to adopt from these bugs: every membership change is signed by a device key and checked against the member's role *in the encrypted group state*, not in a cached copy; helper nodes hold an identity type that can never be a member; invite proofs are bound to a fresh challenge and the joining device's key.
- Quiet's path suggests an always-on encrypted helper is hard to avoid if messages must arrive while teammates are offline. Design it as an untrusted, self-hostable peer from day one.

### Gaps
- SimpleX said an implementation assessment was planned for early 2025; I found no published result.
- The Megolm papers and the Bare pentest were read through search summaries, not in full.

## 9. What is proven versus research-stage (summary for the architect)

### Takeaway
Only MLS, sender keys and per-device keys with signature chains are proven in deployment. Everything that makes them fully serverless is still research or unaudited.

### Cited Findings
- **Standardized:** MLS (RFC 9420), MLS architecture (RFC 9750) — [IETF](https://datatracker.ietf.org/wg/mls/documents/)
- **Specified and shipping:** Matrix history sharing in spec v1.19 — [matrix.org](https://matrix.org/blog/2026/07/08/matrix-v1.19-release/)
- **Peer reviewed, not productised:** FREEK — [ePrint 2023/394](https://eprint.iacr.org/2023/394); DCGKA — [CCS'21](https://www.cl.cam.ac.uk/~arb33/papers/WeidnerEtAl-DecentralisedGroupKeyAgreement-CCS2021.pdf)
- **Expired drafts:** [DeMLS](https://datatracker.ietf.org/doc/draft-kohbrok-mls-dmls/), [DiMLS](https://datatracker.ietf.org/doc/draft-xue-distributed-mls/)
- **Pre-production, unaudited:** [Keyhive](https://github.com/inkandswitch/keyhive), [p2panda-encryption](https://docs.rs/crate/p2panda-encryption/latest)
- **Do not adopt:** [local-first-web/auth](https://github.com/local-first-web/auth), unmaintained since 8 Oct 2026 (its conflict rules are still a useful reference)

### Inferences
- A defensible first release: OpenMLS per channel; deterministic branch selection with a bounded rewind window; an optional self-hosted, blind helper peer that stores ciphertext and proposes commit order; a signed membership log with an owner role above admins; per-device keys; QR or single-use-secret invites; per-channel history policy; message bodies outside the signed log; and post-quantum hybrid suites behind a version field.
- Promises the product should **not** make: that deletion is complete, that a removed person loses what they already have, that membership is final at any moment, or that nobody can see who talks to whom.

### Gaps
- No existing product combines all of these at Slack scale, so integration risk is unmeasured.
