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
  <a href="CHANGELOG.md">What's new</a> ·
  <a href="#build-it-yourself">Build it yourself</a>
</p>

You already have good coding agents. They just do not know about each other, so you are the one who copies answers between terminals, remembers who was doing what and checks every result.

Kumpanya gives them a shared workshop. Say what you want built, and the crew splits the work, builds at the same time, asks when something is unclear and checks each other before anything reaches your project.

It uses the agents **already installed on your computer**, with the accounts you already have. No extra sign-up and no tokens to buy from us.

![The Atelier: four bots at their desks, one of them has come forward with a question](docs/images/atelier.webp)

<p align="center"><i>The Atelier. Glorp is done, Blimbo is working, and Mumph has walked over to ask you something.</i></p>

## How a plan works

1. **You write one message.** A planner reads the project, splits the goal into jobs and picks who does each one. You can change the plan by talking to it.
2. **Everyone gets their own floor.** Each job runs in its own copy of the project, a Git worktree, so nobody steps on anybody's files.
3. **They ask.** Bots can ask each other for help. When only you can decide, the question comes to you.
4. **Nothing goes up unchecked.** After each job your tests run, then a different agent reviews the work. If something fails, the bot fixes it first.
5. **You get one delivery.** The finished jobs are combined and tested once more. Read a single set of changes, then merge it or open a pull request.

![A plan with four jobs: one done, one working, one waiting for an answer, one waiting for its turn](docs/images/plan.webp)

## Not everything needs a crew

For a small fix, open a task and talk to one agent. You see what it did, line by line, and decide what happens with it. A second agent can review it with one click.

![A finished task with its changes beside the chat](docs/images/review.webp)

Also in the workshop:

- **Your own bots.** A name, a face, a job and instructions they remember. Type `@` to bring one into a conversation, or let it start on a schedule.
- **Run it.** One button starts the project on its own port and opens it when the page answers.
- **Terminal and browser** beside the chat. Agents can use the browser too, to look at what they built.
- **Several versions.** Ask for three designs of a page and compare them side by side.
- **Take it back.** Undo a message together with the file changes it caused.
- **Limits in sight.** See what is left of your subscriptions. A plan asks before it uses up the last of one.
- **GitHub.** Start a task from an issue, open a pull request, and hand failed checks back to the bot.

## Hang what you like on the wall

30 themes, and Bruegel is one of them. They change the whole window: colors, type, message bubbles, even the snow on the edges. Press `F8` to walk through them, or make your own.

![Six themes: Babel, Wave, Event Horizon, Karagöz, Lagoon and Terminal](docs/images/themes.webp)

## Get started

You need:

- Windows 10 or 11, 64-bit. macOS and Linux are not ready yet.
- [Git](https://git-scm.com/downloads) 2.38 or newer
- At least one of these agents, installed and signed in: **Claude Code**, **Codex**, **Antigravity CLI**, **OpenCode** or **Copilot CLI**
- For pull requests and issues, the [GitHub CLI](https://cli.github.com)

Then:

1. Download the installer from the [latest release](../../releases/latest) and open it.
2. The installer is not signed yet, so Windows may show a blue warning. Choose **More info**, then **Run anyway**.
3. Choose **Open repository…** and pick a folder that uses Git.
4. Write what you want. For bigger work, type `/orchestrate` first.

New versions download by themselves and are installed when you restart or close the app.

> [!NOTE]
> Kumpanya is free, but a plan with several agents uses the limits of your subscriptions faster than a single chat.

## What stays on your computer

Kumpanya has no accounts, no analytics and no server of its own. Conversations, settings and logs are in the folder `.kumpanya` in your user folder.

Your messages and the files an agent reads go to the company behind that agent, just as they do in a terminal. In a plan, the reviewer may be an agent of a second company. You can turn the review off in the settings.

You also decide how much an agent may do: **Plan** only reads, **Auto** edits files, and **Turbo** has full access.

<details>
<summary><b>Keyboard shortcuts</b></summary>

| Keys | What they do |
| --- | --- |
| `Ctrl` `K` | Search commands, tasks and messages |
| `Ctrl` `N` | New task |
| `Ctrl` `Enter` | Send, or queue while the bot works |
| `Ctrl` `Shift` `Enter` | Interrupt the bot and send now |
| `Ctrl` `1` / `Ctrl` `2` | Show the chat / the changes |
| `Ctrl` `Shift` `R` | AI review with another agent |
| `Ctrl` `J` | Terminal, and back to the message |
| `Ctrl` `B` | Show or hide the sidebar |
| `F8` | Next theme |
| `Ctrl` `/` | All shortcuts |

</details>

## Build it yourself

You need Node 24, pnpm 10 or newer, and Git 2.38 or newer.

```bash
pnpm install
pnpm build
pnpm dev         # starts the app
pnpm test
pnpm typecheck
pnpm dist        # writes the Windows installer to apps/desktop/release
```

| Folder | What it holds |
| --- | --- |
| `packages/protocol` | Types and message schemas that both sides share |
| `packages/daemon` | The engine: agents, Git, plans and storage. It knows nothing about Electron. |
| `apps/desktop` | The window: Electron, React and Tailwind |
| `site` | The website |

The window talks to the engine only over a local connection with a token. Conversations are kept in SQLite, the log of each run in a plain text file.

## License

[MIT](LICENSE). The tower is based on Pieter Bruegel the Elder's *The Tower of Babel* (1563), which is in the public domain. The monsters are ours.
