# Installeren, bijwerken en verhuizen

Nederlands · [English](install.md)

De snelle manier staat in de [README](../README.md#installeren). Op deze pagina staan de details.

## Met de hand installeren

Liever met de hand, of via het beheerscherm van je NAS? Kopieer
[`.env.example`](../.env.example) naar `.env`, naast `compose.yaml`:

```sh
cp .env.example .env && chmod 600 .env
```

Haal in `.env` het `#` weg voor `NESTUNIFI_LAN_INTERFACE` en `NESTUNIFI_ADMIN_PASSWORD`, en vul de naam van je
bedrade interface in en een beginwachtwoord dat je zelf bedenkt. Start daarna het project:

```sh
docker compose up -d
```

De naam van de interface vind je met `ip -4 route show default`, achter het woord `dev`.

## Instellingen in `.env`

| Naam | Betekenis | Standaard |
| --- | --- | --- |
| `NESTUNIFI_LAN_INTERFACE` | Bedrade netwerkinterface van dit systeem | wordt door `install.sh` ingevuld |
| `NESTUNIFI_ADMIN_USER` | Gebruikersnaam voor de beheerpagina | `admin` |
| `NESTUNIFI_ADMIN_PASSWORD` | Beginwachtwoord, alleen voor de eerste keer aanmelden. Gebruik letters, cijfers en streepjes | wordt door `install.sh` ingevuld |
| `NESTUNIFI_PORT` | Poort van de beheerpagina | `8780` |
| `NESTUNIFI_HOSTNAMES` | Hostnamen waarmee je de pagina opent, gescheiden door komma's | leeg: alleen via het IP-adres |
| `NESTUNIFI_IMAGE` | Het image dat gestart wordt, bijvoorbeeld een vaste versie zoals `ghcr.io/dschoepel/nestunifi:1.0.0` | `ghcr.io/dschoepel/nestunifi:latest` |

## Je netwerk

- **Vaste adressen.** Elke camera vraagt zelf een adres aan bij je router, en na een herstart hetzelfde adres
  opnieuw. De meeste routers geven het dan terug, zodat Protect de camera's terugvindt. Wil je zekerheid, leg
  de adressen dan ook in je router vast.
- **Camera's in een eigen VLAN?** Zet in `NESTUNIFI_LAN_INTERFACE` de interface met het nummer van het VLAN, bijvoorbeeld
  `eth0.20`. Docker maakt haar aan als ze nog niet bestaat. De switchpoort moet dat VLAN getagd doorgeven, en je
  UniFi-recorder moet het kunnen bereiken.
- **Dit systeem zelf bereikt de camera-adressen niet.** Dat hoort bij deze netwerktechniek. Andere apparaten
  in je netwerk, zoals je UniFi-recorder, bereiken ze wel.
- **Gebruik je al een macvlan-netwerk in Docker op dezelfde interface** (bijvoorbeeld voor Pi-hole)? Docker
  staat er per interface één toe. Vervang dan in `compose.yaml` onderaan het blok onder `lan:` door
  `external: true` en `name: <naam van je bestaande netwerk>`. Een ipvlan-netwerk is niet geschikt.

## De pagina van buitenaf of via https bereiken

- **Alleen vanuit je eigen netwerk.** De pagina weigert ook bezoekers van buiten je netwerk. Zet de poort dus niet
  open in je router. Wil je de pagina van buitenaf of via https bereiken, zet haar dan achter een reverse proxy en
  zet die hostnaam in `NESTUNIFI_HOSTNAMES`. Vraagt die proxy zelf om een aanmelding, laat `/cast/` dan door, anders
  werkt casten niet meer: een tv kan zich niet aanmelden.

## Bijwerken en teruggaan

- **Bijwerken:** draai `sh install.sh` opnieuw. Het haalt de nieuwste versie op; je instellingen blijven staan.
  Kom je van een versie zonder aanmelding? Vervang dan eerst `compose.yaml` en `install.sh` door de nieuwste.
  De beheerpagina meldt wanneer er een nieuwe versie is. Daarvoor vraagt NestUnifi eens per dag de lijst met
  versies op bij `ghcr.io`.
- **Terug naar een eerdere versie:** zet die in `.env`, bijvoorbeeld `NESTUNIFI_IMAGE=ghcr.io/dschoepel/nestunifi:1.0.0`,
  en draai `docker compose up -d`. Het blijft bij die versie tot je de regel weghaalt. Het logboek zegt wanneer je bij
  het bijwerken zelf iets moet doen: dan gaat het eerste cijfer van de versie omhoog.

## Back-up en verhuizen

- **Je gegevens** staan in de map `private/`, inclusief de koppeling met Google. Neem die map mee in je back-up
  en deel haar met niemand.
- **Back-up en verhuizen.** Op de pagina Installatie download je een back-up van je instellingen en
  de koppeling met Google. Op een nieuw systeem zet je die daar terug, voordat je camera's toevoegt. Zet
  NestUnifi op het oude systeem eerst uit: beide zouden dezelfde netwerkadressen gebruiken.
  Het beheerwachtwoord zit niet in de back-up: het nieuwe systeem heeft zijn eigen.

## Zelf bouwen

Wie de broncode aanpast, bouwt het image uit deze map in plaats van het te downloaden:

```sh
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```
