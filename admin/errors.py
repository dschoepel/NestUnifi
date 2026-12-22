"""Stable codes for the messages the worker and the Google calls give the page.

Those messages are written in Dutch, where they are raised. The page shows them in the visitor's language by
looking up "error." + code, with the parameters filled in. A message without a code here is shown as it is.
test_errors finds every message raised in worker.py, google_api.py and access.py and checks that it has a pattern below.
"""
import re

# The step a Google call was part of, as google_api names it, and its code.
GOOGLE_STEPS = {
    "API's aanzetten": "apis",
    "Project opzoeken": "project",
    "Meldingskanaal aanmaken": "topic",
    "Leesaccount aanmaken": "reader",
}

# A message, recognized from start to end, and its code. The first pattern that fits wins, so a specific one
# stands before a general one.
PATTERNS = [(code, re.compile(pattern, re.S)) for code, pattern in [
    # Names and passwords.
    ("nameMissing", r"Vul een naam in\."),
    ("nameInvalid", r"Gebruik voor de naam maximaal 48 letters, cijfers, spaties of de tekens - ' \( \) \. _"),
    ("nameTaken", r"Er is al een camera met deze naam\."),
    ("nameChanged", r"De naam is intussen gewijzigd\. Vernieuw het overzicht\."),
    ("passwordInvalid", r"Gebruik 8 tot 64 letters, cijfers of toegestane leestekens\."),
    # Cameras and their configuration.
    ("cameraGone", r"Deze camera staat niet meer in de configuratie\. Vernieuw het overzicht\."),
    ("deviceGone", r"Google biedt dit apparaat niet meer aan\. Zoek opnieuw\."),
    ("noFreeAddress", r"Er zijn geen vrije camera-adressen meer\."),
    ("identityTaken", r"Deze netwerkidentiteit is al in gebruik\."),
    ("streamPathUnknown", r"Onbekend streampad voor deze camera\."),
    ("streamPathTaken", r"Het streampad is al in gebruik\."),
    ("streamRightsAmbiguous", r"De toegangsrechten van dit streampad zijn niet eenduidig\."),
    ("streamRightsNotCopied", r"De bestaande streamrechten konden niet worden overgenomen\."),
    ("bridgeRightsUnconfirmed", r"De videobridge heeft de nieuwe toegangsrechten niet bevestigd\."),
    ("bridgeEntryAmbiguous", r"De videobridge-instelling van deze camera is niet eenduidig\."),
    ("sourceUnrecognized", r"De oorspronkelijke videoconfiguratie kon niet worden herkend\."),
    ("sourceInvalid", r"Ongeldige streambron\."),
    ("cameraStartFailed", r"De virtuele camera kon niet starten\."),
    ("noLiveForResolution", r"Geen livebeeld beschikbaar om de resolutie te meten\."),
    ("noVideoCheckHome", r"De bridge ontvangt geen video van (?P<name>.+)\. "
                         r"Controleer het livebeeld in Google Home en probeer het opnieuw\."),
    ("noVideo", r"De bridge ontvangt geen video van (?P<name>.+)\."),
    # Test motion.
    ("motionOff", r"Bewegingsmeldingen staan voor (?P<name>.+) niet aan\. Rond eerst stap 2 van de installatie af\."),
    ("motionNoListener", r"Geen recorder luistert naar bewegingsmeldingen van (?P<name>.+)\. "
                         r"Adopteer de camera in UniFi Protect en probeer het daarna opnieuw\."),
    ("motionBusy", r"Bij (?P<name>.+) is op dit moment al beweging\. Kijk in Protect of die in de tijdlijn staat\."),
    ("motionRefused", r"De virtuele camera nam de testbeweging niet aan\."),
    # Camera mixes.
    ("mixCount", r"Kies twee tot vier camera's\."),
    ("mixNested", r"Een samengesteld beeld kan geen deel van een ander zijn\."),
    ("partOfMix", r"(?P<name>.+) is deel van het samengestelde beeld (?P<mix>.+)\. Verwijder dat eerst\."),
    ("mixNotStarted", r"Het samenvoegen is niet gestart\. Download de diagnose onder het tandwiel om te zien waarom\."),
    ("mixViewNotStarted", r"Het samengestelde beeld is niet gestart\. Geeft minstens één van zijn camera's beeld\?"),
    ("soundOwnCamera", r"Geluid voor Protect zet je aan bij de camera zelf\."),
    # Casting.
    ("castNeedsOnline", r"Casten kan zodra een camera online is\."),
    ("castSearchFailed", r"Zoeken naar cast-apparaten is mislukt\."),
    ("castPick", r"Kies een cast-apparaat uit de lijst\."),
    ("castRefusedByName", r"Het cast-apparaat speelt het beeld niet af\. "
                          r"Open deze pagina via het IP-adres van dit systeem en probeer het opnieuw\."),
    ("castRefused", r"Het cast-apparaat speelt het beeld niet af\..*"),
    ("castNoAnswer", r"Het cast-apparaat reageert niet\."),
    # Setup.
    ("clientIdInvalid", r"Een client-ID eindigt op \.apps\.googleusercontent\.com\. Kopieer hem opnieuw uit Google Cloud\."),
    ("clientSecretInvalid", r"Het clientgeheim is onvolledig\. Kopieer het opnieuw uit Google Cloud\."),
    ("projectIdInvalid", r"Een Device Access-project-ID heeft de vorm 1a2b3c4d-1234-5678-9abc-1a2b3c4d5e6f\. "
                         r"Het is niet de ID van je Google Cloud-project\."),
    ("previousStep", r"Rond eerst de vorige stap af\."),
    ("linkExpired", r"Deze koppeling is verlopen\. Start de stap opnieuw\."),
    ("linkStale", r"Deze koppeling hoort niet bij de laatste poging\. Start de stap opnieuw\."),
    ("noRefreshToken", r"Google gaf geen blijvende toegang\. Start de koppeling opnieuw en geef toestemming\."),
    ("eventsConfigMismatch", r"De camera-instellingen passen niet meer bij elkaar\. Meldingen zijn niet ingeschakeld\."),
    # Google calls (google_api.Failure).
    ("googleUnreachable", r"Google is vanaf dit systeem niet bereikbaar\. "
                          r"Controleer de internetverbinding en probeer het opnieuw\."),
    ("googleRefused", r"Google heeft de koppeling geweigerd \((?P<reason>.+)\)\. "
                      r"Controleer client-ID, clientgeheim en redirect-URI en start de koppeling opnieuw\."),
    ("googleNoKey", r"(?P<step>.+?) is niet gelukt\. Google gaf geen bruikbare sleutel terug\."),
    ("googleStepFailed", r"(?P<step>.+?) is niet gelukt\. Google meldt: (?P<reason>.+)"),
    ("googleStepSlow", r"(?P<step>.+?) duurt langer dan verwacht\. Wacht een minuut en verbind opnieuw\."),
    # Notifications.
    ("notifyInvalid", r"Ongeldige instellingen voor meldingen\."),
    ("notifyUrlInvalid", r"Vul een webadres in dat begint met http:// of https://\."),
    ("notifyUrlMissing", r"Vul eerst een webadres in en sla het op\."),
    ("notifyTestFailedStatus", r"De testmelding is niet aangekomen \(HTTP (?P<status>\d+)\)\. Controleer het webadres\."),
    ("notifyTestFailed", r"De testmelding is niet aangekomen.*\. Controleer het webadres\."),
    # Backup.
    ("notBackup", r"Dit bestand is geen back-up van NestUnifi\."),
    ("restoreNeedsEmpty", r"Terugzetten kan alleen op een installatie zonder camera's\."),
    ("backupDamaged", r"Deze back-up is onvolledig of beschadigd\."),
    # Signing in (access.Refused, and web.py without a session).
    ("signInNeeded", r"Meld je aan om verder te gaan\."),
    ("wrongPassword", r"Onjuiste gebruikersnaam of onjuist wachtwoord\."),
    ("adminPasswordInvalid", r"Kies een wachtwoord van 10 tot 128 tekens\."),
    ("alreadyClaimed", r"Er is al een beheerwachtwoord ingesteld\. Meld je daarmee aan\."),
    ("initialReused", r"Kies een ander wachtwoord dan het beginwachtwoord\."),
    ("noInitialPassword", r"Er is nog geen beginwachtwoord ingesteld\. "
                          r"Zet NESTUNIFI_ADMIN_PASSWORD in \.env en start NestUnifi opnieuw\."),
    ("tooManyAttempts", r"Te veel pogingen\. Probeer het over (?P<seconds>\d+) seconden opnieuw\."),
    # Requests, and the messages web.py and the worker give themselves.
    ("unknownAction", r"Onbekende actie\."),
    ("requestTooLarge", r"Verzoek is te groot\."),
    ("actionFailed", r"Actie mislukt\. Controleer de Google-koppeling en probeer het opnieuw\."),
    ("badOrigin", r"Ongeldige herkomst\."),
    ("serviceUnreachable", r"De beheerservice is niet bereikbaar\. Vernieuw het overzicht\."),
]]
CODES = [code for code, _ in PATTERNS]


def identify(text):
    """The code and parameters of a message, or nothing for a message without a code."""
    if not isinstance(text, str):
        return {}
    for code, pattern in PATTERNS:
        match = pattern.fullmatch(text)
        if match:
            params = match.groupdict()
            if "step" in params:
                if params["step"] not in GOOGLE_STEPS:
                    return {}
                params["step"] = GOOGLE_STEPS[params["step"]]
            return {"code": code, "params": params}
    return {}


def failure(text):
    """The answer the page gets for a message: the message itself, and its code when it has one."""
    return dict({"error": text}, **identify(text))
