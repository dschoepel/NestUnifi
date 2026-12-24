# NestUnifi

[Nederlands](README.md) · English

NestUnifi brings Google Nest cameras, doorbells and Nest Hubs into UniFi Protect. Each camera appears on your
network as an ONVIF camera with an address of its own, and you adopt it in Protect like any other camera.

![The Cameras page: a picture of each camera, with a line from Nest through NestUnifi to Protect](docs/images/cameras.jpg)

| Health says what to do | Settings for each camera | On a phone |
| --- | --- | --- |
| <img src="docs/images/health.jpg" alt="The Health page, with a problem and its fix at the top" height="250"> | <img src="docs/images/settings.jpg" alt="The settings of one camera" height="250"> | <img src="docs/images/phone.jpg" alt="The Cameras page on a phone" height="250"> |

This is an extended version of [rvbcrs/NestUnifi](https://github.com/rvbcrs/NestUnifi), which did the hard part. It adds
among other things a sign-in, sound in Protect, a Health page and English. [The changelog](CHANGELOG.md) lists it all.
Something wrong with this version? Report it [here](https://github.com/dschoepel/NestUnifi/issues), not to the original
project.

## What it does

- **Cameras in Protect.** Video and motion; you watch and record them like other ONVIF cameras.
- **Sound in Protect**, switched on per camera.
- **See where it stops.** A line under each camera shows whether the fault is at Nest, NestUnifi or Protect. The Health
  page says what to do about it.
- **Combine** two to four cameras into one picture, or into one camera in Protect.
- **Watch and cast** from the admin page, which works on a phone too and asks for a password.
- **Messages** to a webhook of your own, for example in Home Assistant: the doorbell rings, a person is seen, something fails.
- **English and Dutch.**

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

Then follow [Setting up Google](docs/google-setup.md): it explains each of the five steps, up to and including the cameras in
Protect, and what to do when Google shows an error.

## More

- [Setting up Google](docs/google-setup.md): from nothing to cameras in Protect
- [Using NestUnifi](docs/using.md): sound, combining, health, notifications, a lost password
- [Installing, updating and moving](docs/install.md): by hand, settings, network, backups, going back a version
- [Changelog](CHANGELOG.md)
- [Reporting a problem](https://github.com/dschoepel/NestUnifi/issues). Everyone can read it, so leave out the diagnostics file.

## Licenses

The video bridge and the ONVIF server inside NestUnifi come from other projects, under the MIT license: see
[UPSTREAM-LICENSE](UPSTREAM-LICENSE) and [suite/upstream/LICENSE](suite/upstream/LICENSE). The original NestUnifi names no
license for its own part.
