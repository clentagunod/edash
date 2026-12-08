"""Receive school registrations from the Google Sheet and build registration JSON.

Applicant records stay in memory. Only a registration JSON the operator saves is kept.
"""

from dataclasses import dataclass, field
import json
import re
from threading import Event
import unicodedata
from urllib.parse import urlsplit

from .google_api import check_cancel
from .models import ProvisionError
from .registry import CONFIG_KEYS
from .validation import SCHOOL_TYPE_ALIASES, reject_secrets

ENDPOINT = re.compile(r"https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec")
MAX_RESPONSE = 8 * 1024 * 1024
SCHOOL_TYPE_NAMES = {"ES": "Elementary (Kinder–6)", "JHS": "Junior High (7–10)", "JHS_SHS": "Junior + Senior High (7–12)", "SHS": "Senior High (11–12)"}
PROFILE_COLUMNS = ("name", "nickname", "projectName", "projectNameMeaning", "tagline", "colorGradientTag")
INFO_COLUMNS = {"id": "officialSchoolId", "region": "region", "divisionOffice": "divisionOffice", "district": "district", "schoolAddr": "schoolAddr",
                "email": "schoolEmail", "contactNumber": "contactNumber", "fbPage": "fbPage", "motto": "motto"}
HEAD_COLUMNS = {"name": "headName", "position": "headPosition", "email": "headEmail", "phoneNumber": "headPhoneNumber"}
SCRIPT_ERRORS = {
    "REGISTRATION_READER_SECRET_MISSING": "Apps Script has no reader secret yet. Set REGISTRATION_READER_SECRET (32+ characters, different from the shared secret) in its Script Properties.",
    "REGISTRATION_READER_SECRET_MISMATCH": "The reader secret does not match REGISTRATION_READER_SECRET in Apps Script. Check it in Settings.",
    "REGISTRATION_SECRET_MISMATCH": "The deployed Apps Script is an older version. Deploy the current SchoolRegistration.gs as a new version.",
    "REGISTRATION_SHEETS_NOT_INITIALIZED": "The Requests or Registrations tab does not exist yet. Run initializeRegistrationSheets in Apps Script.",
    "REGISTRATION_SHEET_SCHEMA_MISMATCH": "The spreadsheet headers differ from the script. Run checkRegistrationSetup in Apps Script.",
    "REGISTRATION_SPREADSHEET_MISSING": "SPREADSHEET_ID is not set in the Apps Script properties.",
    "REGISTRATION_SPREADSHEET_ACCESS": "Apps Script cannot open the configured spreadsheet. Check SPREADSHEET_ID and the script owner's access.",
}


@dataclass(frozen=True)
class Inbox:
    requests: list[dict] = field(default_factory=list)
    registrations: list[dict] = field(default_factory=list)
    truncated: bool = False


def validate_endpoint(value: str) -> str:
    value = value.strip()
    if not ENDPOINT.fullmatch(value):
        raise ProvisionError("Enter the Apps Script web app URL: https://script.google.com/macros/s/…/exec")
    return value


def _cell(value) -> str:
    """Undo the script's protection against spreadsheet formulas."""
    text = "" if value is None else str(value)
    return text[1:] if re.match(r"'[=+@\-\t\r\n]", text) else text


def _rows(value) -> list[dict]:
    if not isinstance(value, list) or any(not isinstance(row, dict) for row in value):
        raise ProvisionError("Apps Script returned an unexpected reply. Deploy the current SchoolRegistration.gs as a new version.")
    # A token hash is never expected here; drop it even if an altered script sends one.
    return [{key: _cell(item) for key, item in row.items() if key != "invitationTokenHash"} for row in value]


