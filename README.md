# NestUnifi

Nederlands · [English](README.en.md)

NestUnifi zet Google Nest-camera's, -deurbellen en Nest Hubs in UniFi Protect. Elke camera verschijnt in je
netwerk als een eigen ONVIF-camera met een eigen adres, die je in Protect adopteert zoals elke andere camera.

![De pagina Camera's: van elke camera een beeld, met een lijn van Nest via NestUnifi naar Protect](docs/images/cameras.nl.jpg)

| Toestand zegt wat je kunt doen | Instellingen per camera | Op een telefoon |
| --- | --- | --- |
| <img src="docs/images/health.nl.jpg" alt="De pagina Toestand, met bovenaan een probleem en de oplossing" height="250"> | <img src="docs/images/settings.nl.jpg" alt="De instellingen van één camera" height="250"> | <img src="docs/images/phone.nl.jpg" alt="De pagina Camera's op een telefoon" height="250"> |

Dit is een uitgebreide versie van [rvbcrs/NestUnifi](https://github.com/rvbcrs/NestUnifi), dat het moeilijkste werk deed.
Erbij kwamen onder meer een aanmelding, geluid in Protect, een pagina Toestand en Engels.
[Het logboek](CHANGELOG.md) (in het Engels) noemt alles. Gaat er iets mis met deze versie? Meld het
[hier](https://github.com/dschoepel/NestUnifi/issues), niet bij het oorspronkelijke project.

## Wat het doet

- **Camera's in Protect.** Beeld en beweging; je bekijkt en bewaart ze zoals andere ONVIF-camera's.
- **Geluid in Protect**, per camera aan te zetten.
- **Zien waar het stopt.** Een lijn onder elke camera toont of het probleem bij Nest, NestUnifi of Protect zit. De pagina
  Toestand zegt wat je eraan kunt doen.
- **Samenvoegen** van twee tot vier camera's tot één beeld, of tot één camera in Protect.
- **Kijken en casten** vanaf de beheerpagina, die ook op een telefoon werkt en om een wachtwoord vraagt.
- **Berichten** naar een eigen webhook, bijvoorbeeld in Home Assistant: er wordt aangebeld, er is een persoon gezien, er
  hapert iets.
- **Nederlands en Engels.**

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

Volg daarna [Google instellen](docs/google-setup.nl.md). Daar staat uitleg bij elk van de vijf stappen, tot en met de camera's
in Protect, en wat je doet als Google een fout toont.

## Meer

- [Google instellen](docs/google-setup.nl.md): van niets tot camera's in Protect
- [NestUnifi gebruiken](docs/using.nl.md): geluid, samenvoegen, toestand, meldingen, wachtwoord vergeten
- [Installeren, bijwerken en verhuizen](docs/install.nl.md): met de hand, instellingen, netwerk, back-up, teruggaan
- [Logboek](CHANGELOG.md) (in het Engels)
- [Een probleem melden](https://github.com/dschoepel/NestUnifi/issues). Iedereen kan het lezen, dus laat het diagnosebestand weg.

## Licenties

De videobridge en de ONVIF-server in NestUnifi komen uit andere projecten, onder de MIT-licentie: zie
[UPSTREAM-LICENSE](UPSTREAM-LICENSE) en [suite/upstream/LICENSE](suite/upstream/LICENSE). Het oorspronkelijke NestUnifi
noemt voor zijn eigen deel geen licentie.
