# NestUnifi gebruiken

Nederlands · [English](using.md)

Wat je op de beheerpagina kunt doen, en wat je over UniFi Protect moet weten.

## Aanmelden

- **Aanmelden.** Voor de beheerpagina, het livebeeld en de momentopnamen heb je je gebruikersnaam en wachtwoord
  nodig. Een browser blijft aangemeld tot je de pagina 30 dagen niet hebt gebruikt, of tot je je afmeldt. Het
  beginwachtwoord uit `.env` werkt niet meer zodra je een eigen wachtwoord hebt gekozen. Na vijf foute pogingen moet
  iedereen een minuut wachten.
- **Wachtwoord vergeten?** Voer `docker exec nestunifi python3 -IB /app/access.py reset` uit op het systeem waar
  NestUnifi draait. Dat meldt elke browser af, en de gebruikersnaam en het beginwachtwoord uit `.env` werken weer
  voor één keer. Je camera's en instellingen blijven zoals ze zijn.

## Camera's en beweging in Protect

- **Toont Protect de camera's niet?** Zet in de instellingen van Protect, onder Advanced, Discover 3rd-Party Cameras
  aan. Protect 7.4 noemt het een Labs-functie, dus de naam of plek kan veranderen.
- **Komt beweging niet aan in Protect?** Kies bij de camera voor Testbeweging sturen. Staat die wel in de tijdlijn
  van Protect, dan ligt het aan het meldingskanaal van Google en wijst de beheerpagina de stap aan die het herstelt.

<a id="sound"></a>

## Geluid

- **Geluid.** Bij Bekijken op de beheerpagina, en op een tv waarnaar je cast, hoor je ook het geluid van de camera,
  als die geluid geeft. Op de pagina begint het gedempt: klik op de luidspreker. NestUnifi zet het geluid alleen om
  zolang er iemand kijkt.
- **Geluid in Protect.** Staat bij elke camera uit tot je het aanzet: het tandwiel van de camera, dan Geluid in
  Protect. Protect merkt het geluid alleen op bij het adopteren, dus verwijder een geadopteerde camera in Protect en
  adopteer haar opnieuw; Protect 7.4 behield de oude opnamen, maar bewaar eerst wat belangrijk is. Zet daarna in
  Protect bij de instellingen van de camera Stream Compatibility Mode op Improved en pas dat toe. Dan verschijnt
  Enable Audio: zet het aan en pas het opnieuw toe.

## Camera's samenvoegen en pauzeren

- **Camera's samenvoegen.** Met Samenvoegen op de beheerpagina zet je twee tot vier camera's naast elkaar in één
  beeld, met hun geluid in één spoor. Bekijk het eerst, of voeg het toe als camera: het krijgt een eigen adres in
  je netwerk en je adopteert het in Protect zoals elke andere camera. Het samenvoegen kost rekenkracht zolang
  iemand kijkt of Protect opneemt; op een Raspberry Pi is dat merkbaar. Valt een camera weg, dan blijft haar vak
  zwart tot ze terug is.
- **Pauzeren.** Een gepauzeerde camera vraagt geen beeld meer op bij Google en verdwijnt uit je netwerk, tot je
  haar hervat. Naam, adres en wachtwoord blijven bewaard.

## Toestand en problemen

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

## Meldingen

- **Meldingen.** Protect kent van deze camera's alleen beweging. Vul op de pagina Installatie het adres van een eigen
  webhook in, bijvoorbeeld van een automatisering in Home Assistant, en NestUnifi stuurt daar een JSON-bericht
  naartoe wanneer er wordt aangebeld, wanneer een persoon is gezien of wanneer er iets hapert: de koppeling met
  Google, het meldingskanaal of een camera die vijf minuten geen beeld geeft. Het bericht heeft de velden `title`,
  `message`, `event`, `camera` en `time`. Kies daar ook de taal van de meldingen (zie [Talen](#talen)).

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
