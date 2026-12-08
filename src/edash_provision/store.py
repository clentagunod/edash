"""Remember the central registry, tenants, preferences, and history between runs.

Only paths to service-account keys are stored, never their contents.
"""

from copy import deepcopy
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil

from .models import ProvisionError
from .validation import _unique_object, reject_secrets, validate_project

PACKAGE = Path(__file__).resolve().parent
HISTORY_LIMIT = 300
DEFAULTS = {
    "version": 1,
    "registry": {"projectId": "", "keyPath": "", "syncedAt": "", "rulesFingerprint": "", "deployedAt": ""},
    "registrationSource": {"endpoint": ""},
    "tenants": {},
    "history": [],
    "preferences": {"theme": "light", "textScale": 100, "reduceMotion": False, "dryRun": True, "schoolYear": "2026-2027", "structurePath": "", "lastPage": "dashboard"},
}
TENANT_DEFAULTS = {
    "schoolId": "", "officialId": "", "name": "", "nickname": "", "schoolType": "", "enabled": None, "keyPath": "", "source": "manual",
    "provisionedAt": "", "deployedAt": "", "rulesFingerprint": "", "rulesState": "", "checkedAt": "", "addedAt": "",
}


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def when(value: str) -> str:
    """A saved timestamp in local time."""
    if not value:
        return "Never"
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone().strftime("%d %b %Y, %I:%M %p")
    except ValueError:
        return value


def data_directory() -> Path:
    """Explicit override, then a portable `data` folder beside the app, then the user's profile."""
    override = os.environ.get("EDASH_PROVISION_DATA")
    if override:
        return Path(override).expanduser().resolve()
    portable = PACKAGE / "data"
    if portable.is_dir():
        return portable
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or Path.home() / "AppData/Local"
    else:
        base = os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share"
    return Path(base) / "EdashProvision"


def write_atomic(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    with temporary.open("w", encoding="utf-8") as stream:
        stream.write(text)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, path)


def _merged(defaults, value):
    """Fill missing or wrongly typed fields, so older or damaged files still load."""
    if not isinstance(value, dict):
        return deepcopy(defaults)
    result = deepcopy(value)
    for key, default in defaults.items():
        if isinstance(default, dict) and default:
            result[key] = _merged(default, result.get(key))
        elif key not in result or default is not None and type(result[key]) is not type(default):
            result[key] = deepcopy(default)
    return result


