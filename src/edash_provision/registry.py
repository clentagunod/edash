"""Read-only access to the central registry and tenant Web App configuration."""

from pathlib import Path
from threading import Event
from urllib.parse import quote

from .codec import decode_fields
from .firestore import FirestoreClient, authorized_session
from .google_api import google_request
from .models import ProvisionError
from .validation import validate_project

CONFIG_KEYS = ("apiKey", "authDomain", "projectId", "storageBucket", "messagingSenderId", "appId")


def _text(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def school_summary(school_id: str, data: dict) -> dict:
    config = data.get("firebaseConfig") if isinstance(data.get("firebaseConfig"), dict) else {}
    info = data.get("schoolInfo") if isinstance(data.get("schoolInfo"), dict) else {}
    return {
        "schoolId": school_id, "name": _text(data.get("name")), "nickname": _text(data.get("nickname")),
        # Untagged legacy schools remain elementary, as on the website.
        "schoolType": _text(data.get("schoolType")) or "ES", "enabled": data.get("enabled") is True,
        "projectId": _text(config.get("projectId")), "officialId": _text(info.get("id")),
    }


def list_schools(project: str, key: Path | None, cancel: Event) -> list[dict]:
    validate_project(project)
    session = authorized_session(project, key)
    try:
        client = FirestoreClient(project, session, cancel)
        schools, token = [], ""
        while True:
            page = client.request("GET", f"{client.base}/documents/schools?pageSize=200" + (f"&pageToken={quote(token, safe='')}" if token else ""))
            for document in page.get("documents", []):
                schools.append(school_summary(document["name"].rsplit("/", 1)[-1], decode_fields(document.get("fields", {}))))
            token = page.get("nextPageToken", "")
            if not token:
                return schools
    finally:
        session.close()


def fetch_web_config(project: str, key: Path | None, cancel: Event) -> dict:
    """The public Web App configuration, when the service account may read it."""
    validate_project(project)
    base = "https://firebase.googleapis.com/v1beta1/"
    explanations = {
        403: "This service account cannot read Web App settings. Paste the configuration from Firebase Console → Project settings → Your apps instead.",
        404: "Firebase was not found in this project. Check the project ID.",
    }
    session = authorized_session(project, key)
    try:
        apps = google_request(session, cancel, "GET", f"{base}projects/{project}/webApps", explanations=explanations).get("apps", [])
        if not apps:
            raise ProvisionError("This project has no Web App yet. Add one in Firebase Console → Project settings → Your apps.")
        if len(apps) > 1:
            raise ProvisionError("This project has several Web Apps. Paste the configuration of the one E-Dash uses instead.")
        config = google_request(session, cancel, "GET", f"{base}{apps[0]['name']}/config", explanations=explanations)
    finally:
        session.close()
    missing = [name for name in CONFIG_KEYS if not _text(config.get(name))]
    if missing:
        raise ProvisionError(f"Google did not return {', '.join(missing)}. Paste the configuration from Firebase Console instead.")
    return {name: config[name] for name in CONFIG_KEYS}
