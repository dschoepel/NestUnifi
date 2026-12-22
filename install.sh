#!/bin/sh
# Start NestUnifi on this Linux system. Safe to run again: it keeps .env and all settings.
set -eu
cd "$(dirname "$0")"

# Each message in English, then in Dutch.
say() { printf '%s\n%s\n' "$1" "$2"; }
stop() { say "$1" "$2" >&2; exit 1; }
field() { awk -v key="$1" '{for (i = 1; i < NF; i++) if ($i == key) {print $(i + 1); exit}}'; }

command -v docker >/dev/null 2>&1 || stop "Docker is missing. Install Docker Engine and run this script again." \
    "Docker ontbreekt. Installeer Docker Engine en start dit script opnieuw."
docker compose version >/dev/null 2>&1 || stop "Docker Compose v2 is missing (the 'docker compose' command)." \
    "Docker Compose v2 ontbreekt (het commando 'docker compose')."
docker info >/dev/null 2>&1 || stop "Docker can't be reached. Start Docker, or run this script with sudo." \
    "Docker is niet bereikbaar. Start Docker, of draai dit script met sudo."

if ! grep -q '^NESTUNIFI_LAN_INTERFACE=' .env 2>/dev/null; then
    lan=$(ip -4 route show default | field dev)
    [ -n "$lan" ] || stop "No network interface with an internet route found. Set NESTUNIFI_LAN_INTERFACE in .env yourself." \
        "Geen netwerkinterface met internetroute gevonden. Zet NESTUNIFI_LAN_INTERFACE zelf in .env."
    # An access point only accepts the one MAC address it knows, so cameras cannot get their own over Wi-Fi.
    if [ -e "/sys/class/net/$lan/wireless" ]; then
        stop "This system uses Wi-Fi ($lan). NestUnifi needs a wired network connection." \
            "Dit systeem gebruikt wifi ($lan). NestUnifi heeft een bedrade netwerkaansluiting nodig."
    fi
    echo "NESTUNIFI_LAN_INTERFACE=$lan" >> .env
    say "Network interface: $lan (saved in .env)" "Netwerkinterface: $lan (vastgelegd in .env)"
fi

# The first sign-in to the admin page needs an initial password. The page then asks for one of your own.
if ! grep -q '^NESTUNIFI_ADMIN_PASSWORD=.' .env; then
    chmod 600 .env
    [ -z "$(tail -c 1 .env)" ] || echo >> .env  # An edited file may lack its last line end.
    first=$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')
    grep -q '^NESTUNIFI_ADMIN_USER=.' .env || echo "NESTUNIFI_ADMIN_USER=admin" >> .env
    echo "NESTUNIFI_ADMIN_PASSWORD=$first" >> .env
fi

grep -q NESTUNIFI_ADMIN_PASSWORD compose.yaml || say \
    "This compose.yaml is from an older version and doesn't pass on the initial password. Replace it with the newest one and run this script again." \
    "Deze compose.yaml is van een oudere versie en geeft het beginwachtwoord niet door. Vervang hem door de nieuwste en draai dit script opnieuw." >&2

# Running this script again also updates NestUnifi to the newest published version.
docker compose pull || say "Downloading failed. If a version is already on this system, NestUnifi starts with that one." \
    "Downloaden is niet gelukt. Staat er al een versie op dit systeem, dan start NestUnifi daarmee." >&2
docker compose up -d

port=$(sed -n 's/^NESTUNIFI_PORT=//p' .env | tail -n 1)
address=$(ip -4 route get 1.1.1.1 | field src)
say "NestUnifi is running. Open http://${address:-<this system's IP address>}:${port:-8780}/ to set it up." \
    "NestUnifi draait. Open http://${address:-<IP-adres van dit systeem>}:${port:-8780}/ om het in te stellen."
say "First sign-in: use NESTUNIFI_ADMIN_USER and NESTUNIFI_ADMIN_PASSWORD from .env, then choose your own password." \
    "Eerste keer aanmelden: gebruik NESTUNIFI_ADMIN_USER en NESTUNIFI_ADMIN_PASSWORD uit .env en kies daarna je eigen wachtwoord."
