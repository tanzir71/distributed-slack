# User experience of peer-to-peer and local-first collaboration software (as of December 2026)

Reading guide:
- **[UI text]** = wording read directly from the product's published source strings or its own help page. Source strings show what the app *can* display; I did not run the apps.
- **[search summary]** = seen only in a search-result summary, not opened. Treat as weaker.
- Everything under "Inferences" is my synthesis or suggested copy, not something a source said.

## 1. Sync and delivery status: how do apps show "saved here", "reached some", "reached everyone", "peer offline"?

### Takeaway
Existing products mostly show delivery per message with 3–4 ticks (clock → one tick → two ticks) and per peer with online/last-seen. I found no serverless team chat with a clear "reached 4 of 7 teammates" state. The recurring failures are unexplained icons, "running" confused with "connected", two contradictory statuses for one fact, and no indication that a relay is holding the message.

### Cited Findings

**Message-level status**
- Briar uses three icons on outgoing messages, in this order of precedence: `message_delivered` if the contact has acknowledged it, `message_sent` if transmitted, otherwise `message_stored`. The "stored" icon is drawn as a clock face. So Briar's first state means "only on this device". — [Briar source, OutItemViewHolder](https://raw.githubusercontent.com/briar/briar/master/briar-android/src/main/java/org/briarproject/briar/android/conversation/OutItemViewHolder.java); [message_stored icon](https://raw.githubusercontent.com/briar/briar/master/briar-android/src/main/res/drawable/message_stored.xml)
- Briar's own tracker has an issue titled "Explain what the clock icon means" (#1208) and one titled "Tester didn't know whether message had been uploaded to Mailbox" (#2399). In the second, the tester only knew the message had arrived when ticks appeared after the contact came back online. [search summary; the tracker returned 403] — [Issue 1208](https://code.briarproject.org/briar/briar/-/issues/1208), [Issue 2399](https://code.briarproject.org/briar/briar/-/issues/2399)
- A 2015 expert review of Briar (heuristic evaluation, at least two evaluators per review, not user testing) found: no clear sign a message was delivered; status icons did not separate "Briar is running" from "Briar is connected"; reviewers could not tell which path (Bluetooth, Wi-Fi, Tor) was in use; no new-message indicator on the main screen. — [Superbloom/Simply Secure, Sept 2015](https://superbloom.design/learning/blog/briar-expert-review)
- Signal's four states are defined as: Sending; Sent = "sent to the Signal service"; Delivered = delivered to the recipient's device; Read (only if both sides enable receipts). Note that "Sent" is defined by reaching a *server*, a state a serverless app does not have. — [Signal Support](https://support.signal.org/hc/en-us/articles/360007320751-How-do-I-know-if-my-message-was-delivered-or-read)
- WhatsApp: clock = not yet sent, grey double tick = delivered to the recipient's phone *or any linked device*, blue = read; a Message Info screen lists per-message delivered/read times. [search summary] — [WhatsApp Help](https://faq.whatsapp.com/665923838265756/?cms_platform=web)
- Keet (P2P): while sending, a shimmer moves across the message box. After 15 seconds it stops, keeps the typed text, and shows **"Failed to send message. Try re-send."** [UI text] — [Keet, Messaging on Keet](https://support.keet.io/file-sharing-and-messages/messaging-on-keet/). Another Keet page instead says messages you send offline "will be delivered once you're back online". The two pages do not reconcile when a message queues and when it fails. — [Keet, Other Issues](https://support.keet.io/technical-support-and-troubleshooting/other-issues)
- Element (Matrix) strings: "Sending your message…", "Your message was sent". [UI text] — [Element Web strings](https://raw.githubusercontent.com/element-hq/element-web/develop/apps/web/src/i18n/strings/en_EN.json)

**Peer- and network-level status**
- Briar shows contacts as "Online"/"Offline", shared forums as **"Shared with %1$d (%2$d online)"**, and pending contacts as "Waiting for contact to come online…". [UI text] — [Briar strings](https://raw.githubusercontent.com/briar/briar/master/briar-android/src/main/res/values/strings.xml)
- Syncthing's vocabulary: "Up to Date", "Syncing", "Out of Sync", "Out of Sync Items", "Disconnected", "Disconnected (Inactive)", "Disconnected (Unused)", "Last seen". [UI text] — [Syncthing strings](https://raw.githubusercontent.com/syncthing/syncthing/main/gui/default/assets/lang/lang-en.json)
- Syncthing's forum has many threads where one screen says "Up to Date" and another says "Out of Sync" for the same data. Helpers have to ask whether the user is reading the folder panel (left) or remote-device panel (right). Causes named include ignored files, send-only folders, and devices that simply have not connected yet. [search summary, multiple threads] — [Thread 23541](https://forum.syncthing.net/t/the-remote-device-shows-up-to-date-but-the-folder-displays-out-of-sync/23541), [Thread 21517](https://forum.syncthing.net/t/out-of-sync-on-one-device-up-to-date-on-the-other/21517), [Thread 2504](https://forum.syncthing.net/t/status-vs-out-of-sync/2504)
- Obsidian Sync uses four icon states: Synced (usually green), Syncing (purple), Paused (purple), Disconnected (red), plus an activity log with lines such as "Fully synced", "Connected to server. Detecting changes..." and "Merging conflicted file". — [Obsidian Help](https://obsidian.md/help/sync/messages). Paused and Syncing share a colour. One user reported the icon stuck on "syncing" while its tooltip said "fully synced" [search summary] — [Obsidian forum](https://forum.obsidian.md/t/status-bar-sync-icon-stuck-on-syncing-state/93401)
- Figma offline: a toolbar icon with a tooltip; a blue banner in the file browser with "Tap to review"; an "unsynced changes" icon on each affected file; a sync modal with "Open to sync" and "Later"; and a logout guard titled "Sync your offline changes" with "Discard & Log out", "Cancel", "Show changes before logging out". Offline changes last up to 30 days (7 on Safari) and exist only in that browser. — [Figma Help](https://help.figma.com/hc/en-us/articles/360040328553)
- Linear: syncs automatically, and its docs warn that heavy offline editing can overwrite teammates' changes. A mirror of the docs mentions a counter of changes waiting to be sent. [search summary; the page returned 404 when opened] — [Linear docs](https://linear.app/docs/offline-mode)
- Quiet has open bugs on this exact area: "Messages that are greyed out, after restart lose their style, but don't appear to be sent" (#2473), "Sent message status not updated on desktop UI" (#1325), and messages taking 6 and ~20 minutes to arrive after a network switch while the app showed no sign of a problem (#1634, July 2023). — [#2473](https://github.com/TryQuiet/quiet/issues/2473), [#1325](https://github.com/TryQuiet/quiet/issues/1325), [#1634](https://github.com/TryQuiet/quiet/issues/1634)

**What the research says**
- Ink & Switch (2019) used its prototypes daily with a five-person team plus about ten external users. They found offline work "splendid", but reported that P2P systems are never cleanly online or offline, which makes data movement hard to reason about, and that users seeing different versions depending on last sync can be confusing. — [Local-first software](https://www.inkandswitch.com/essay/local-first/)
- Decent Patterns, "Network Health Indicator": let people see which devices hold their data so they know when "they can turn off their computer". Offer basic and advanced views. It warns that a device's own record is incomplete: Bob syncs to Sally, Sally later syncs to John, and Bob does not know John has it unless Sally tells him, so acknowledgements must be gossiped. Some protocols cannot acknowledge replication at all. — [Decent Patterns](https://raw.githubusercontent.com/decentpatterns/library/HEAD/content/patterns/network-health-indicator.md)
- Decent Patterns, "Age Indicator": show or fade by age (for example, when a peer was last seen), but always say *what* has aged, since "last seen" and "last updated" get confused. — [Decent Patterns](https://raw.githubusercontent.com/decentpatterns/library/HEAD/content/patterns/age-indicator.md)
- Google's web.dev guidance: avoid jargon; the word "offline" alone often does not say what the app is doing; do not signal offline with grey alone; combine words, icons and colour. Its sample copy: "You seem to have a bad network connection. Not to worry! Messages will be sent when the network is restored." — [web.dev, 2016](https://web.dev/articles/offline-ux-design-guidelines)
- Google Open Health Stack guidance: reassure that work continues; do not describe retry timing; do not style offline as an error; use a progress bar, not a spinner; show timestamps only where they matter; provide "Sync now" with last-sync history. — [Google, updated July 2024](https://developers.google.com/open-health-stack/design/offline-sync-guideline)

### Inferences
- Suggested four message states for a team channel, each true without a server:
  1. **Clock, "Saved on this device"**: nobody else has it yet.
  2. **Half-filled ring, "Reached 3 of 7"**: at least one teammate or always-on device holds a copy, so it is safe to close the laptop.
  3. **Full ring, "Reached everyone"**: every current member's device acknowledged it.
  4. **Needs attention**: only for real failures (file too large, removed from channel), never for "nobody is online".
- Avoid a bare "Sent". Users will read it with Signal/WhatsApp meaning, where it implies a server has it.
- State 2 should name the safety fact, not the network fact. "Safe to close" answers the question people have. A relay holding an encrypted copy should count here and be named ("Held by Studio Mac mini"), which addresses the Briar Mailbox confusion.
- Show rings only on your own latest messages and on tap; put per-person detail in a "Who has this" sheet (name, device, time).
- Use one app-wide status in one place. Syncthing's two-panel contradiction is the pattern to avoid. Suggested strings: "Up to date with 5 teammates", "Catching up from Maya, 214 messages", "No teammates online. You can keep writing.", "You're offline. You can keep writing."
- "Reached N" is a lower bound because acknowledgements travel by gossip. Copy should be "Reached at least 3" in the detail sheet, or simply update late.
- Guard quit/logout/uninstall when messages exist only on this device, as Figma does: "2 messages haven't reached anyone yet."

### Gaps
- No controlled usability study was found that compares sync-status designs in local-first or P2P apps. The evidence is expert review, issue trackers and vendor docs.
- Linear's current offline indicator text could not be verified.
- No evidence was found on whether users understand partial group delivery ("reached 3 of 7").

## 2. Late and out-of-order messages

### Takeaway
There are two approaches: put a late message at its original send time (Keet), which keeps the conversation logical but lets people miss it; or put it where it arrived with a label (Element). Element's "Originally sent …" separator is the clearest shipped treatment found.

### Cited Findings
- Keet inserts at send time. Its help answer to "Why does a message appear later but have an earlier timestamp?" says it appears "with the time it was sent, not the time it was delivered". That this needs a help entry suggests people ask. — [Keet](https://support.keet.io/file-sharing-and-messages/messaging-on-keet/)
- Element Web merged a "timeline separator for late event groups" in October 2023. The string is **"Originally sent %(dateTime)s"**. [UI text] — [PR 11739, merged 16 Oct 2023](https://github.com/matrix-org/matrix-react-sdk/pull/11739); [Element strings](https://raw.githubusercontent.com/element-hq/element-web/develop/apps/web/src/i18n/strings/en_EN.json)
- Element also showed the late arrival in the timestamp tooltip. — [PR 11733, merged 14 Oct 2023](https://github.com/matrix-org/matrix-react-sdk/pull/11733). Days later the team changed the wording from "Recovered" to "Received", because "Recovered" implied messages had been lost. — [Issue 26384, 17 Oct 2023](https://github.com/element-hq/element-web/issues/26384)
- Andy Balaam, writing on Matrix ordering (Dec 2024), explains the failure mode: placing late messages by logical order puts them "high up the timeline" although the user never read them. Two clients logged in as the same person can show different orders. He argues for arrival order kept consistent across a user's clients, a marker for gaps such as "<some messages missing here>", and concedes different servers will always show different orders. — [Message order in Matrix](https://artificialworlds.net/blog/2024/12/04/message-order-in-matrix)
- He also notes that read receipts mean "read up to here", which breaks when order is not agreed. — [same post](https://artificialworlds.net/blog/2024/12/04/message-order-in-matrix)
- User complaints exist across clients: Quiet, "Messages sometimes appear above more recently sent messages" (Oct 2022, still open). The reporter's stated expectation: a message I send should display *after* anything I have already seen. — [Quiet #958](https://github.com/TryQuiet/quiet/issues/958). Fractal (Matrix): "Messages are out of order". [search summary] — [Fractal #338](https://gitlab.gnome.org/GNOME/fractal/issues/338)
- Briar arranges private groups and forums as threads, with replies nested under a parent. — [Briar manual](https://briarproject.org/manual/)
- Briar warns when context changed while composing, for example that disappearing messages were enabled "since you started composing your message". [UI text] — [Briar strings](https://raw.githubusercontent.com/briar/briar/master/briar-android/src/main/res/values/strings.xml)
- Element has a string for history that cannot be shown: "You can't see earlier messages". [UI text] — [Element strings](https://raw.githubusercontent.com/element-hq/element-web/develop/apps/web/src/i18n/strings/en_EN.json)

### Inferences
- Recommended hybrid for a team chat:
  - Never insert silently above the reader's position. Deliver late messages in a group at the arrival point: "3 messages from Tomás, written 9:14–9:40 while offline".
  - Offer "Show in original place" to jump to the logical position, where a thin marker stays.
  - Treat late messages as unread regardless of their timestamp, and scope unread by "have I seen this item", not "have I read up to this time".
  - If the late message replies to something, quote its parent, so it makes sense away from its context. Threads reduce the problem.
- The rule from Quiet's reporter is a good acceptance test: what I send always lands below what I have already seen.
- Use neutral words: "Received 11:02, sent 9:14". Avoid "recovered", "delayed" or "out of order".
- For known gaps, show a placeholder: "Some messages from Tuesday haven't arrived yet. Tomás has them and is offline."
- Do not hide that views differ. When someone acts on incomplete information, a small "Priya hadn't received this yet" on their message can defuse blame.

### Gaps
- No user study was found comparing arrival-order with send-order presentation.
- SSB clients' handling was not verified; nothing specific was found.
- The Element late-event feature depends on server metadata. I did not confirm how widely it appears in production.

## 3. Onboarding: invites, first sync, naming and identity

### Takeaway
The documented pain is the wait between tapping an invite and seeing messages, usually because the inviter's device is offline or the network is slow. Quiet's screen now tells people it may take "10 minutes, or even longer", and the project has since built an optional server.

### Cited Findings

**Invites**
- Briar at a distance requires *both* people to exchange `briar://` links. The request sits under "Pending Contact Requests" and fails after 48 hours with "Adding contact has failed", after which both must delete and start again. — [Briar manual](https://briarproject.org/manual/)
- Briar nearby requires mutual QR scanning; its error copy is "Did you both scan each other's QR codes?". [UI text] It also offers introductions through a mutual contact: "This might take some time." — [Briar strings](https://raw.githubusercontent.com/briar/briar/master/briar-android/src/main/res/values/strings.xml)
- In July 2026 Briar's developers named "a difficult user experience for adding contacts and communicating offline" among the unsolved problems that led them to plan a shutdown, before choosing maintenance mode. — [Briar, 9 July 2026](https://briarproject.org/news/2026-maintenance-mode/)
- Quiet's invite screen: **"Your community link. Anyone with Quiet app can follow this link to join this community. Only share with people you trust."** Non-admins see "Only admins can invite new members". [UI text] — [Quiet source, Invite component](https://raw.githubusercontent.com/TryQuiet/quiet/HEAD/packages/desktop/src/renderer/components/Settings/Tabs/Invite/Invite.component.tsx)
- Keet uses one reusable, non-expiring link per group until an admin revokes it, plus QR and username invites. After opening a link: "You have successfully requested to join the group.", listed under "Joining group" until let in. On desktop, QR import reads only profile codes, not group codes. [UI text from help] — [Invite Peers](https://support.keet.io/keet-groups/invite-peers/), [Joining Groups](https://support.keet.io/keet-groups/joining-groups/)
- Ink & Switch testers found URLs a good sharing mechanism because they paste into email or chat. — [Local-first software](https://www.inkandswitch.com/essay/local-first/)
- Decent Patterns guidance: tell people when a QR code is safe to share publicly versus only with trusted peers; let them load a QR as an image; for spoken codes use short, pronounceable, localised words and limit failed attempts. — [QR Code Verification](https://raw.githubusercontent.com/decentpatterns/library/HEAD/content/patterns/QR-code-verification.md), [Whisper Links](https://raw.githubusercontent.com/decentpatterns/library/HEAD/content/patterns/whisper-links.md)

**First sync**
- Quiet's joining screen: title "Joining now!", then **"Keep Quiet open while you connect. This first time might take 30 seconds, 10 minutes, or even longer."**, status "Connecting via Tor", link "Learn more about Tor and Quiet". [UI text] — [Quiet source, TorJoiningPanel](https://raw.githubusercontent.com/TryQuiet/quiet/HEAD/packages/desktop/src/renderer/components/LoadingPanel/TorJoiningPanel.tsx)
- That screen came from issues titled "Joining screen should explain to user why it's taking so long" (March 2023). The team noted there was "no point showing the channel list" if messages would take minutes, and that spinners appeared even in channels with 0 messages. — [#1277](https://github.com/TryQuiet/quiet/issues/1277), [#1374](https://github.com/TryQuiet/quiet/issues/1374)
- Another issue set the target flow: click link, pick a username, and let the app retry "forever" rather than force the user to retry when the owner is offline. — [#1278, March 2023](https://github.com/TryQuiet/quiet/issues/1278)
- Failures persisted: "Long wait sometimes when joining community" (June 2022, "a very, very long wait") and "Joining users can't sync messages in existing channels" (June 2025; channel list loaded, messages did not). — [#649](https://github.com/TryQuiet/quiet/issues/649), [#2892](https://github.com/TryQuiet/quiet/issues/2892)
- Quiet now has an optional server, "QSS". Its source has a separate, simpler joining screen for server-hosted communities with no Tor explanation. Its spec requires members to opt in, and says the invite link should disclose the server. — [Quiet source, ServerJoiningPanel](https://raw.githubusercontent.com/TryQuiet/quiet/HEAD/packages/desktop/src/renderer/components/LoadingPanel/ServerJoiningPanel.tsx), [Epic #2529, May 2024](https://github.com/TryQuiet/quiet/issues/2529)
- Secure Scuttlebutt: Manyverse's UX research (Sept 2020–Feb 2021, three design sprints) began from the view that onboarding for non-experts was "lonely and difficult". The overview page gives no participant count. — [Manyverse UX research](https://www.manyver.se/ux-research/). First sync through a pub could pull gigabytes, and a user reported most listed pubs did not work. [search summary] — [The New Stack](https://thenewstack.io/scuttlebutt-decentralize-and-escape-the-social-media-rat-race/)

**Naming and identity**
- Quiet marks clashes: "Multiple users with same name … This should be rare, and could mean someone is impersonating another user." A more severe screen reads "Possible impersonation attack … we recommend leaving this community immediately!" [UI text] — [DuplicateModal](https://raw.githubusercontent.com/TryQuiet/quiet/HEAD/packages/desktop/src/renderer/components/widgets/userLabel/duplicate/DuplicateModal.component.tsx), [PossibleImpersonationAttackModal](https://raw.githubusercontent.com/TryQuiet/quiet/HEAD/packages/desktop/src/renderer/components/widgets/possibleImpersonationAttackModal/PossibleImpersonationAttackModal.component.tsx)
- Quiet's "Unregistered" badge, shown when the owner had not yet approved a name, misfired: registered users were labelled unregistered (Jan 2024). In Nov 2024 the team planned to drop registration and warn about duplicates instead. — [#2237](https://github.com/TryQuiet/quiet/issues/2237), [#2652](https://github.com/TryQuiet/quiet/issues/2652)
- Signal's approach: "Name not verified" with "Signal can't verify names and photos". [UI text] — [Signal Android strings](https://raw.githubusercontent.com/signalapp/Signal-Android/main/app/src/main/res/values/strings.xml)
- Keet shows a "Contact" label beside people saved in your Contact Book; no label means treat them as an unverified stranger. — [Keet, Contact Indicators](https://support.keet.io/file-sharing-and-messages/contact-indicators/)
- Briar trust levels: "Verified contact", "Unverified contact", "Stranger", "Me". Private nicknames: "Give your contact a nickname. Only you can see it." [UI text] — [Briar strings](https://raw.githubusercontent.com/briar/briar/master/briar-android/src/main/res/values/strings.xml)

### Inferences
- The invite should carry workspace name, inviter name and avatar, so the join screen is personal before any peer connects.
- Never fail the join because the inviter is offline. Queue it: "You're in line to join Rockets. We'll finish when Maya or another teammate is online. You can close this; we'll notify you." Let the person set up their profile meanwhile.
- Order first sync as: people and channels, latest messages in each channel, then history in the background: "Recent messages are ready. Older history is still arriving (62%)." Do not show a channel list that opens onto spinners.
- Show inviters the cost up front: "Keep this device on until Sam joins, or add an always-on device."
- Use "Name used by 2 people" as a neutral badge; reserve alarm styling for a changed key.

### Gaps
- **No quantified drop-off or completion rate for joining any serverless app was found.** The evidence is issue reports, developer statements and one qualitative project.
- Quiet's wiki FAQ says the owner must be online for new members to join — [Quiet FAQ](https://github.com/TryQuiet/quiet/wiki/Quiet-FAQ) — but later code and issues suggest this has been changing. Treat the FAQ as possibly outdated.

## 4. Key verification and recovery

### Takeaway
People do not verify keys unprompted (0 of 20 on stock Signal; 14% success with threat warnings only), but guided designs reach 90–96%. Recovery phrases are poorly remembered (51% after 7 days), and trustee recovery drops from 94% to 64% once real other people are involved.

### Cited Findings

**Verification success rates**

| Study | Sample | Result |
|---|---|---|
| Schröder et al. 2016 (as reported in the 2017 paper) | 28 computer scientists, Signal under attack | 7 authenticated correctly; 8 could not find the feature |
| Assal et al. (as reported in the 2017 paper) | 20, ChatSecure | Fingerprint 20%, QR 30%, **shared secret 85%** |
| Vaziripour et al., SOUPS 2017, phase 1 (threat warning only) | 12 pairs | 14% overall; only 2 of 12 pairs had any success |
| Same, phase 2 (told keys matter) | 24 pairs | 79% overall (body text says 78%): Viber 96%, WhatsApp 79%, Messenger 63% |
| Vaziripour et al., SOUPS 2018, stock Signal | 20 people (10 pairs) | **0 succeeded**; 5 found the screen |
| Same, prompts added | 20 people | 6 of 20 (30%) |
| Same, prompts + redesigned steps | 20 people | **18 of 20 (90%)**, median 2 min |
| Dechand et al., USENIX Security 2016 | 1,047 (MTurk) | Hex fingerprints: over 10% missed attacks; best scheme (sentences): under 3% |
| Häring et al., SOUPS 2024, Signal under attack | 18 (lab) + 9 (pilot) | 7 of 18 sent data to an impostor |

Sources: [SOUPS 2017](https://zappala.byu.edu/pubs/alice-soups-2017.pdf); [SOUPS 2018](https://www.usenix.org/system/files/conference/soups2018/soups2018-vaziripour.pdf); [USENIX Security 2016](https://www.usenix.org/system/files/conference/usenixsecurity16/sec16_paper_dechand.pdf); [SOUPS 2024](https://usenix.org/system/files/soups2024-haring.pdf)

- 2017: finding the feature took 3.2 minutes on average and completing it another 7.8. People called the codes too long; some read half and called it "good enough". Untold, they relied on voice, face or shared knowledge. Viber did best because it opens an in-app call and shows the key on the same screen. — [SOUPS 2017](https://zappala.byu.edu/pubs/alice-soups-2017.pdf)
- 2018: with prompts only, 12 of 20 just flipped "Mark as verified" without comparing; many thought the switch *performed* the check. The winning version split "in person, scan QR" from "apart, call each other". All 18 successes chose the call. People still did not understand its purpose: "I'm not really sure, actually, how it helped." — [SOUPS 2018](https://www.usenix.org/system/files/conference/soups2018/soups2018-vaziripour.pdf)
- 2018 caveat: participants were 18–34, mostly undergraduates, with a small bonus for security. — [SOUPS 2018](https://www.usenix.org/system/files/conference/soups2018/soups2018-vaziripour.pdf)
- 2024: four of the seven failures came from comparing safety numbers *inside the chat being attacked*. 15 of 18 had never checked a safety number before. — [SOUPS 2024](https://usenix.org/system/files/soups2024-haring.pdf)
- Picture-based codes are unreliable: a CHI 2017 study (661 participants, eight representations) reported accuracy against the strongest attacks from about 46% (unicorn images) to 94% (sentences). [search summary] — [as summarised in arXiv 2306.04574](https://arxiv.org/html/2306.04574v2)

**Emoji verification**
- Element's flow: "Compare a unique set of emoji if you don't have a camera on either device", "Verify this user by confirming the following emoji appear on their screen.", buttons "They match" / "They don't match". [UI text] — [Element strings](https://raw.githubusercontent.com/element-hq/element-web/develop/apps/web/src/i18n/strings/en_EN.json)
- Seven emoji are drawn from a set of 64 chosen to be distinct and easy to name. [search summary] — [uhoreg, 2019](https://uhoreg.ca/blog/20190514-1146)
- A 2024 Matrix Conference talk by Element described its own terminology as technical and inconsistent. [search summary] — [Invisible Cryptography slides](https://2024.matrix.org/documents/talk_slides/LABG%202024-09-20%2014_15%20Valere%20Fedronic%20-%20Invisible%20Cryptography.pdf). Element's current strings say "digital identity was reset" when keys change. [UI text] — [Element strings](https://raw.githubusercontent.com/element-hq/element-web/develop/apps/web/src/i18n/strings/en_EN.json)
- Signal's key-change copy explains the likely innocent cause: "likely because they reinstalled Signal or changed devices… This is optional." [UI text] — [Signal strings](https://raw.githubusercontent.com/signalapp/Signal-Android/main/app/src/main/res/values/strings.xml)

**Recovery**
- Recovery phrase memory, SOUPS 2026 (92 participants, crossover lab study): 12-word phrases recalled by 60% after 3 days and 51% after 7; a picture-scene key by 78% and 70%. Error correction raised the 7-day figures to 68% and 85%. An earlier study it cites found 4 of 19 (21%) at 7 days. This tests *memory*, not written backups. — [Ambati et al., SOUPS 2026](https://www.usenix.org/system/files/soups2026-ambati.pdf)
- Recovery through trusted people, CHI 2024 (97 participants, 6–18 months): email 21/21 (100%), SMS 24/26 (92%), trustees 24/29 (83%), security questions 12/21 (57%). — [Lassak et al., CHI 2024](https://repo.uni-hannover.de/bitstreams/7719e3a0-aaad-4991-b72c-4c5c10be2f76/download)
- In that study, 18 of the 29 trustee users had listed mostly their own email accounts. Of the 11 who relied on real people, 4 failed (36%), against 1 of 18 (6%). Median time was 27 minutes against 97 seconds. Reasons: forgot who they chose, trustees did not respond or had lost access. — [Lassak et al.](https://repo.uni-hannover.de/bitstreams/7719e3a0-aaad-4991-b72c-4c5c10be2f76/download)
- Decent Patterns suggests 3 shares needing 2, or 5 needing 3. — [Secret Sharing](https://raw.githubusercontent.com/decentpatterns/library/HEAD/content/patterns/secret-sharing.md)
- Briar offers no recovery: "If you forget your password or uninstall Briar, there's no way to recover your account." [UI text] — [Briar strings](https://raw.githubusercontent.com/briar/briar/master/briar-android/src/main/res/values/strings.xml)
- Keet offers three routes: link another device, a 24-word phrase, or a password-protected backup file. It numbers words as you type. Recovering with the phrase "creates a new identity instance". — [Keet, Recover a Profile](https://support.keet.io/technical-support-and-troubleshooting/recover-a-profile/)
- Element checks before removal: "This is your only device. If you remove it you'll need a recovery key…" [UI text] — [Element strings](https://raw.githubusercontent.com/element-hq/element-web/develop/apps/web/src/i18n/strings/en_EN.json)

### Inferences
- For a team, make the invite the verification: joining by QR in person, or by a link plus a short spoken code, should mark both people as verified with no later step. This borrows from the shared-secret result (85%) and the call result (90%).
- For later verification, ask one question, "Are you together right now?", then show either a scanner or an in-app call with a few words on the same screen.
- Never offer a "Mark as verified" switch. The app sets the state after a scan, or after "They match".
- Prefer words or numbers to pictures. If emoji are used, always print their names. Warn if someone pastes a code into chat.
- Recovery order for a team chat: (1) second device, (2) teammates approve your new device (2 of 3), (3) printed kit or file. Nudge for a second device in week one. Store and show the trustee list ("Maya, Tomás and Priya can help you back in") and re-check it periodically, since people forget who they picked.
- Do not ask people to memorise a phrase, and do not make it the first-run screen.
- On key change say: "Maya is using a new device. Two teammates have confirmed it." Escalate only if nobody has.

### Gaps
- **No measured success rate for Matrix/Element emoji verification was found.**
- No usability study was found of teammates approving a new device in a work setting. The CHI 2024 trustee data is the nearest proxy, and is about website passwords.
- The original PDF of the CHI 2017 fingerprint study could not be opened.

## 5. Always-on peers: explaining "keep one device on"

### Takeaway
The best copy found is Briar Mailbox's (what it does, what to use, what to plug in) and Keet's library metaphor. Without such a peer, message delivery fails quietly, and phones cannot fill the role: battery drain and background limits are among the problems Briar said it could not realistically solve.

### Cited Findings
- Briar Mailbox setup: **"A Mailbox enables your contacts to send you messages while you are offline. The Mailbox will receive your messages and store them until you come online. You can install the Briar Mailbox app on a spare device. Keep it connected to power and Wi-Fi so it's always online."** [UI text] — [Briar strings](https://raw.githubusercontent.com/briar/briar/master/briar-android/src/main/res/values/strings.xml)
- The Mailbox app itself covers privacy ("encrypted and cannot be read by the Mailbox or this phone") and consequences ("it will stop receiving messages until you open the app again"). Its status lines are "Briar Mailbox running / Waiting for messages…" and "Briar Mailbox offline". [UI text] — [Briar Mailbox strings](https://raw.githubusercontent.com/briar/briar-mailbox/main/mailbox-android/src/main/res/values/strings.xml)
- The main Briar app shows "Mailbox is running", "Last connection: …" and a "Check Connection" button. [UI text] — [Briar strings](https://raw.githubusercontent.com/briar/briar/master/briar-android/src/main/res/values/strings.xml)
- Keet's explanation of blind peers: a room is a shared notebook in code that every member copies, and a blind peer keeps "one more copy of that notebook in a library that never closes", where "the librarian can't read a word of it". It also says "Nothing waits in between": there is no queue, only copies catching up. — [Keet, Blind Peering](https://support.keet.io/security-and-privacy/blind-peering/)
- Even so, Keet tells group admins that "the admin's device needs to be online regularly", that "a few active admins are better than many inactive ones", and that if the only admin leaves, the group "may become unusable". — [Keet, Admin Responsibilities](https://support.keet.io/keet-groups/admin-responsibilities/)
- Quiet calls the requirement "continuous liveness": an unbroken chain of online peers between sender and recipient. This is developer wording in its README. — [Quiet README](https://github.com/TryQuiet/quiet)
- Syncthing's FAQ: data moves between devices "as soon as they are online at the same time"; it has no always-on advice on that page. — [Syncthing FAQ](https://docs.syncthing.net/users/faq.html). It also supports an "Untrusted" device that stores only encrypted data, still marked beta. — [Syncthing, Untrusted Devices](https://docs.syncthing.net/users/untrusted.html)
- Umbrel sells the idea as an object, not a role: "Turn a computer at home into your own cloud", comparing itself with iCloud, Google Photos and Dropbox. — [Umbrel](https://umbrel.com/support/getting-started/what-is-umbrel)
- Ink & Switch reached the same conclusion: collaborators never online together cannot sync, a closed laptop blocks sharing, and a "cloud peer" that is not the authority fixes it. — [Local-first software](https://www.inkandswitch.com/essay/local-first/)
- Phones as peers: Briar's 2026 post lists "high battery usage and unreliable background operation on Android" first among its longstanding problems. — [Briar, July 2026](https://briarproject.org/news/2026-maintenance-mode/). Its in-app request: "Please disable battery optimizations so Briar can stay connected." [UI text] — [Briar strings](https://raw.githubusercontent.com/briar/briar/master/briar-android/src/main/res/values/strings.xml)
- Quiet's README says iOS notifications need a centralised push service that talks to Apple. — [Quiet README](https://github.com/TryQuiet/quiet)
- Store reviews: a 2024 Quiet review complained of battery drain and a hot phone, and the developer replied that an optional push service was coming; Keet App Store reviews cite unreliable notifications. [search summary] — [Quiet on Google Play](https://play.google.com/store/apps/details?id=com.quietmobile), [Keet on the App Store](https://apps.apple.com/ie/app/keet/id6443880549)

### Inferences
- Name it for its job, not its architecture. Candidates: "Always-on device", "Team mailbox". Avoid peer, node, relay, seed, blind peer, liveness.
- Explain at the moment of need, not in onboarding. When a message has sat at "Saved on this device" for some hours, or a join is waiting: "Nobody else has been online. Add an always-on device so messages get through when laptops are closed."
- Setup card in Briar's order: what it does → what you can use (old laptop, Mac mini, home server, hosted) → "Keep it plugged in and on Wi-Fi" → "It can't read your messages" → scan QR.
- Show its health where delivery is shown: "Studio Mac mini, on, last synced 2 min ago". When it drops, warn admins with the effect: "Messages may be late when teammates aren't online together."
- Mobile should state plainly that phones receive but do not hold the workspace open for others, and that lock-screen alerts pass through Apple's or Google's push service.
- Warn on admin exit and when the last always-on device is removed.

### Gaps
- No user testing of any of these explanations was found; the judgement that they are the best is mine.
- Tailscale: no relevant user-facing always-on wording was found. Its Taildrop page notes only that both devices must be running Tailscale. — [Tailscale](https://tailscale.com/docs/features/taildrop)

## 6. Permissions and deletion: being honest about copies

### Takeaway
Clear interface explanations measurably improve what people expect from deletion. The honest products call it "best effort", say which devices may keep copies, and can show partial completion. Many dialogs still say "cannot be undone" without saying that others may keep copies.

### Cited Findings
- A study of 125 participants (WhatsApp, Messenger, Skype), with a comparison of 17 apps, found people estimate a delete function's abilities more accurately when the interface explains its effects. More than 40% wanted to choose per message where it is deleted. [search summary of abstracts] — [Schnitzler et al., EuroUSEC 2018](https://www.ndss-symposium.org/wp-content/uploads/2018/06/eurousec2018_09_Schnitzler_paper.pdf); [Journal of Cybersecurity 2020](https://api.crossref.org/works/10.1093%2FCYBSEC%2FTYZ016)
- Signal's help calls delete for everyone "a best effort to delete messages on all devices that received it", within 24 hours, and says quoted replies are not deleted. — [Signal Support](https://support.signal.org/hc/en-us/articles/360050426432-Delete-for-everyone)
- Signal's dialogs: "This message will be deleted for everyone in the chat. They will be able to see that you deleted a message." and "Group members on the latest versions of Signal will see that you deleted this message." It also has partial states: **"Partially deleted, tap for details"** and "Delete failed, tap for details". [UI text] — [Signal strings](https://raw.githubusercontent.com/signalapp/Signal-Android/main/app/src/main/res/values/strings.xml)
- Keet removes a deleted message "from the chat for everyone" with no placeholder, although replies still show "Message deleted" and versions before 4.28 still show it in the chat. Its help adds: "Deleting a message doesn't erase every trace of it." For files: it "may remain on other peers' devices". — [Keet, Deleting Files and Messages](https://support.keet.io/file-sharing-and-messages/deleting-files-and-messages/)
- Keet, leaving a DM: it is removed from your device; the other person sees "This chat has ended." and can still read it. — [Keet, Messaging](https://support.keet.io/file-sharing-and-messages/messaging-on-keet/)
- Briar, deleting a contact: they are not told, and simply see you as offline. — [Briar manual](https://briarproject.org/manual/). Dissolving a group warns that members "might not receive the latest messages". [UI text] — [Briar strings](https://raw.githubusercontent.com/briar/briar/master/briar-android/src/main/res/values/strings.xml)
- Matrix's consent notice (Eclipse Foundation server): deletion requests are forwarded, but other servers "are outside our span of control, so we cannot guarantee they will forget your data". — [Matrix consent notice](https://matrix.eclipse.org/_matrix/consent)
- Decent Patterns, "Tombstones": show whether content is still available somewhere, make non-complying clients visible, and state what can and cannot be guaranteed. It notes a tombstone may only hide data, not erase it from disk. — [Tombstones](https://raw.githubusercontent.com/decentpatterns/library/HEAD/content/patterns/tombstones.md)
- Member removal: Keet says it is permanent and the person cannot rejoin with the same profile. That section does not mention the copy they keep. — [Keet, Group Moderation](https://support.keet.io/keet-groups/group-moderation/). Signal has a string for the opposite case: "%1$s removed you and deleted the group messages on your device." [UI text] — [Signal strings](https://raw.githubusercontent.com/signalapp/Signal-Android/main/app/src/main/res/values/strings.xml)
- Quiet's README still lists member removal and message deletion as planned. — [Quiet README](https://github.com/TryQuiet/quiet). Its channel dialog says only "Are you sure? Delete #channel? This cannot be undone." [UI text] — [Quiet source, DeleteChannel](https://raw.githubusercontent.com/TryQuiet/quiet/HEAD/packages/desktop/src/renderer/components/Channel/DeleteChannel/DeleteChannelComponent.tsx)
- Ink & Switch noted that in local-first systems it is unclear what "stop sharing" means, and called permissions an open research question. — [Local-first software](https://www.inkandswitch.com/essay/local-first/)

### Inferences
- Delete dialog: "Delete for everyone? We'll ask every teammate's device to remove this. Devices that are offline will remove it when they reconnect. Anyone may already have read or copied it." Buttons: "Delete for everyone", "Remove from my devices".
- After deleting, reuse the delivery ring in reverse: "Removed from 5 of 7 devices". Signal's "Partially deleted" is the precedent.
- Keep a visible "Message deleted by Maya". In a team, silent disappearance across devices that sync at different times would look like a bug.
- Remove member dialog: "Remove Sam? Sam won't get anything new. Sam keeps messages and files already on their devices." Then list follow-ups: shared links revoked, invites they created, always-on devices they own.
- Before removal takes hold everywhere, say so: "2 teammates haven't heard about this yet and may still share with Sam."
- Disappearing messages should be described as tidying, not protection.

### Gaps
- No study of deletion or removal expectations specific to P2P or serverless chat was found.
- The Schnitzler figures come from abstracts; the full text was not opened.

## 7. Published design guidance

### Takeaway
Useful guidance exists but is thin on testing. Decent Patterns gives the most reusable interface patterns, the local-first essay sets the principles, and Google's offline guidelines give the best wording advice. None is specific to team chat.

### Cited Findings
- **Seven ideals of local-first software** (Ink & Switch, 2019): No spinners: your work at your fingertips; Your work is not trapped on one device; The network is optional; Seamless collaboration with your colleagues; The Long Now; Security and privacy by default; You retain ultimate ownership and control. — [Local-first software](https://www.inkandswitch.com/essay/local-first/)
- **Decent Patterns** (maintainers include Eileen Wagner and Rae McKelvey; CC0): 23 patterns in four groups. Most relevant here: *Sync & Status* (Age Indicator, Network Health Indicator, Discovery Server, Physical Beacon), *Sharing & Permissions* (QR Code Verification, Whisper Links, Paper Keys, Secret Sharing, Visual Hash), *Moderation* (Tombstones), *Identity* (Persistent Identity). — [decentpatterns.com](https://decentpatterns.com/), [source library](https://github.com/decentpatterns/library)
- Visual Hash warns that generated avatars are a poor stand-in for people and raises colour-blindness issues; use them only as a default. — [Visual Hash](https://raw.githubusercontent.com/decentpatterns/library/HEAD/content/patterns/visual-hash.md)
- Paper Keys points to 1Password's "Emergency Kit" as a printable precedent. — [Paper Keys](https://raw.githubusercontent.com/decentpatterns/library/HEAD/content/patterns/paper-keys.md)
- **Decentralization Off the Shelf: 7 Maxims** (Simply Secure, June 2020; 53 practitioners interviewed, workshops with 85 participants): decentralised concepts are unfamiliar and can discourage users, explanations are often unclear, and projects should share language and interfaces and test early with end users. — [Superbloom](https://superbloom.design/learning/blog/decentralization-off-the-shelf-7-maxims/)
- **Google web.dev Offline UX guidelines** (2016) and **Open Health Stack offline and sync guidelines** (2024): see section 1. — [web.dev](https://web.dev/articles/offline-ux-design-guidelines), [Open Health Stack](https://developers.google.com/open-health-stack/design/offline-sync-guideline)
- Expensify's public offline guide greys pending items to 50% opacity and strikes through pending deletions. [search summary] This conflicts with web.dev's caution against grey as the only signal. — [Expensify OFFLINE_UX](https://github.com/Expensify/App/blob/main/contributingGuides/OFFLINE_UX.md)

### Inferences
**Show / explain / hide summary for the designer**

| Show always | Explain once, when it matters | Hide (advanced view only) |
|---|---|---|
| Whether my message exists beyond this device | Why an always-on device helps (first stuck message) | Peer IDs, addresses, relay vs direct |
| Who is reachable, and last seen | That deleted or removed content may survive elsewhere (in the dialog) | Protocol names (Tor, IPFS, DHT) |
| That a message arrived late, and when it was written | That names are self-chosen (first duplicate) | Retry timers, log lines |
| Whether history is complete or still arriving | How to get back in if you lose this device (day 2–7) | Raw key fingerprints |

**Screens this evidence calls for**
1. Join by invite, including "waiting for a teammate" and "recent ready, older arriving".
2. Channel with all four delivery states, a late-message group and a gap marker.
3. "Who has this" sheet for one message.
4. Workspace status popover: teammates online, always-on device health, last full sync.
5. Add an always-on device (QR).
6. Verify a teammate: together or on a call.
7. Recovery setup, plus a teammate's "Approve Maya's new device" prompt.
8. Delete-message and remove-member dialogs, with progress afterwards.
9. Leave or quit guard for messages that have reached nobody.
10. Mobile: battery and notification permission primer.

### Gaps
- None of these pattern sources publishes test results for its patterns.
- No published guideline covering P2P *team chat* specifically was found.
