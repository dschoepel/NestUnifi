# Google instellen

Nederlands · [English](google-setup.md)

Google geeft camerabeeld alleen door aan een app die je zelf aanmeldt. Deze handleiding brengt je van niets tot camera's in
UniFi Protect. Ze volgt de vijf stappen op de pagina Installatie van NestUnifi, dus houd die pagina ernaast open. Reken op
ongeveer een half uur. Je doet dit één keer.

Google verandert zijn pagina's af en toe. De namen hieronder zijn in december 2026 vergeleken met de documentatie van Google.

- [Voordat je begint](#voordat-je-begint)
- [Stap 1: Google Cloud-project en inlog-app](#step-1)
- [Stap 2: Google Cloud automatisch inrichten](#step-2)
- [Stap 3: Device Access-project](#step-3)
- [Stap 4: Camera's koppelen](#step-4)
- [Stap 5: Camera's toevoegen](#step-5)
- [De camera's adopteren in UniFi Protect](#protect)
- [Gaat er iets mis?](#problems)
- [Later: nog een camera, de koppeling herstellen of beëindigen](#later)

## Voordat je begint

- **NestUnifi draait** en je bent aangemeld op de beheerpagina. Nog niet? Zie [Installeren](../README.md#installeren).
- **Je camera's werken in de Google Home-app** en hebben vaste voeding. De bridge laat hun beeld doorlopen, dus een batterij
  raakt snel leeg. Staat een camera nog in de oude Nest-app? Zet haar eerst over naar Google Home. Google heeft een lijst van
  [geschikte apparaten](https://developers.google.com/nest/device-access/supported-devices).
- **Een gewoon Google-account**, bijvoorbeeld een dat eindigt op gmail.com: het account waarin je camera's staan. Met een
  Google Workspace-account gaat het niet. Gebruik dit account bij elke stap.
- **US$ 5** voor Google Device Access. Je betaalt dat één keer aan Google en krijgt het niet terug.

Ben je bij meerdere Google-accounts aangemeld? Gebruik dan een privévenster en meld je daar alleen aan met het juiste. Dat
voorkomt de meeste problemen.

Twee dingen lijken op elkaar, maar zijn niet hetzelfde:

| | Google Cloud-project | Device Access-project |
| --- | --- | --- |
| Maak je in | stap 1, in Google Cloud | stap 3, in de Device Access Console |
| Voor | je inlog-app en het meldingskanaal | toestemming om je camera's te gebruiken |
| De ID ziet eruit als | `my-nest-123456` | `1a2b3c4d-1234-5678-9abc-1a2b3c4d5e6f` |

<a id="step-1"></a>

## Stap 1: Google Cloud-project en inlog-app

1. **Maak het project aan.** Open [Google Cloud](https://console.cloud.google.com/projectcreate), vul een naam in, bijvoorbeeld
   NestUnifi, en kies **Create**. Controleer bij alles wat volgt of bovenaan de pagina dit project is gekozen.
2. **Beschrijf je app.** Open [Branding](https://console.cloud.google.com/auth/branding) en kies **Get started**. Vul een
   app-naam en je e-mailadres in. Laat logo en domeinen leeg.
3. **Kies wie haar mag gebruiken**, bij **Audience**:
   - **Personal**, als Google dat aanbiedt. Alleen het account dat het project maakte, kan de app dan gebruiken. Later kun je
     dit bij Google niet meer veranderen.
   - Kies anders **External**. Rond af, open [Audience](https://console.cloud.google.com/auth/audience) en kies
     **Publish app**, zodat de status **In production** wordt. Sla dit niet over: met de status Testing stopt de koppeling
     telkens na 7 dagen. Voor eigen gebruik hoef je de app niet te laten verifiëren.
4. **Maak de inloggegevens.** Open [Clients](https://console.cloud.google.com/auth/clients), kies **Create client** en daarna
   **Web application**. Voeg bij **Authorized redirect URIs** het adres toe dat de pagina Installatie toont. Neem het precies
   over; meestal is het `https://www.google.com`, zonder schuine streep aan het eind.
5. **Neem beide waarden over.** Kies **Create** en kopieer de **Client ID** en het **Client secret** naar de pagina Installatie.
   Google toont het geheim alleen nu. Gemist? Voeg bij dezelfde client een nieuw geheim toe.
6. Kies in NestUnifi **Opslaan en verder**.

> Het client secret is een wachtwoord. Zet het niet in een bericht, schermafbeelding of probleemmelding.

<a id="step-2"></a>

## Stap 2: Google Cloud automatisch inrichten

1. Kies **Verbinden met Google** en daarna **Google openen in een nieuw tabblad**.
2. Kies het account uit stap 1. Meldt Google dat de app niet is geverifieerd? Het is je eigen app: kies **Advanced** en daarna
   **Go to NestUnifi (unsafe)**, met de naam die je haar gaf. Sta daarna de toegang toe.
3. Je komt uit op een gewone Google-pagina. Dat klopt. **Kopieer het volledige adres uit de adresbalk** en plak het in
   NestUnifi. Het begint met `https://www.google.com/?` en bevat een code die één keer en maar kort werkt.
4. Kies **Verder** en wacht ongeveer een minuut.

Open je NestUnifi via https met een eigen hostnaam? Dan brengt Google je vanzelf terug en hoef je niets te plakken.

**Wat NestUnifi hier doet**, allemaal in je eigen project:

- het zet vier API's van Google aan: Smart Device Management, Pub/Sub, IAM en Cloud Resource Manager;
- het maakt het meldingskanaal `nestunifi-events` voor beweging en de deurbel, en laat de cameradienst van Google erin schrijven;
- het maakt een account dat alleen dat kanaal kan lezen, en bewaart de sleutel daarvan.

De toegang tot je Cloud-project die je hier geeft, bewaart NestUnifi niet.

<a id="step-3"></a>

## Stap 3: Device Access-project

1. Open de [Device Access Console](https://console.nest.google.com/device-access) met hetzelfde Google-account. Accepteer de
   voorwaarden en betaal de US$ 5.
2. Kies **Create project** en geef het een naam.
3. Vul bij **OAuth client ID** de client-ID in die de pagina Installatie toont.
4. Kies **Enable events** en maak het project aan.
5. Open het project. Kies bij **Pub/Sub topic** voor **Enable events with PubSub topic** en vul het topic in dat de pagina
   Installatie toont. Het ziet eruit als `projects/my-nest-123456/topics/nestunifi-events`. Zonder dit heb je wel beeld, maar
   geen beweging en geen deurbel.
6. Kopieer de **Project ID** naar de pagina Installatie en kies **Opslaan en verder**.

<a id="step-4"></a>

## Stap 4: Camera's koppelen

1. Kies **Camera's koppelen** en daarna **Google openen in een nieuw tabblad**.
2. Kies je woning en zet elke camera en deurbel aan die je wilt gebruiken. Een apparaat dat je uit laat, ziet NestUnifi niet.
3. Kies hetzelfde Google-account en sta de toegang toe. De melding over een niet-geverifieerde app kan weer verschijnen.
4. Kopieer het volledige adres van de pagina waarop je uitkomt, plak het in NestUnifi en kies **Verder**, net als in stap 2.

<a id="step-5"></a>

## Stap 5: Camera's toevoegen

1. NestUnifi toont de apparaten die je hebt gedeeld. Laat het vinkje staan bij de apparaten die je wilt, en pas de namen aan als
   je dat wilt.
2. Kies één wachtwoord voor deze camera's. UniFi Protect vraagt er straks om. Het staat los van het wachtwoord van de
   beheerpagina.
3. Kies **Toevoegen**. Dit duurt ongeveer een minuut per camera.

<a id="protect"></a>

## De camera's adopteren in UniFi Protect

1. Open in Protect de instellingen en daarna **Advanced**, en zet **Discover 3rd-Party Cameras** aan. Protect 7.4 noemt het een
   Labs-functie, dus de naam of plek kan veranderen.
2. De camera's verschijnen bij de apparaten, klaar om te adopteren. Gebruik de gebruikersnaam `nestunifi` en het wachtwoord uit
   stap 5.
3. Kijk op de pagina Camera's van NestUnifi. De lijn onder elke camera loopt nu van Nest via NestUnifi naar Protect.

Wil je ook geluid in Protect? Zet het in NestUnifi aan **voordat** je de camera adopteert. Zie
[Geluid in Protect](using.nl.md#sound).

<a id="problems"></a>

## Gaat er iets mis?

| Wat je ziet | Wat je doet |
| --- | --- |
| Google: `redirect_uri_mismatch` | Het adres bij Authorized redirect URIs is anders dan dat op de pagina Installatie. Kopieer het opnieuw, zonder spaties of schuine streep aan het eind, en wacht een paar minuten. |
| Google: `access_denied` | De app heeft de status Testing. Kies bij Audience voor Publish app. Het kan ook betekenen dat je op Annuleren koos. |
| Google: `client_user_mismatch` | De app is Personal en je hebt een ander account gekozen dan het account dat haar maakte. Gebruik een privévenster met het juiste account. |
| Google: `org_internal` | Bij Audience staat Internal, en dat is alleen voor organisaties. Kies Personal of External. |
| Google heeft de app niet geverifieerd | Normaal bij je eigen app. Kies Advanced en daarna Go to NestUnifi (unsafe). |
| "Google heeft de koppeling geweigerd" met `invalid_client` | De client-ID en het geheim horen niet bij elkaar. Vul beide opnieuw in bij stap 1. |
| "Google heeft de koppeling geweigerd" met `invalid_grant` | De code is al gebruikt of te oud. Start de stap opnieuw en plak het nieuwe adres meteen. |
| "Een Device Access-project-ID heeft de vorm…" | Je hebt de ID van het Google Cloud-project ingevuld. Neem die uit de Device Access Console over. |
| "…is niet gelukt. Google meldt: Permission denied" in stap 2 | Je gaf toegang met een account waarvan het Cloud-project niet is. Start stap 2 opnieuw met het juiste account. |
| "Google deelt nog geen camera's met NestUnifi" | Open stap 4 opnieuw en zet je camera's aan. |
| De koppeling stopt na 7 dagen | De app heeft de status Testing. Kies bij Audience voor Publish app en doe stap 4 opnieuw. |
| Er is beeld, maar geen beweging | Controleer het topic in stap 3. Kies daarna bij de camera Testbeweging sturen: toont Protect die wel, doe dan stap 2 opnieuw. |
| Protect toont de camera's niet | Zet Discover 3rd-Party Cameras aan. De camera's en je UniFi-recorder moeten elkaar ook kunnen bereiken in je netwerk. |

De pagina Toestand zegt welke stap je moet herstellen. Kom je er niet uit?
[Meld het](https://github.com/dschoepel/NestUnifi/issues), zonder wachtwoorden, codes, cameranamen of netwerkadressen.

<a id="later"></a>

## Later

- **Nog een camera.** Open stap 4 op de pagina Installatie, koppel opnieuw en zet ook de nieuwe camera aan. Kies daarna
  **Apparaat toevoegen** op de pagina Camera's.
- **De koppeling herstellen.** Open stap 4 en koppel opnieuw. Je camera's blijven staan, in NestUnifi en in Protect. Heb je een
  nieuw client secret gemaakt? Vul dat dan eerst in bij stap 1.
- **NestUnifi lang uit laten staan.** Google laat een koppeling vervallen die zes maanden niet is gebruikt, en verwijdert
  inlog-apps die zo lang ongebruikt zijn.
- **De koppeling beëindigen.** Verwijder de app bij de [koppelingen van je Google-account](https://myaccount.google.com/permissions).
  Je camera's geven dan geen beeld meer in Protect. Wil je alles opruimen, verwijder dan ook beide projecten.
