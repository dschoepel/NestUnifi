# NestUnifi

Nederlands · [English](README.en.md)

NestUnifi zet Google Nest-camera's, -deurbellen en Nest Hubs in UniFi Protect. Elke camera verschijnt in je
netwerk als een eigen ONVIF-camera met een eigen adres, die je in Protect adopteert zoals elke andere camera.

Dit is een uitgebreide versie van [rvbcrs/NestUnifi](https://github.com/rvbcrs/NestUnifi), dat het moeilijkste werk deed.
Erbij kwamen onder meer een aanmelding, geluid in Protect, een pagina Toestand en Engels.
[Het logboek](CHANGELOG.md) (in het Engels) noemt alles. Gaat er iets mis met deze versie? Meld het
[hier](https://github.com/dschoepel/NestUnifi/issues), niet bij het oorspronkelijke project.

## Talen

NestUnifi spreekt Engels en Nederlands. Engels is de standaard.

- **Beheerpagina.** Kies bovenaan de pagina English of Nederlands; je browser onthoudt de keuze. Bij een eerste
  bezoek krijgt een browser die op Nederlands staat Nederlands. Alles op de pagina volgt de keuze: de
  installatiestappen, de camerakaarten en dialogen, datums en tijden, en de foutmeldingen die NestUnifi terugstuurt.
- **Webhookberichten.** Kies op de pagina Installatie de taal van de meldingen, los van de taal van de pagina. Zolang je
  niets kiest, zijn ze in het Engels. Alleen de leesbare tekst verandert; de velden `event` en `camera` zijn in
  elke taal gelijk.
- **Nieuwe camera's.** Een apparaat zonder naam bij Google krijgt als voorstel Deurbel of Camera in de taal van de
  pagina, en een samengesteld beeld heet op je tv Samengesteld beeld. Namen die je al hebt bewaard veranderen nooit.
- **Installatie.** `install.sh`, de foutmelding van Docker Compose over een ontbrekende netwerkinterface en de
  pagina voor bezoekers van buiten je netwerk zeggen alles eerst in het Engels en daarna in het Nederlands.

## Wat je nodig hebt

- Een Linux-systeem dat altijd aan staat, met Docker Engine en Docker Compose v2. Een NAS, mini-pc of
  Raspberry Pi 4 of 5 met een 64-bits systeem voldoet (amd64 of arm64).
- Een **bedrade** netwerkaansluiting in hetzelfde netwerk als UniFi Protect. Via wifi werkt het niet, en ook
  niet met Docker Desktop op macOS of Windows.
- Nest-apparaten met vaste voeding in Google Home, onder een gewoon Google-account (geen Workspace).
- Eenmalig US$ 5 voor Google Device Access. Google vraagt dat bedrag zelf, bij het instellen.

## Installeren

Haal de twee bestanden op in een eigen map en start het script:

```sh
mkdir nestunifi && cd nestunifi
curl -fsSLO https://raw.githubusercontent.com/dschoepel/NestUnifi/main/compose.yaml
curl -fsSLO https://raw.githubusercontent.com/dschoepel/NestUnifi/main/install.sh
sh install.sh
```

Het script zoekt de netwerkinterface op, downloadt NestUnifi en start het. Aan het eind staat het adres van de
beheerpagina, bijvoorbeeld `http://192.168.1.10:8780/`. Open dat adres in je browser. De pagina leidt je in vijf
stappen door de koppeling met Google en het toevoegen van je camera's.

De pagina vraagt eerst om je aan te melden. Het script heeft een gebruikersnaam en een beginwachtwoord in `.env`
gezet, als `NESTUNIFI_ADMIN_USER` en `NESTUNIFI_ADMIN_PASSWORD`. Meld je daar één keer mee aan; daarna kies je op
de pagina een eigen wachtwoord.

Liever met de hand, of via het beheerscherm van je NAS? Kopieer
[`.env.example`](.env.example) naar `.env`, naast `compose.yaml`:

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

## Goed om te weten

- **Aanmelden.** Voor de beheerpagina, het livebeeld en de momentopnamen heb je je gebruikersnaam en wachtwoord
  nodig. Een browser blijft aangemeld tot je de pagina 30 dagen niet hebt gebruikt, of tot je je afmeldt. Het
  beginwachtwoord uit `.env` werkt niet meer zodra je een eigen wachtwoord hebt gekozen. Na vijf foute pogingen moet
  iedereen een minuut wachten.
- **Wachtwoord vergeten?** Voer `docker exec nestunifi python3 -IB /app/access.py reset` uit op het systeem waar
  NestUnifi draait. Dat meldt elke browser af, en de gebruikersnaam en het beginwachtwoord uit `.env` werken weer
  voor één keer. Je camera's en instellingen blijven zoals ze zijn.
- **Alleen vanuit je eigen netwerk.** De pagina weigert ook bezoekers van buiten je netwerk. Zet de poort dus niet
  open in je router. Wil je de pagina van buitenaf of via https bereiken, zet haar dan achter een reverse proxy en
  zet die hostnaam in `NESTUNIFI_HOSTNAMES`. Vraagt die proxy zelf om een aanmelding, laat `/cast/` dan door, anders
  werkt casten niet meer: een tv kan zich niet aanmelden.
- **Toont Protect de camera's niet?** Zet in de instellingen van Protect, onder Advanced, Discover 3rd-Party Cameras
  aan. Protect 7.4 noemt het een Labs-functie, dus de naam of plek kan veranderen.
- **Vaste adressen.** Elke camera vraagt zelf een adres aan bij je router, en na een herstart hetzelfde adres
  opnieuw. De meeste routers geven het dan terug, zodat Protect de camera's terugvindt. Wil je zekerheid, leg
  de adressen dan ook in je router vast.
- **Dit systeem zelf bereikt de camera-adressen niet.** Dat hoort bij deze netwerktechniek. Andere apparaten
  in je netwerk, zoals je UniFi-recorder, bereiken ze wel.
- **Gebruik je al een macvlan-netwerk in Docker op dezelfde interface** (bijvoorbeeld voor Pi-hole)? Docker
  staat er per interface één toe. Vervang dan in `compose.yaml` onderaan het blok onder `lan:` door
  `external: true` en `name: <naam van je bestaande netwerk>`. Een ipvlan-netwerk is niet geschikt.
- **Je gegevens** staan in de map `private/`, inclusief de koppeling met Google. Neem die map mee in je back-up
  en deel haar met niemand.
- **Back-up en verhuizen.** Op de pagina Installatie download je een back-up van je instellingen en
  de koppeling met Google. Op een nieuw systeem zet je die daar terug, voordat je camera's toevoegt. Zet
  NestUnifi op het oude systeem eerst uit: beide zouden dezelfde netwerkadressen gebruiken.
  Het beheerwachtwoord zit niet in de back-up: het nieuwe systeem heeft zijn eigen.
- **Meldingen.** Protect kent van deze camera's alleen beweging. Vul op de pagina Installatie het adres van een eigen
  webhook in, bijvoorbeeld van een automatisering in Home Assistant, en NestUnifi stuurt daar een JSON-bericht
  naartoe wanneer er wordt aangebeld, wanneer een persoon is gezien of wanneer er iets hapert: de koppeling met
  Google, het meldingskanaal of een camera die vijf minuten geen beeld geeft. Het bericht heeft de velden `title`,
  `message`, `event`, `camera` en `time`. Kies daar ook de taal van de meldingen (zie [Talen](#talen)).
- **Komt beweging niet aan in Protect?** Kies bij de camera voor Testbeweging sturen. Staat die wel in de tijdlijn
  van Protect, dan ligt het aan het meldingskanaal van Google en wijst de beheerpagina de stap aan die het herstelt.
- **Geluid.** Bij Bekijken op de beheerpagina, en op een tv waarnaar je cast, hoor je ook het geluid van de camera,
  als die geluid geeft. Op de pagina begint het gedempt: klik op de luidspreker. NestUnifi zet het geluid alleen om
  zolang er iemand kijkt.
- **Geluid in Protect.** Staat bij elke camera uit tot je het aanzet: het tandwiel van de camera, dan Geluid in
  Protect. Protect merkt het geluid alleen op bij het adopteren, dus verwijder een geadopteerde camera in Protect en
  adopteer haar opnieuw; Protect 7.4 behield de oude opnamen, maar bewaar eerst wat belangrijk is. Zet daarna in
  Protect bij de instellingen van de camera Stream Compatibility Mode op Improved en pas dat toe. Dan verschijnt
  Enable Audio: zet het aan en pas het opnieuw toe.
- **Camera's samenvoegen.** Met Samenvoegen op de beheerpagina zet je twee tot vier camera's naast elkaar in één
  beeld, met hun geluid in één spoor. Bekijk het eerst, of voeg het toe als camera: het krijgt een eigen adres in
  je netwerk en je adopteert het in Protect zoals elke andere camera. Het samenvoegen kost rekenkracht zolang
  iemand kijkt of Protect opneemt; op een Raspberry Pi is dat merkbaar. Valt een camera weg, dan blijft haar vak
  zwart tot ze terug is.
- **Pauzeren.** Een gepauzeerde camera vraagt geen beeld meer op bij Google en verdwijnt uit je netwerk, tot je
  haar hervat. Naam, adres en wachtwoord blijven bewaard.
- **Waar zit het probleem?** Onder elke camera loopt een lijn van Nest via NestUnifi naar Protect. Ze breekt waar het
  misgaat, en de tekst eronder zegt wat er mis is. De pagina houdt zichzelf bij zolang ze openstaat.
- **Toestand.** Het menu toont hoeveel punten aandacht vragen. De pagina Toestand zegt bij elk wat je kunt doen, en
  vertelt meer: per camera of het beeld van
  Google loopt en hoe vaak Protect losliet, en voor NestUnifi zelf de koppeling met Google, herstarts en
  belasting. Laat Protect meerdere camera's tegelijk los, dan ligt het waarschijnlijk aan Protect. Gebeurt
  dat drie keer binnen een uur, dan hoor je dat via de webhook, bij de storingen. De telling begint opnieuw met
  de container.
- **Een probleem melden.** Onderaan de pagina Toestand download je een diagnosebestand met de versie, de toestand van elk
  onderdeel en de laatste logregels. Wachtwoorden en sleutels staan er niet in; namen en netwerkadressen van je
  camera's wel.
- **Bijwerken:** draai `sh install.sh` opnieuw. Het haalt de nieuwste versie op; je instellingen blijven staan.
  Kom je van een versie zonder aanmelding? Vervang dan eerst `compose.yaml` en `install.sh` door de nieuwste.
  De beheerpagina meldt wanneer er een nieuwe versie is. Daarvoor vraagt NestUnifi eens per dag de lijst met
  versies op bij `ghcr.io`.
- **Terug naar een eerdere versie:** zet die in `.env`, bijvoorbeeld `NESTUNIFI_IMAGE=ghcr.io/dschoepel/nestunifi:1.0.0`,
  en draai `docker compose up -d`. Het blijft bij die versie tot je de regel weghaalt. Het logboek zegt wanneer je bij
  het bijwerken zelf iets moet doen: dan gaat het eerste cijfer van de versie omhoog.

## Zelf bouwen

Wie de broncode aanpast, bouwt het image uit deze map in plaats van het te downloaden:

```sh
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

## Licenties

De videobridge en de ONVIF-server in NestUnifi komen uit andere projecten, onder de MIT-licentie: zie
[UPSTREAM-LICENSE](UPSTREAM-LICENSE) en [suite/upstream/LICENSE](suite/upstream/LICENSE). Het oorspronkelijke NestUnifi
noemt voor zijn eigen deel geen licentie.
