"""What differs between countries: money, distance, time, phone numbers and where places are searched.

The facts are in data/countries.json, one line per country. The app has the same file in mobile/src/lib.
"""
import json
import re
from dataclasses import dataclass
from pathlib import Path
from zoneinfo import ZoneInfo, available_timezones

import phonenumbers
from django.conf import settings


@dataclass(frozen=True)
class Region:
    code: str
    name: str
    sign: str  # written in front of an amount
    zone: str
    box: str  # west, south, east, north
    money: str  # for the AI
    languages: str
    dial: str
    miles: bool = False
    lakh: bool = False  # 1,25,000 instead of 125,000


LANGUAGES = {"NP": "English, Nepali, or Nepali in Latin letters", "US": "English or Spanish"}
NAMES = {"US": "the United States", "GB": "the United Kingdom", "NL": "the Netherlands", "PH": "the Philippines"}


def _load():
    rows = json.loads((Path(__file__).parent / "data" / "countries.json").read_text(encoding="utf-8"))
    return {
        code: Region(
            code, NAMES.get(code, r["name"]), r["sign"], r["zones"][0], ",".join(map(str, r["box"])),
            f"{r['currency']} ({r['sign'].strip()})", LANGUAGES.get(code, "English or a language spoken there"),
            r["dial"], bool(r.get("miles")), bool(r.get("lakh")),
        )
        for code, r in rows.items()
    }


REGIONS = _load()
DIALS = sorted({r.dial for r in REGIONS.values()})


def of(company):
    return REGIONS.get(getattr(company, "country", None) or settings.DEFAULT_COUNTRY, REGIONS["NP"])


def known_zone(name):
    return name in available_timezones()


def zone(company):
    name = getattr(company, "time_zone", "") or of(company).zone
    return ZoneInfo(name if known_zone(name) else of(company).zone)


def amount(n, company, sign=True):
    """Rs 1,25,000 in Nepal and $125,000 in the United States."""
    region = of(company)
    whole, _, cents = f"{abs(n):.2f}".partition(".")
    if region.lakh:
        head, tail = whole[:-3], whole[-3:]
        while len(head) > 2:
            head, tail = head[:-2], f"{head[-2:]},{tail}"
        whole = f"{f'{head},' if head else ''}{tail}"
    else:
        whole = f"{int(whole):,}"
    return f"{region.sign if sign else ''}{whole}{'' if cents == '00' else f'.{cents}'}"


def clean_phone(typed, country=None):
    """One way of writing each number: (212) 555-0142 becomes +12125550142.

    Nepali numbers stay short, 98XXXXXXXX, as accounts there have always been. What cannot be
    a number is only stripped, so that the usual check can refuse it.
    """
    typed = re.sub(r"[\s().\-/]", "", str(typed or ""))
    typed = re.sub(r"^00(?=[1-9])", "+", typed)
    if not re.fullmatch(r"\+?\d{6,15}", typed) or not (country or typed.startswith("+")):
        return typed
    try:
        number = phonenumbers.parse(typed, country)
    except phonenumbers.NumberParseException:
        return typed
    if not phonenumbers.is_possible_number(number):
        return typed
    if number.country_code == 977:
        return str(number.national_number) if country == "NP" and not typed.startswith("0") else typed
    return phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.E164)
