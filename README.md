# waystone-bot

**English** · [Português](README.pt-BR.md)

![Waystone](docs/media/banner.png)

[![CI](https://github.com/IgorFmatheus/waystone-bot/actions/workflows/ci.yml/badge.svg)](https://github.com/IgorFmatheus/waystone-bot/actions/workflows/ci.yml)
[![Deploy](https://github.com/IgorFmatheus/waystone-bot/actions/workflows/deploy.yml/badge.svg)](https://github.com/IgorFmatheus/waystone-bot/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![FoundryVTT v13](https://img.shields.io/badge/FoundryVTT-v13-ff6400.svg)](https://foundryvtt.com)
[![Node.js 24](https://img.shields.io/badge/Node.js-24-5fa04e.svg)](.nvmrc)
[![standard-readme](https://img.shields.io/badge/readme%20style-standard-brightgreen.svg)](https://github.com/RichardLitt/standard-readme)

> A Discord bot to play FoundryVTT v13 tables from your phone: character sheets, dice rolls and resources.

Waystone links each Foundry table to a Discord category. Every player gets a private character panel to roll dice, track resources and follow the Foundry chat without opening a browser. Everything the bot does goes through Foundry itself, which stays the source of truth: a roll made in Discord shows up in the Foundry chat, and a roll made in Foundry shows up in Discord.

The bot speaks Brazilian Portuguese to players; command names are in English.

<p align="center">
  <img src="docs/media/roll.gif" alt="A Vampire roll: the dice settle, then Willpower rerolls two failures" width="600"><br>
  <sub>A Vampire roll drawn by the bot, with Hunger dice in red and the Willpower reroll in gold.</sub>
</p>

## Table of Contents

- [Background](#background)
- [Features](#features)
- [Install](#install)
- [Usage](#usage)
- [Game systems](#game-systems)
- [Deployment](#deployment)
- [Development](#development)
- [Maintainers](#maintainers)
- [Contributing](#contributing)
- [License](#license)

## Background

Playing Foundry on a phone is painful: the interface is built for a large screen, a mouse and a keyboard. Discord is already where the table talks, so Waystone brings the player's side of the game there.

Foundry has no public API for this. The bot joins each world as its own user, in a headless browser session, and drives the same JavaScript API that Foundry modules use. Game system rules, chat cards and permissions keep working as if the player were in Foundry.

```mermaid
flowchart LR
  subgraph Discord
    P[Character panel]
    C["#mesa · #personagens · #mestre"]
  end
  subgraph Waystone["Waystone (NestJS)"]
    A[System adapters]
    DB[(SQLite)]
  end
  subgraph VPS["Foundry v13"]
    W1[vampire world]
    W2[Other worlds]
  end
  P <--> A
  C <--> A
  A <-->|headless Chromium| W1
  A <-->|headless Chromium| W2
  A --- DB
```

The [architecture document](docs/arquitetura.md) (in Portuguese) covers the design: instances, channels, adapters, security, deployment and milestones.

## Features

- **Tables per server:** `/world add` creates the table's category with `#mesa` (table), `#personagens` (characters) and `#mestre` (GM) channels, plus player and GM roles. Each Discord server only sees its own tables.
- **Player links:** each Discord member is linked to a Foundry user, confirmed by both the GM and the player.
- **Character panel:** a private thread per character with a pinned panel and buttons to roll, adjust resources, open the sheet and read the history.
- **Rolls:** public, private, blind or self rolls, each one posted to the right channel. Formulas are validated and capped.
- **Foundry chat in Discord:** narration, whispers, item cards and rolls reach the channels with the same visibility rules.
- **View as in Foundry:** a screenshot of the sheet exactly as Foundry draws it, visible only to whoever asked.
- **Closed worlds handled:** while a world is offline, the panel shows the last sheet it read; the bot warns the GM and reconnects on its own.

<p align="center">
  <img src="docs/media/resources.png" alt="Hunger, Humanity, Health and Willpower as colored boxes" width="440"><br>
  <sub>Vampire resources on the panel, drawn as an image because Discord text has no color.</sub>
</p>

## Install

Requirements: Node.js 24 (`.nvmrc`), pnpm 11 (`corepack enable` installs the version in `package.json`) and an application in the [Discord Developer Portal](https://discord.com/developers/applications).

```sh
git clone https://github.com/IgorFmatheus/waystone-bot.git
cd waystone-bot
pnpm install
cp .env.example .env                       # fill in DISCORD_TOKEN
cp instances.example.yaml instances.yaml   # your Foundry instances
pnpm start:dev
```

With `FOUNDRY_CLIENT=fake` the bot uses a simulated world and needs no Foundry server. With `FAKE_WORLD=vampire`, Ana plays Lúcia, a vampire, and Bruno plays Marcos, a ghoul; in the generic world, Ana has Helena and Bruno has Doran. The SQLite database is created at `DATABASE_PATH`, and migrations run on startup.

### Discord bot

1. In the Developer Portal, create the application and copy the bot token to `DISCORD_TOKEN`.
2. Invite the bot to your server, replacing `APPLICATION_ID`:
   `https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&scope=bot+applications.commands&permissions=361045814288`
   These are the permissions the bot needs to build a table: view and manage channels, roles, messages and threads, and create private threads.
3. In `instances.yaml`, add the server ID to `servidores` (servers) and your user ID to `mestres` (GMs).
4. For development, set `DISCORD_DEV_GUILD_ID` to your test server: commands then show up instantly, in that server only. Without it, commands are global.

### Real Foundry

With `FOUNDRY_CLIENT=playwright`, the bot logs into every instance in `instances.yaml` through a headless Chromium.

1. In the world, create a user just for the bot, named as in `usuario`, with the **Assistant GM** role. Nobody else should log in with it, because Foundry allows one session per user.
2. Put its password in `.env`, in the variable named by `senhaEnv`.
3. Before starting the bot, run the diagnostic. It joins the world, reads the sheet of the first player with a character, makes a roll only the bot user can see, and measures memory:

   ```sh
   pnpm build
   pnpm foundry:diagnose vampire            # or: pnpm foundry:diagnose vampire <actor id> --sem-rolagem
   ```

   Chromium memory is only measured on Linux. For the figure that matters on the server, run it inside the image:

   ```sh
   docker build -t waystone .
   docker run --rm --env-file .env -v ./instances.yaml:/app/instances.yaml:ro waystone node dist/foundry/playwright/diagnose.js vampire
   ```

The bot starts even if a world is closed: the session keeps retrying. If a table's world stays offline for more than two minutes, the bot posts a warning in `#mestre`, and again when it comes back. Once a day, at the local hour in `DAILY_RESTART_HOUR` (6 by default; set the container's `TZ`), the bot restarts each session to free the memory Foundry accumulates, and deletes history older than 90 days.

## Usage

1. **Table:** the GM runs `/world add` and picks the instance. `/world instances` lists every instance, the servers it belongs to and the table registered on each one. `/world remove` undoes it: roles and the registration go away, and the channels are archived.
2. **Players:** in a table channel, the GM invites with `/player link`, or the player asks with `/link`. The link is active once both confirm.
3. **Character:** when the link activates, the character selected for that Foundry user gets a private thread in `#personagens` with the pinned panel. With no character selected, the bot uses the one sheet the user owns, if there is exactly one; party sheets don't count.
4. **Play:** on the panel, **Rolar** (Roll) opens the roll screen and **Recursos** (Resources) adjusts values with −, + and undo. **Histórico** (History) shows what the character did and what happened to them, by combat and round.

| Command            | Who    | What it does                                                 |
| ------------------ | ------ | ------------------------------------------------------------ |
| `/panel`           | Player | Opens or recreates the character panel                       |
| `/sheet`           | Player | Shows the character sheet                                    |
| `/roll`            | Player | Rolls dice, with autocomplete for the system's named rolls   |
| `/resource`        | Player | Changes a resource, such as hit points                       |
| `/action`          | Player | Runs a system action                                         |
| `/link`            | Player | Asks to be linked to a Foundry user                          |
| `/unlink`          | Player | Ends your own link                                           |
| `/world add`       | GM     | Registers an instance's active world on this server          |
| `/world remove`    | GM     | Removes the table from this server and archives its channels |
| `/world instances` | Anyone | Lists every instance, its servers and the table on each one  |
| `/player link`     | GM     | Invites a player to link                                     |
| `/player unlink`   | GM     | Ends a player's link                                         |

**Where things go:** a public roll goes to `#mesa`, a private roll to the character thread and `#mestre`, a blind roll to `#mestre` only, and a self roll stays with whoever rolled. The Foundry chat follows the same rules: narration and public cards in `#mesa`, whispers in the threads of the sender and the recipients and in `#mestre`. Messages written in Discord are not sent to Foundry.

## Game systems

Every system works in generic mode: free formulas, items and main resources. A JSON profile adds sheet fields and named rolls, and a code specialization handles a system's own mechanics.

| System                                                                  | Support                                             |
| ----------------------------------------------------------------------- | --------------------------------------------------- |
| [World of Darkness 5e](https://foundryvtt.com/packages/wod5e) (`wod5e`) | Vampire: The Masquerade specialization, version 5.3 |
| [D&D 5e](https://foundryvtt.com/packages/dnd5e) (`dnd5e`)               | Profile, system versions 4 and 5                    |
| Anything else                                                           | Generic, or your own profile in `PROFILES_DIR`      |

### Vampire: The Masquerade (V5)

Rolls go through the system's own API, which posts the chat card and applies Hunger.

- **Panel:** type, clan and generation under the name, and Blood Potency next to the world status. Hunger above Health and Humanity above Willpower, as colored boxes: red for Hunger or aggravated damage, light for an active dot, orange with a slash for superficial damage or a Stain. A second card shows Attributes and Skills in Physical, Social and Mental columns with dots, and Disciplines with their powers. The portrait appears in the corner when Foundry is served over https.
- **Dice pools:** the pool screen combines an Attribute with a Skill, a Discipline or another Attribute, plus difficulty, extra dice and roll mode. Hunger dice replace regular dice. The last pool is kept in `/roll` favorites and behind **Repetir** (Repeat).
- **Blood Surge:** a button next to Roll adds Blood Potency dice (+1 to +6). The bot makes the Rouse Check first and rolls with the Hunger it leaves.
- **Results:** successes up front, the outcome against the difficulty (critical, messy critical, bestial failure) and every die drawn: an ankh for a success, a gold ankh for a regular 10, a dash for a failure, fangs for a 10 on a Hunger die and a skull for a 1 on a Hunger die. Vampire rolls made in Foundry reach Discord the same way.
- **Willpower reroll:** rerolls up to 3 regular dice, never Hunger dice, and marks 1 superficial Willpower damage. Once per roll, by the character's owner or the GM.
- **Descriptions:** **Ver descrição** (View description) shows a power, merit or item text to whoever asked. The **Clã e predador** (Clan and predator) tab shows both with their descriptions.
- **Hunting:** a predator type with a dice pool on the sheet adds a **Caçada** (Hunt) roll to `/roll`, **Ações** (Actions) and the Clan and predator tab.
- **Saved rolls:** rolls stored on the sheet (`customRoll` items, like the ones the [Everest — V5 Sheets](https://github.com/IgorFmatheus/everest-v5-sheets) sheet saves) come first in `/roll` and in Actions.
- **Actions** (panel button or `/action`): saved rolls, Rouse Check, Mend with blood, Remorse Check, using a power (the Rouse Checks for its cost and the power's pool), aggravated damage and taking a Stain.
- **View as in Foundry:** buttons for the sheet tabs the character has, such as Attributes, Disciplines, Blood, Advantages and Equipment.

Situational modifiers from the system are not supported yet; use extra dice on the roll screen or roll in Foundry. Ghouls use the same rules, without Hunger.

### System profiles

A JSON profile tells the bot where a system keeps its resources and sheet fields, and which named rolls it has. Bundled profiles live in `src/systems/profiles/bundled/`. To add or tweak a profile without building a new image, put the file in a folder and point `PROFILES_DIR` to it; a profile with the same `systemId` replaces the bundled one.

```json
{
  "systemId": "my-system",
  "name": "My System",
  "resources": [{ "path": "attributes.hp", "label": "HP" }],
  "sections": [
    {
      "label": "Abilities",
      "rows": [{ "label": "Strength", "value": "@abilities.str.value", "roll": "str" }]
    }
  ],
  "rolls": [{ "id": "str", "label": "Strength check", "formula": "1d20 + @abilities.str.mod" }],
  "favorites": ["str"]
}
```

`@path` reads a value from `actor.system`. Rolls show up in `/roll` autocomplete, in the roll screen favorites and in each sheet tab's menu. An invalid profile stops the bot from starting, with the reason in the log.

## Deployment

Every push to `main` that passes CI deploys the bot to the Docker Manager of a Hostinger VPS, through the **Deploy** workflow. It can also be run by hand from Actions → Deploy → Run workflow.

1. **Image:** the workflow builds the image and pushes it to `ghcr.io/igorfmatheus/waystone-bot`, tagged with the commit and `latest`.
2. **Project:** `scripts/deploy-hostinger.ts` sends `deploy/compose.yaml` to the Hostinger API as the `waystone` project, with the variables from the secrets. Docker Manager doesn't accept `build`, so the image is prebuilt.
3. **Check:** the script waits for the Hostinger action to finish and checks that the bot container is running. If it isn't, it prints the logs and the workflow fails.

Each deploy replaces the whole project. Data lives outside it, in `/opt/waystone/data` on the VPS: that is the folder to back up.

### One-time setup

In the repository's Settings → Environments, create a `production` environment with:

| Type     | Name                | Content                                                                                   |
| -------- | ------------------- | ----------------------------------------------------------------------------------------- |
| Secret   | `HOSTINGER_API_KEY` | API token, from hPanel → Profile → API                                                    |
| Variable | `HOSTINGER_VM_ID`   | VPS ID: `123456` in `srv123456.hstgr.cloud`, or the number in the hPanel URL              |
| Secret   | `WAYSTONE_ENV`      | The production `.env`: `DISCORD_TOKEN`, each instance's password (`senhaEnv`) and options |
| Secret   | `INSTANCES_YAML`    | The whole production `instances.yaml`                                                     |

- **WAYSTONE_ENV:** one variable per line, as in `.env`, without `DISCORD_DEV_GUILD_ID` so commands are global. Values with single quotes, line breaks or over 256 characters (the Docker Manager limit) are rejected. `FOUNDRY_CLIENT`, `DATABASE_PATH` and `INSTANCES_FILE` are ignored, because the deploy sets them.
- **INSTANCES_YAML:** goes inside the Compose file as a `config` mounted at `/app/instances.yaml`, not as a variable, so it is visible in Docker Manager. It holds no secrets: passwords stay in `WAYSTONE_ENV`.
- **Foundry address:** the bot runs in its own project, outside the Foundry Compose network. Use the public address in `instances.yaml`, such as `https://foundry.example.com/`, not the service name.
- **Public image:** the `waystone-bot` package under GitHub Packages must be public so the VPS can pull it. The image holds no secrets: `.env` and `instances.yaml` stay out of it.
- **One bot at a time:** stop your local bot while the VPS one is running. Both use the same Discord token and the same Foundry user, which allows a single session.
- **Database:** the VPS database starts empty. To move your local one, stop both bots and copy `data/waystone.sqlite` to `/opt/waystone/data/` before deploying.

## Development

| Command                            | What it does                                      |
| ---------------------------------- | ------------------------------------------------- |
| `pnpm start:dev`                   | Starts the bot with hot reload                    |
| `pnpm test`                        | Runs the tests (Vitest)                           |
| `pnpm lint`                        | ESLint with type-aware rules                      |
| `pnpm typecheck`                   | TypeScript type check                             |
| `pnpm format`                      | Formats with Prettier                             |
| `pnpm check`                       | Everything CI checks, except build and Docker     |
| `pnpm build`                       | Compiles to `dist/`                               |
| `pnpm foundry:diagnose <instance>` | Tests a real world connection and measures memory |

The tests drive a real Chromium against a simulated Foundry. The first time, install the browser with `pnpm exec playwright install chromium`.

```
src/
  application/      bot rules, such as world registration
  common/           errors with player-facing messages
  config/           environment variables and instances.yaml
  dice/             dice formula validation and evaluation
  discord/          commands, embeds, components and the images the bot draws
  foundry/          FoundryClient interface, connections, fake/ and playwright/ (real session)
  persistence/      SQLite with Drizzle; migrations in drizzle/
  systems/core/     SystemAdapter contract, GenericAdapter and registry
  systems/profiles/ JSON system profiles; bundled/ holds the ones shipped with the bot
  systems/wod5e/    Vampire: The Masquerade 5th edition specialization
test/               simulated Foundry over HTTP to test the real session
scripts/            Hostinger deployment
deploy/             Docker Manager Compose file
```

**Stack:** NestJS, TypeScript, [Necord](https://necord.org) and discord.js, Playwright, SQLite with Drizzle, zod, Vitest and [resvg](https://github.com/yisibl/resvg-js) for images.

## Maintainers

[@IgorFmatheus](https://github.com/IgorFmatheus)

## Contributing

Issues and pull requests are welcome. For larger changes, please open an issue first to agree on the approach.

- `main` only takes changes through pull requests with passing CI.
- Pull requests are merged with a merge commit or rebase, never squashed, so every commit must stand on its own.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), checked by the `commit-msg` hook and CI.
- The `pre-commit` hook runs ESLint and Prettier on changed files.

Waystone is not affiliated with Foundry Gaming LLC, Discord or Paradox Interactive. Vampire: The Masquerade is a trademark of Paradox Interactive AB.

## License

[MIT](LICENSE) © Igor Matheus
