# Installing, updating and moving

English · [Nederlands](install.nl.md)

The quick way is in the [README](../README.en.md#installing). This page has the details.

## Installing by hand

Prefer to do it by hand, or through your NAS's management screen? Copy
[`.env.example`](../.env.example) to `.env`, next to `compose.yaml`:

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

## Your network

- **Fixed addresses.** Each camera requests its own address from your router, and asks for the same one again
  after a restart. Most routers hand it back, so Protect finds the cameras again. To be sure, reserve the
  addresses in your router as well.
- **Cameras on a VLAN of their own?** Set `NESTUNIFI_LAN_INTERFACE` to the interface with the VLAN's number, for example
  `eth0.20`. Docker creates it if it doesn't exist yet. The switch port must pass that VLAN on tagged, and your UniFi
  recorder must be able to reach it.
- **This system itself can't reach the camera addresses.** That comes with this networking technique. Other
  devices on your network, such as your UniFi recorder, can.
- **Already using a macvlan network in Docker on the same interface** (for example for Pi-hole)? Docker allows
  one per interface. In that case, replace the block under `lan:` at the bottom of `compose.yaml` with
  `external: true` and `name: <name of your existing network>`. An ipvlan network won't work.

## Reaching the page from outside, or over https

- **Only from your own network.** The page also refuses visitors from outside your network, so don't open the
  port in your router. To reach the page from outside, or over https, put it behind a reverse proxy and add that
  host name to `NESTUNIFI_HOSTNAMES`. A proxy that asks for a sign-in of its own has to let `/cast/` through, or
  casting stops working: a TV can't sign in.

## Updating and going back

- **Updating:** run `sh install.sh` again. It fetches the newest version; your settings stay. Coming from a version
  without a sign-in? Replace `compose.yaml` and `install.sh` with the newest ones first. The admin page tells you
  when a new version is out. For that, NestUnifi fetches the list of versions from `ghcr.io` once a day.
- **Going back to an earlier version:** put it in `.env`, for example `NESTUNIFI_IMAGE=ghcr.io/dschoepel/nestunifi:1.0.0`,
  and run `docker compose up -d`. It stays on that version until you remove the line. The changelog says when an update
  needs something from you: then the first number of the version goes up.

## Backing up and moving

- **Your data** is in the `private/` folder, including the link with Google. Include that folder in your backups
  and share it with no one.
- **Backing up and moving.** On the Setup page you download a backup of your settings and
  the Google link. On a new system, restore it there before adding cameras. Turn NestUnifi off on the old system
  first: both would use the same network addresses. The admin password isn't in the backup: the new system has
  its own.

## Building it yourself

If you change the source code, build the image from this folder instead of downloading it:

```sh
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```
