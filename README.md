<p align="center">
  <img src="docs/images/cover.webp" alt="Five small monsters in ruffs on top of a finished Tower of Babel at sunset" />
</p>

<h1 align="center">Kumpanya</h1>

<p align="center">
  <b>Many tongues, one tower.</b><br />
  A desktop app that turns Claude Code, Codex and your other coding agents into one crew.
</p>

<p align="center">
  <a href="../../releases/latest"><b>Download for Windows</b></a> ·
  <a href="#get-started">Get started</a> ·
  <a href="CHANGELOG.md">What's new</a>
</p>

Say what you want built. The crew splits the work, builds at the same time, asks when something is unclear and checks each other. It runs on the agents **already installed on your computer**, with the accounts you already have.

![The Atelier: four bots at their desks, one of them has come forward with a question](docs/images/atelier.webp)

<p align="center"><i>Glorp is done, Blimbo is working, and Mumph has walked over to ask you something.</i></p>

## How a plan works

1. **You write one message.** A planner splits it into jobs and picks who does each one.
2. **Everyone gets their own floor.** Each job runs in its own copy of the project.
3. **They ask.** Each other first. When only you can decide, the question comes to you.
4. **Nothing goes up unchecked.** Your tests run, then a different agent reviews the work.
5. **You get one delivery.** Read a single set of changes, then merge it or open a pull request.

For a small fix, skip the crew and talk to one agent:

![A finished task with its changes beside the chat](docs/images/review.webp)

There is more in the workshop:

- **Your own bots** with a name, a face and instructions they remember
- **A terminal and a browser** beside the chat, and a button that runs the project
- **Undo** for a message together with the file changes it caused
- **GitHub**: start from an issue, open a pull request, hand failed checks back to the bot

## Hang what you like on the wall

30 themes that change the whole window. Press `F8` to walk through them, or make your own.

![Six themes: Babel, Wave, Event Horizon, Karagöz, Lagoon and Terminal](docs/images/themes.webp)

## Get started

You need Windows 10 or 11 (64-bit), [Git](https://git-scm.com/downloads) 2.38 or newer, and at least one of these agents, signed in: **Claude Code**, **Codex**, **Antigravity CLI**, **OpenCode** or **Copilot CLI**.

1. Open the installer from the [latest release](../../releases/latest). It is not signed yet, so Windows may warn you: choose **More info**, then **Run anyway**.
2. Choose **Open repository…** and pick a folder that uses Git.
3. Write what you want. For bigger work, type `/orchestrate` first.

Kumpanya is free and has no accounts, no analytics and no server of its own. What an agent reads goes to the company behind it, just as in a terminal, and a plan with several agents uses your limits faster than a single chat.

## Build it yourself

With Node 24 and pnpm 10 or newer:

```bash
pnpm install
pnpm build
pnpm dev     # starts the app
pnpm test
pnpm dist    # writes the Windows installer to apps/desktop/release
```

## License

[MIT](LICENSE). The tower is based on Pieter Bruegel the Elder's *The Tower of Babel* (1563), which is in the public domain. The monsters are ours.
