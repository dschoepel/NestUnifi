# NestUnifi

[Nederlands](README.md) · English

NestUnifi brings Google Nest cameras, doorbells and Nest Hubs into UniFi Protect. Each camera appears on your
network as an ONVIF camera with an address of its own, and you adopt it in Protect like any other camera.

This is an extended version of [rvbcrs/NestUnifi](https://github.com/rvbcrs/NestUnifi), which did the hard part. It adds
among other things a sign-in, sound in Protect, a Health page and English. [The changelog](CHANGELOG.md) lists it all.
Something wrong with this version? Report it [here](https://github.com/dschoepel/NestUnifi/issues), not to the original
project.

## Languages

NestUnifi speaks English and Dutch. English is the default.

- **Admin page.** Choose English or Nederlands at the top of the page; your browser remembers it. On a first
  visit, a browser set to Dutch gets Dutch. Everything on the page follows the choice: the setup steps, the
  camera cards and dialogs, dates and times (US style in English), and the error messages NestUnifi sends back.
- **Webhook messages.** On the Setup page, choose the language of the messages separately from the page's
  language. Until you choose, they're in English. Only the readable text changes; the `event` and `camera`
  fields are the same in every language.
- **New cameras.** A device Google gives no name is suggested as Doorbell or Camera in the page's language, and
  a combined view is cast to a TV as Combined view. Names you've already saved never change.
- **Installer.** `install.sh`, the Docker Compose error about a missing network interface, and the page shown
  to visitors outside your network say everything in English, then in Dutch.

## What you need

- A Linux system that's always on, with Docker Engine and Docker Compose v2. A NAS, a mini PC, or a Raspberry
  Pi 4 or 5 with a 64-bit system will do (amd64 or arm64).
- A **wired** network connection on the same network as UniFi Protect. It doesn't work over Wi-Fi, nor with
  Docker Desktop on macOS or Windows.
- Nest devices with permanent power in Google Home, under a regular Google account (not Workspace).
- A one-time US$5 fee for Google Device Access. Google charges it itself, during setup.

## Installing

Download the two files into a folder of their own and run the script:

```sh
mkdir nestunifi && cd nestunifi
curl -fsSLO https://raw.githubusercontent.com/dschoepel/NestUnifi/main/compose.yaml
curl -fsSLO https://raw.githubusercontent.com/dschoepel/NestUnifi/main/install.sh
sh install.sh
```

The script finds the network interface, downloads NestUnifi and starts it. At the end it shows the address of
the admin page, for example `http://192.168.1.10:8780/`. Open that address in your browser. The page takes you
through linking Google and adding your cameras in five steps.

The page first asks you to sign in. The script put a username and an initial password in `.env`, as
`NESTUNIFI_ADMIN_USER` and `NESTUNIFI_ADMIN_PASSWORD`. Sign in with those once, and the page has you choose a
password of your own.

Prefer to do it by hand, or through your NAS's management screen? Copy
[`.env.example`](.env.example) to `.env`, next to `compose.yaml`:

```sh
cp .env.example .env && chmod 600 .env
```

In `.env`, remove the `#` before `NESTUNIFI_LAN_INTERFACE` and `NESTUNIFI_ADMIN_PASSWORD`, and fill in the name of
your wired interface and an initial password you make up. Then start the project:

```sh
docker compose up -d
```

You'll find the interface name with `ip -4 route show default`, after the word `dev`.

## Settings in `.env`

| Name | Meaning | Default |
| --- | --- | --- |
| `NESTUNIFI_LAN_INTERFACE` | This system's wired network interface | filled in by `install.sh` |
| `NESTUNIFI_ADMIN_USER` | Username for the admin page | `admin` |
| `NESTUNIFI_ADMIN_PASSWORD` | Initial password, for the first sign-in only. Use letters, digits and dashes | filled in by `install.sh` |
| `NESTUNIFI_PORT` | Port of the admin page | `8780` |
| `NESTUNIFI_HOSTNAMES` | Host names you open the page with, separated by commas | empty: only by IP address |
| `NESTUNIFI_IMAGE` | The image to start, for example a fixed version such as `ghcr.io/dschoepel/nestunifi:1.0.0` | `ghcr.io/dschoepel/nestunifi:latest` |

## Good to know

- **Signing in.** The admin page, live video and snapshots need your username and password. A browser stays
  signed in until you haven't used the page for 30 days, or until you sign out. The initial password from `.env`
  stops working once you've chosen your own. After five wrong attempts, everyone has to wait a minute.
- **Forgot your password?** Run `docker exec nestunifi python3 -IB /app/access.py reset` on the system NestUnifi
  runs on. That signs out every browser, and the username and initial password from `.env` work again for one
  sign-in. Your cameras and settings stay as they are.
- **Only from your own network.** The page also refuses visitors from outside your network, so don't open the
  port in your router. To reach the page from outside, or over https, put it behind a reverse proxy and add that
  host name to `NESTUNIFI_HOSTNAMES`. A proxy that asks for a sign-in of its own has to let `/cast/` through, or
  casting stops working: a TV can't sign in.
- **Protect doesn't show the cameras?** In Protect's settings, under Advanced, turn on Discover 3rd-Party Cameras.
  Protect 7.4 marks it as a Labs feature, so its name or place can change.
- **Fixed addresses.** Each camera requests its own address from your router, and asks for the same one again
  after a restart. Most routers hand it back, so Protect finds the cameras again. To be sure, reserve the
  addresses in your router as well.
- **This system itself can't reach the camera addresses.** That comes with this networking technique. Other
  devices on your network, such as your UniFi recorder, can.
- **Already using a macvlan network in Docker on the same interface** (for example for Pi-hole)? Docker allows
  one per interface. In that case, replace the block under `lan:` at the bottom of `compose.yaml` with
  `external: true` and `name: <name of your existing network>`. An ipvlan network won't work.
- **Your data** is in the `private/` folder, including the link with Google. Include that folder in your backups
  and share it with no one.
- **Backing up and moving.** On the Setup page you download a backup of your settings and
  the Google link. On a new system, restore it there before adding cameras. Turn NestUnifi off on the old system
  first: both would use the same network addresses. The admin password isn't in the backup: the new system has
  its own.
- **Notifications.** Protect only knows about motion from these cameras. On the Setup page, enter the address
  of a webhook of your own, for example an automation in Home Assistant, and NestUnifi sends it a JSON message
  when the doorbell rings, when a person is seen, or when something goes wrong: the Google link, the event
  channel, or a camera that gives no video for five minutes. The message has the fields `title`, `message`,
  `event`, `camera` and `time`. Choose the language of the messages there too (see [Languages](#languages)).
- **Motion doesn't reach Protect?** Choose Send test motion for the camera. If that does show in the Protect
  timeline, the problem is Google's event channel, and the admin page points to the step that fixes it.
- **Sound.** Watch on the admin page, and a TV you cast to, play the camera's sound too, if it gives any. On the
  page it starts muted: click the speaker. NestUnifi converts the sound only while someone is watching.
- **Sound in Protect.** Off for every camera until you turn it on: the camera's gear, then Sound in Protect. Protect
  only notices the sound when it adopts a camera, so remove an adopted camera in Protect and adopt it again; Protect
  7.4 kept the old recordings, but save anything important first. Then, in the camera's settings in Protect, set
  Stream Compatibility Mode to Improved and apply. Enable Audio appears: turn it on and apply again.
- **Combining cameras.** With Combine on the admin page you put two to four cameras side by side in one
  picture, with their sound in one track. Watch it first, or add it as a camera: it gets its own address on your
  network and you adopt it in Protect like any other camera. Combining costs processing power while someone is
  watching or Protect is recording; on a Raspberry Pi that's noticeable. If a camera drops out, its tile stays
  black until it's back.
- **Pausing.** A paused camera no longer asks Google for video and disappears from your network until you
  resume it. Its name, address and password are kept.
- **Where is the problem?** Under each camera a line runs from Nest through NestUnifi to Protect. It breaks where the
  fault is, and the text below it says what is wrong. The page keeps itself up to date while it's open.
- **Health.** The menu shows how many things need a look. The Health page says what to do about each, and tells more:
  for each camera whether Google's video
  runs and how often Protect let go, and for NestUnifi itself its Google link, restarts and load. When
  Protect drops several cameras at once, the problem is most likely Protect. If that happens three times
  within an hour, the webhook's messages about problems tell you. The counts start over when the container does.
- **Reporting a problem.** At the bottom of the Health page you download a diagnostics file with the version, the state of
  each component and the latest log lines. It also counts, for the last 24 hours, how often Protect let go
  of each camera (`recorder`), and lists the moments it let go of several at once (`recorder_left_together`),
  which points to Protect itself. Passwords and keys aren't in it; your cameras' names and network
  addresses are.
- **Updating:** run `sh install.sh` again. It fetches the newest version; your settings stay. Coming from a version
  without a sign-in? Replace `compose.yaml` and `install.sh` with the newest ones first. The admin page tells you
  when a new version is out. For that, NestUnifi fetches the list of versions from `ghcr.io` once a day.
- **Going back to an earlier version:** put it in `.env`, for example `NESTUNIFI_IMAGE=ghcr.io/dschoepel/nestunifi:1.0.0`,
  and run `docker compose up -d`. It stays on that version until you remove the line. The changelog says when an update
  needs something from you: then the first number of the version goes up.

## Building it yourself

If you change the source code, build the image from this folder instead of downloading it:

```sh
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

## Licenses

The video bridge and the ONVIF server inside NestUnifi come from other projects, under the MIT license: see
[UPSTREAM-LICENSE](UPSTREAM-LICENSE) and [suite/upstream/LICENSE](suite/upstream/LICENSE). The original NestUnifi names no
license for its own part.
