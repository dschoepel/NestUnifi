"""Webhook messages in the language the owner chose for them.

The worker writes its webhook messages in Dutch. Each one is recognized here by pattern and, for another language,
replaced by "event." + code from that language's dictionary, with the details filled in. A message without a pattern
is sent as it is. test_webhooks finds every message the worker sends and checks that it has a pattern below.
"""
import json
import re
from pathlib import Path

LOCALES = Path(__file__).resolve().parent / "locales"
LANGUAGES = ("en", "nl")
DEFAULT = "en"  # For settings saved before the language could be chosen.
SOURCE = "nl"  # The language the worker writes in.

PATTERNS = [(code, re.compile(pattern, re.S)) for code, pattern in [
    # What a camera detected.
    ("chime", r"Er wordt aangebeld bij (?P<name>.+)\."),
    ("person", r"Persoon gezien bij (?P<name>.+)\."),
    ("motion", r"Beweging bij (?P<name>.+)\."),
    # Problems, and their end.
    ("googleRejected", r"Google accepteert de koppeling van NestUnifi niet meer\. De camera's krijgen geen beeld\. "
                       r"Open de beheerpagina om de koppeling te herstellen\."),
    ("googleWorks", r"De koppeling met Google werkt weer\."),
    ("linkExpiring", r"De koppeling met Google verloopt binnen twee dagen, omdat de inlog-app in Google Cloud nog op "
                     r"Testing staat\. Kies daar bij Audience voor Publish app en koppel daarna opnieuw op de beheerpagina\."),
    ("eventsBroken", r"NestUnifi kan het meldingskanaal van Google niet lezen\. Bewegingen komen niet aan in Protect\. "
                     r"Open de beheerpagina om het te herstellen\."),
    ("eventsWork", r"Het meldingskanaal van Google werkt weer\."),
    ("noVideo", r"(?P<name>.+) geeft geen beeld\."),
    ("videoBack", r"(?P<name>.+) geeft weer beeld\."),
    ("recorderRepeats", r"De recorder heeft binnen een uur minstens drie keer meerdere camera's tegelijk losgelaten\. "
                        r"Het beeld van NestUnifi liep door, dus kijk naar de recorder zelf\."),
    ("update", r"NestUnifi (?P<version>.+) is beschikbaar\. Draai sh install\.sh opnieuw om bij te werken\."),
    # The message the owner sends to try the address.
    ("test", r"Dit is een testmelding van NestUnifi\."),
]]
CODES = [code for code, _ in PATTERNS]
_words = {}


def words(language):
    if language not in _words:
        _words[language] = json.loads((LOCALES / (language + ".json")).read_text(encoding="utf-8"))
    return _words[language]


def translate(text, language):
    """The message in the given language, or as it is when it is already in it or has no pattern."""
    if language == SOURCE or language not in LANGUAGES:
        return text
    for code, pattern in PATTERNS:
        match = pattern.fullmatch(text)
        if match:
            try:
                template = words(language)["event." + code]
            except (OSError, ValueError, KeyError):
                return text
            params = match.groupdict()
            return re.sub(r"\{(\w+)\}", lambda m: params.get(m[1], m[0]), template)
    return text