def fetch_inbox(endpoint: str, secret: str, cancel: Event, session=None) -> Inbox:
    endpoint = validate_endpoint(endpoint)
    if len(secret.strip()) < 32:
        raise ProvisionError("Enter the reader secret in Settings. It has at least 32 characters.")
    check_cancel(cancel)
    try:
        import requests
    except ImportError as exc:
        raise ProvisionError("The requests package is missing. Install requirements.lock.txt from the app folder.") from exc
    own = session is None
    session = session or requests.Session()
    try:
        response = session.request("POST", endpoint, json={"action": "listSchoolRegistrations", "readerSecret": secret.strip()},
                                   headers={"Accept": "application/json"}, timeout=(10, 45), allow_redirects=False)
        # ContentService answers through a one-time Google URL. Follow it with GET,
        # so the secret is never sent again or to another host.
        for _ in range(3):
            if response.status_code not in {301, 302, 303, 307, 308}:
                break
            target = urlsplit(response.headers.get("location", ""))
            if target.scheme != "https" or target.hostname != "script.googleusercontent.com" or target.username or target.port:
                raise ProvisionError("Google asked for a sign-in or redirected elsewhere. Deploy the web app with “Who has access: Anyone” and use its /exec URL.")
            check_cancel(cancel)
            response = session.request("GET", target.geturl(), headers={"Accept": "application/json"}, timeout=(10, 45), allow_redirects=False)
        if response.status_code != 200:
            raise ProvisionError(f"Apps Script returned HTTP {response.status_code}. Check the deployment in Apps Script → Executions.")
        if len(response.content) > MAX_RESPONSE:
            raise ProvisionError("The registration list is too large to load.")
        try:
            reply = response.json()
        except ValueError as exc:
            raise ProvisionError("Apps Script did not return JSON. Check that the web app allows anonymous access and is the current version.") from exc
    except requests.RequestException as exc:
        raise ProvisionError("Could not reach Apps Script. Check your internet connection and try again.") from exc
    finally:
        if own:
            session.close()
    if not isinstance(reply, dict) or not reply.get("ok"):
        code = reply.get("code") if isinstance(reply, dict) else ""
        raise ProvisionError(SCRIPT_ERRORS.get(code, "Apps Script rejected the request. Deploy the current SchoolRegistration.gs as a new version and check Script Properties."))
    data = reply.get("data")
    if not isinstance(data, dict):
        raise ProvisionError("Apps Script returned an unexpected reply. Deploy the current SchoolRegistration.gs as a new version.")
    return Inbox(_rows(data.get("requests")), _rows(data.get("registrations")), data.get("truncated") is True)


def school_type(record: dict) -> str:
    """The normalized type, or empty when the team must choose one."""
    for value in (record.get("schoolType"), _profile(record).get("schoolType")):
        key = re.sub(r"[+\s-]+", "_", value.strip().upper()) if isinstance(value, str) else ""
        if key in SCHOOL_TYPE_ALIASES:
            return SCHOOL_TYPE_ALIASES[key]
    return ""


def _profile(record: dict) -> dict:
    try:
        value = json.loads(record.get("schoolProfileJson") or "{}")
    except (ValueError, RecursionError):
        return {}
    return value if isinstance(value, dict) else {}


def suggest_id(record: dict, taken=()) -> str:
    """A short, stable slug from the nickname, or the full name."""
    for value in (record.get("nickname"), record.get("name")):
        plain = unicodedata.normalize("NFKD", value or "").encode("ascii", "ignore").decode("ascii").lower()
        slug = re.sub(r"[^a-z0-9]+", "-", plain).strip("-")[:56].strip("-")
        if len(slug) >= 2:
            break
    else:
        return ""
    result, number = slug, 2
    while result in taken:
        result, number = f"{slug}-{number}", number + 1
    return result


def parse_firebase_config(text: str) -> dict:
    """Accept Firebase Console's JavaScript snippet or plain JSON. Nothing is executed."""
    if re.search(r"private_key|BEGIN [A-Z ]*PRIVATE KEY|service_account", text):
        raise ProvisionError("That looks like a service-account key. Paste the public Web App configuration instead.")
    config = {}
    for name in CONFIG_KEYS:
        found = re.findall(rf"""(?<![\w$])["']?{name}["']?\s*:\s*(["'`])([^"'`\n]+)\1""", text)
        values = {value.strip() for _, value in found}
        if len(values) > 1:
            raise ProvisionError(f"{name} appears more than once with different values. Paste one configuration.")
        if values:
            config[name] = values.pop()
    missing = [name for name in CONFIG_KEYS if not config.get(name)]
    if missing:
        raise ProvisionError(f"The Firebase configuration is missing {', '.join(missing)}.")
    return config


def build_registration(record: dict, *, school_id: str, type_code: str, firebase_config: dict, logo_url: str, video_url: str = "",
                       can_use_eduai: bool = False, audit_url: str = "", feedback_url: str = "") -> dict:
    """Combine one completed submission with the deployment settings only the team knows."""
    if type_code not in SCHOOL_TYPE_NAMES:
        raise ProvisionError("Choose the school type.")
    profile = _profile(record)

    def section(name, columns):
        saved = profile.get(name) if isinstance(profile.get(name), dict) else {}
        return {key: _cell(saved[key] if isinstance(saved.get(key), str) else record.get(column, "")) for key, column in columns.items()}

    result = {"id": school_id, "enabled": True}
    for key in PROFILE_COLUMNS:
        result[key] = _cell(profile[key] if isinstance(profile.get(key), str) else record.get(key, ""))
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", result["colorGradientTag"]):
        result.pop("colorGradientTag")
    result["schoolType"] = type_code
    result.update(logoUrl=logo_url, videoUrl=video_url, canUseEduAI=can_use_eduai)
    result["schoolInfo"] = {**section("schoolInfo", INFO_COLUMNS), "zipCode": ""}
    result["schoolHead"] = section("schoolHead", HEAD_COLUMNS)
    result["firebaseConfig"] = {name: firebase_config.get(name, "") for name in CONFIG_KEYS}
    result.update(auditLogApiUrl=audit_url, feedbackApiUrl=feedback_url)
    reject_secrets(result)
    return result
