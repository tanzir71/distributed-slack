<img src="src/ui/logo.svg" width="72" alt="">

# Muster

Team chat like Slack, with no server. Every teammate's computer keeps its own full copy of the workspace, and the computers sync directly with each other. There is no account to create and no company in the middle.

![A channel with a photo, a link preview and a voice message. Beside it, the details of one message: who signed it, which devices hold it, and the checks it passed](docs/images/channel.png)

> **Status: early.** It works end to end and is tested, but nobody outside the project has reviewed its encryption. Do not trust it with secrets yet. The full list of weak spots is in [docs/security.md](docs/security.md).

## Try it in two minutes

You need [Node.js](https://nodejs.org) 24.12 or newer.

```sh
git clone https://github.com/tanzir71/distributed-slack
cd distributed-slack
npm install
npm run demo
```

Open the address it prints. You are Maya, an architect with six colleagues. The colleagues are invented and scripted, but each one is a real peer with its own keys and storage, all inside one program on your computer. They answer messages. They cannot talk in a call, so a huddle with them stays on "connecting".

## Use it with your team

**On Windows,** download the installer from the [latest release](https://github.com/tanzir71/distributed-slack/releases/latest). Or run it from source, after the `npm install` above:

| | |
|---|---|
| `npm start` | Opens the desktop app. |
| `npm run package` | Builds an installer for the system you are on, into `release/`. |
| `npm run dev` | Runs without the desktop app and prints an address for your browser. |

1. Create a workspace, then choose **Invite people** and send the link yourself, by email or any other way.
2. Your teammate opens the app and pastes the link. Someone who is already in, or an always-on device, has to be online at that moment.
3. Compare the six safety words on each other's profile if you want to be sure the link was not swapped on the way.

The installer is not signed, so Windows warns that it does not know the publisher. The packaged app was tested on Windows 11, but the setup program that installs it has not been run yet. The macOS and Linux builds have never been opened by anyone.

### Add an always-on device

Two people who are never online at the same time cannot pass anything to each other. Any spare computer can fix that. It holds messages and files for people who are away, and it cannot read them.

In Muster, open **Settings, Always-on device** and make a code. Then, on the spare computer, either choose **Keep this computer on for a team** in the app, or run it without a screen:

```sh
npm run keeper -- pair "muster-pair:..."
```

### Post from other programs

A bot joins with an invite like a person, and passes on what other programs send it:

```sh
npm run bot -- join "muster://join/..." --name Builds
curl http://127.0.0.1:4500/general -H "Authorization: Bearer <token>" -d "Build 214 passed"
```

## What it does

- **Conversations.** Public and private channels, direct and group messages, threads, mentions, reactions, your own emoji, polls, pins, voice messages, link previews, forwarding, drafts, scheduled messages and reminders.
- **Catch up.** One queue of what needs you, most pressing first, worked through with single keys.
- **Notes.** Shared documents with tables and checklists that several people edit at once, also while offline.
- **Huddles.** Voice, video, screen sharing, hand raising and chat, straight between computers.
- **Files.** Encrypted, copied to teammates who need them, with a count of how many devices hold each one.
- **Search.** Instant and offline, because everything searched is already on your device.
- **People.** Owners, admins, members and guests who see only chosen channels. Several devices per person, and a recovery kit in case you lose them all.
- **Proof.** Any message shows who signed it, which devices hold a copy, and the raw record behind it.
- **Network.** Every device, every connection and every copy on one page, with a check of the whole log.
- **Moving.** Import a Slack export. Export everything you can read, at any time.

![Catch up, one queue of what needs you](docs/images/catch-up.png)

| | |
|---|---|
| ![Search with a preview of each result](docs/images/search.png) | ![A shared note with a checklist and a table](docs/images/notes.png) |

The Network page shows where the workspace is. A number is how many records a device has not said it holds yet:

| | |
|---|---|
| ![The Network page: this device in the middle, connected to five others, with two offline](docs/images/network.png) | ![Coverage: each channel against each device, with two devices still missing some records](docs/images/coverage.png) |

Dark mode is included:

![The same app in dark mode](docs/images/dark.png)

## What Slack has and this does not

- Mobile apps, and the push notifications that need them
- Workflow builder and an app directory
- Single sign-on and company-wide compliance tools
- Channels shared between two organisations (guests are the closest thing)
- User groups, sidebar sections you name yourself, call recording and AI summaries

Some things are different by nature. A message written offline can arrive late. It appears where it arrived, marked with when it was written. "Online" means "reachable from here". Deleting asks every device to erase, and a changed copy of the app could refuse. Calls connect everyone to everyone, so they suit small groups. The biggest team tried so far is seven people and an always-on device, all on one computer.

## How it works

Each device signs everything it writes into its own append-only log. When two devices meet, they compare how far each has followed every log and send what is missing. Contents are encrypted with keys that only the people in a channel hold, and the keys change when someone leaves. Devices find each other on the local network or through [iroh](https://www.iroh.computer), which connects them directly where it can and passes encrypted traffic through a relay where it cannot.

- [docs/how-it-works.md](docs/how-it-works.md) explains the design and where each part lives in the code.
- [docs/security.md](docs/security.md) says what is protected, from whom, and what is not.
- [reports/](reports/) has the research behind it, with sources.

## Checks

```sh
npm run typecheck
npm test               # the engine: sync, membership, encryption, files, hostile members, local server
npm run build
npm run test:ui        # real browsers, real connections: messages, calls, notes, an always-on device, a bot
npm run test:desktop   # the desktop app
npm run test:packaged  # the packaged app, including being killed halfway
npm run site           # retakes the pictures on this page and the project page from the running app
```

The interface tests use an installed copy of Google Chrome.

## Licence

[MIT](LICENSE). The app includes other people's work under their own licences:

- [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) and [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), SIL Open Font License
- [Phosphor](https://phosphoricons.com) icons, MIT
- [PDF.js](https://mozilla.github.io/pdf.js/), Apache 2.0

The demo's photos and faces are credited in [demo/content/CREDITS.md](demo/content/CREDITS.md). Muster is an independent project and has no connection to Slack or Microsoft.