class Store:
    def __init__(self, folder: Path | None = None):
        self.folder = Path(folder) if folder else data_directory()
        self.path = self.folder / "state.json"
        self.backup = self.folder / "state.json.bak"
        self.warning = ""
        self.state = self._load()

    def _read(self, path: Path) -> dict:
        value = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=_unique_object)
        if not isinstance(value, dict) or value.get("version") != 1:
            raise ValueError("unsupported state")
        return value

    def _load(self) -> dict:
        value = {}
        if self.path.exists():
            try:
                value = self._read(self.path)
            except (OSError, ValueError, ProvisionError, RecursionError):
                # Keep the unreadable file for inspection; never overwrite it silently.
                try:
                    shutil.copy2(self.path, self.folder / f"state.damaged-{datetime.now():%Y%m%d-%H%M%S}.json")
                except OSError:
                    pass
                try:
                    value = self._read(self.backup)
                    self.warning = "Saved data was damaged, so the previous backup was restored. A copy of the damaged file was kept."
                except (OSError, ValueError, ProvisionError, RecursionError):
                    self.warning = "Saved data was damaged and no backup was available. A copy of the damaged file was kept."
        state = _merged(DEFAULTS, value)
        tenants = {}
        for project, tenant in state["tenants"].items():
            try:
                tenants[validate_project(project)] = _merged(TENANT_DEFAULTS, tenant)
            except ProvisionError:
                continue
        state["tenants"] = tenants
        state["history"] = [item for item in state["history"] if isinstance(item, dict)][-HISTORY_LIMIT:]
        return state

    def save(self) -> None:
        reject_secrets(self.state)
        try:
            if self.path.exists():
                try:
                    self._read(self.path)
                    shutil.copy2(self.path, self.backup)
                except (ValueError, ProvisionError, RecursionError):
                    pass  # Do not replace a good backup with a damaged file.
            write_atomic(self.path, json.dumps(self.state, indent=2, ensure_ascii=False))
        except OSError as exc:
            raise ProvisionError(f"Could not save app data to {self.folder}. Check that the folder is writable.") from exc

    # Central registry -------------------------------------------------------
    @property
    def registry(self) -> dict:
        return self.state["registry"]

    def set_registry(self, project: str, key_path: str) -> None:
        validate_project(project)
        if project in self.state["tenants"]:
            raise ProvisionError("That project is already saved as a tenant. The registry must be a separate project.")
        if project != self.registry["projectId"]:
            self.registry.update(deepcopy(DEFAULTS["registry"]))
        self.registry.update(projectId=project, keyPath=key_path)
        self.save()

    # Tenants ----------------------------------------------------------------
    @property
    def tenants(self) -> dict:
        return self.state["tenants"]

    def tenant(self, project: str) -> dict:
        return self.tenants[project]

    def sorted_tenants(self) -> list[tuple[str, dict]]:
        return sorted(self.tenants.items(), key=lambda item: (item[1]["name"] or item[0]).casefold())

    def set_tenant(self, project: str, save: bool = True, **fields) -> dict:
        validate_project(project)
        if project == self.registry["projectId"]:
            raise ProvisionError("That project is the central registry. A tenant must be a separate project.")
        entry = self.tenants.get(project)
        if entry is None:
            entry = self.tenants[project] = {**deepcopy(TENANT_DEFAULTS), "addedAt": now()}
        entry.update({key: value for key, value in fields.items() if key in TENANT_DEFAULTS})
        if save:
            self.save()
        return entry

    def remove_tenant(self, project: str) -> None:
        """Forget a tenant on this computer. The Firebase project is not affected."""
        self.tenants.pop(project, None)
        self.save()

    def merge_registry_schools(self, schools: list[dict]) -> tuple[int, int, int]:
        """Add or refresh tenants from the registry. Returns (added, updated, skipped).

        Local key paths and deployment history are kept, and nothing is removed.
        """
        added = updated = skipped = 0
        for school in schools:
            project = school.get("projectId", "")
            try:
                new = project not in self.tenants
                self.set_tenant(project, save=False, source="registry",
                                **{key: school[key] for key in ("schoolId", "officialId", "name", "nickname", "schoolType", "enabled")})
            except ProvisionError:
                skipped += 1
                continue
            added, updated = added + new, updated + (not new)
        self.registry["syncedAt"] = now()
        self.save()
        return added, updated, skipped

    # History and preferences --------------------------------------------------
    @property
    def preferences(self) -> dict:
        return self.state["preferences"]

    def set_preference(self, key: str, value) -> None:
        if self.preferences.get(key) != value:
            self.preferences[key] = value
            self.save()

    def record(self, action: str, project: str, status: str, summary: str) -> None:
        self.state["history"].append({"at": now(), "action": action, "project": project, "status": status, "summary": summary[:600]})
        del self.state["history"][:-HISTORY_LIMIT]
        self.save()

    # Generated registration files ------------------------------------------------
    @property
    def registrations_folder(self) -> Path:
        return self.folder / "registrations"

    def save_registration(self, value: dict) -> Path:
        reject_secrets(value)
        school_id = str(value.get("id", ""))
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,62}", school_id):
            raise ProvisionError("School id must be 2–63 lowercase letters, digits, or hyphens.")
        path = self.registrations_folder / f"{school_id}.json"
        try:
            write_atomic(path, json.dumps(value, indent=2, ensure_ascii=False) + "\n")
        except OSError as exc:
            raise ProvisionError(f"Could not save the registration to {path.parent}.") from exc
        return path

    def export_state(self, path: Path) -> None:
        try:
            write_atomic(path, json.dumps(self.state, indent=2, ensure_ascii=False))
        except OSError as exc:
            raise ProvisionError("Choose a writable location for the backup.") from exc

    def import_state(self, path: Path) -> None:
        try:
            value = self._read(path)
        except (OSError, ValueError, ProvisionError, RecursionError) as exc:
            raise ProvisionError("That file is not an Edash Provision backup.") from exc
        reject_secrets(value)
        self.save()
        shutil.copy2(self.path, self.backup)
        previous = self.path.read_text(encoding="utf-8")
        write_atomic(self.path, json.dumps(value, indent=2, ensure_ascii=False))
        try:
            self.state = self._load()
            self.save()
        except ProvisionError:
            write_atomic(self.path, previous)
            self.state = self._load()
            raise
