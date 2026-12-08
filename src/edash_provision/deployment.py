"""Deploy Firestore rules and indexes through Google REST APIs. No Node.js or Firebase CLI."""

from dataclasses import dataclass
import hashlib
import os
import re
import shlex
import subprocess
from threading import Event
from typing import Callable

from .google_api import ApiError, check_cancel, google_request
from .models import Plan, ProvisionError

RULES_API = "https://firebaserules.googleapis.com/v1"
FIRESTORE_API = "https://firestore.googleapis.com/v1"
RESOURCE_API = "https://cloudresourcemanager.googleapis.com/v1"

# Console role names, so a missing permission can be fixed without looking anything up.
ROLES = {
    "documents": ("Cloud Datastore User", "roles/datastore.user"),
    "rules": ("Firebase Rules Admin", "roles/firebaserules.admin"),
    "indexes": ("Cloud Datastore Index Admin", "roles/datastore.indexAdmin"),
}
PERMISSIONS = {
    "documents": ("datastore.databases.getMetadata", "datastore.entities.get", "datastore.entities.create", "datastore.entities.update"),
    "rules": ("firebaserules.releases.get", "firebaserules.releases.create", "firebaserules.releases.update",
              "firebaserules.rulesets.create", "firebaserules.rulesets.get"),
    "indexes": ("datastore.indexes.list", "datastore.indexes.create"),
}
# Only needed for the very first publication of a project's rules.
FIRST_RELEASE = "firebaserules.releases.create"


def display_command(command: list[str]) -> str:
    return subprocess.list2cmdline(command) if os.name == "nt" else shlex.join(command)


def redact_output(text: str) -> str:
    text = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", text)
    if re.search(r"private[_ -]?key|-----BEGIN|-----END|ya29\.", text, re.I):
        return "[Credential-related output hidden]"
    return re.sub(r"(?i)(Bearer\s+|access_token[\s\"':=]+|refresh_token[\s\"':=]+)\S+", r"\1[redacted]", text)


class OutputRedactor:
    """Hide complete PEM blocks even when they arrive on separate lines."""

    def __init__(self):
        self.in_key = False

    def line(self, text: str) -> str:
        if re.search(r"-----BEGIN [A-Z ]*PRIVATE KEY-----", text):
            self.in_key = True
        if self.in_key:
            if re.search(r"-----END [A-Z ]*PRIVATE KEY-----", text):
                self.in_key = False
            return "[Credential-related output hidden]"
        return redact_output(text)


def normalize_rules(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n").rstrip()


def rules_fingerprint(text: str) -> str:
    """Line-ending independent, so the same rules compare equal on every computer."""
    return hashlib.sha256(normalize_rules(text).encode("utf-8")).hexdigest()


class RulesClient:
    def __init__(self, project: str, session, cancel: Event):
        self.project, self.session, self.cancel = project, session, cancel
        self.release = f"projects/{project}/releases/cloud.firestore"

    def _request(self, method, path, payload=None):
        return google_request(self.session, self.cancel, method, f"{RULES_API}/{path}", payload, explanations={
            401: "Google credentials were rejected. Check that the service key is valid and has not been revoked.",
            403: "Permission denied for Firestore rules. Grant this service account Firebase Rules Admin (roles/firebaserules.admin) and ensure the Firebase Rules API is enabled.",
            404: "The rules resource was not found. Confirm that this is a Firebase project with Firestore set up.",
            429: "Google quota or rate limit reached. Wait before retrying.",
        })

    def current(self) -> str | None:
        """The published ruleset name, or None before the first publication."""
        try:
            return self._request("GET", self.release).get("rulesetName")
        except ApiError as exc:
            if exc.status == 404:
                return None
            raise

    def source(self, ruleset: str) -> str:
        files = self._request("GET", ruleset).get("source", {}).get("files", [])
        return "\n".join(item.get("content", "") for item in files)

    def matches(self, text: str) -> bool | None:
        """Whether the published rules equal `text`; None when nothing is published."""
        ruleset = self.current()
        return None if ruleset is None else rules_fingerprint(self.source(ruleset)) == rules_fingerprint(text)

    def deploy(self, text: str, log: Callable[[str], None]) -> str:
        text = normalize_rules(text) + "\n"
        previous = self.current()
        if previous and rules_fingerprint(self.source(previous)) == rules_fingerprint(text):
            log("RULES      Already up to date; nothing was published.")
            return "unchanged"
        check_cancel(self.cancel)
        try:
            # Google compiles the source here, so broken rules are never released.
            created = self._request("POST", f"projects/{self.project}/rulesets", {"source": {"files": [{"name": "firestore.rules", "content": text}]}})
        except ApiError as exc:
            if exc.status == 400:
                raise ProvisionError(f"The rules did not compile, so the published rules were not changed. {redact_output(exc.detail)[:1500]}") from exc
            raise
        ruleset = created.get("name", "")
        if not ruleset.startswith(f"projects/{self.project}/rulesets/"):
            raise ProvisionError("Google returned an unexpected ruleset. The published rules were not changed.")
        check_cancel(self.cancel)
        if previous is None:
            try:
                self._request("POST", f"projects/{self.project}/releases", {"name": self.release, "rulesetName": ruleset})
            except ApiError as exc:
                if exc.status != 409:  # Created by someone else since the check above.
                    raise
                self._publish(ruleset)
        else:
            self._publish(ruleset)
            log(f"RULES      Previous ruleset, kept by Firebase for rollback: {previous.rsplit('/', 1)[-1]}")
        if self.current() != ruleset:
            raise ProvisionError("The rules were uploaded, but the published release could not be confirmed. Check Firestore → Rules in Firebase Console.")
        log(f"RULES      Published {ruleset.rsplit('/', 1)[-1]}. Changes can take a few minutes to reach all clients.")
        return "published"

    def _publish(self, ruleset):
        self._request("PATCH", self.release, {"release": {"name": self.release, "rulesetName": ruleset}})


def index_key(group: str, index: dict) -> tuple:
    """Compare a requested index with Google's, which appends an implicit __name__ field."""
    fields = [(item.get("fieldPath"), item.get("order") or item.get("arrayConfig") or repr(item.get("vectorConfig")))
              for item in index.get("fields", [])]
    if len(fields) > 1 and fields[-1][0] == "__name__":
        last = fields[-2][1]
        if fields[-1][1] == (last if last in {"ASCENDING", "DESCENDING"} else "ASCENDING"):
            fields.pop()
    return group, index.get("queryScope", "COLLECTION"), tuple(fields)


class IndexClient:
    def __init__(self, project: str, session, cancel: Event):
        self.session, self.cancel = session, cancel
        self.database = f"{FIRESTORE_API}/projects/{project}/databases/(default)"

    def _request(self, method, path, payload=None, params=None):
        return google_request(self.session, self.cancel, method, self.database + path, payload, params=params, explanations={
            400: "Google rejected the index definition. Check collectionGroup, queryScope, and fields.",
            401: "Google credentials were rejected. Check that the service key is valid and has not been revoked.",
            403: "Permission denied for Firestore indexes. Grant this service account Cloud Datastore Index Admin (roles/datastore.indexAdmin).",
            404: "The (default) Firestore database was not found. Create it in Firebase Console first.",
            429: "Google quota or rate limit reached. Wait before retrying.",
        })

    def existing(self) -> dict[tuple, str]:
        found, token = {}, ""
        while True:
            page = self._request("GET", "/collectionGroups/-/indexes", params={"pageToken": token} if token else None)
            for index in page.get("indexes", []):
                match = re.search(r"/collectionGroups/([^/]+)/indexes/", index.get("name", ""))
                if match:
                    found[index_key(match[1], index)] = index.get("state", "")
            token = page.get("nextPageToken", "")
            if not token:
                return found

    def deploy(self, spec: dict, log: Callable[[str], None]) -> tuple[int, int]:
        """Create missing composite indexes. Existing indexes are never changed or deleted."""
        current = self.existing()
        created = kept = 0
        for index in spec["indexes"]:
            group = index["collectionGroup"]
            label = f"{group} ({', '.join(item['fieldPath'] for item in index['fields'])})"
            key = index_key(group, index)
            if key in current:
                kept += 1
                log(f"INDEX      Already exists: {label} · {current[key] or 'state unknown'}")
                if current[key] == "NEEDS_REPAIR":
                    log("WARNING    Google reports that this index needs repair. Delete and recreate it in Firebase Console.")
                continue
            check_cancel(self.cancel)
            try:
                self._request("POST", f"/collectionGroups/{group}/indexes",
                              {"queryScope": index.get("queryScope", "COLLECTION"), "fields": index["fields"]})
                created += 1
                log(f"INDEX      Creation started: {label}")
            except ApiError as exc:
                if exc.status != 409:
                    raise
                kept += 1
                log(f"INDEX      Already exists: {label}")
        return created, kept


@dataclass(frozen=True)
class AccessReport:
    verified: bool
    missing: tuple[str, ...]
    note: str = ""

    def problems(self) -> list[str]:
        result = []
        for area, names in PERMISSIONS.items():
            absent = [name for name in names if name in self.missing]
            if absent:
                title, role = ROLES[area]
                result.append(f"{area.capitalize()}: add the role “{title}” ({role}). Missing: {', '.join(absent)}")
        return result


def check_access(project: str, session, cancel: Event, areas) -> AccessReport:
    """Ask Google which permissions this identity has. Read-only."""
    wanted = [name for area in areas for name in PERMISSIONS[area]]
    reply = None
    try:
        reply = google_request(session, cancel, "POST", f"{RESOURCE_API}/projects/{project}:testIamPermissions", {"permissions": wanted},
                               explanations={401: "Google credentials were rejected. Check that the service key is valid and has not been revoked."})
    except ApiError as exc:
        if exc.status == 401:
            raise
    if reply is not None:
        granted = set(reply.get("permissions", []))
        missing = [name for name in wanted if name not in granted]
        note = ""
        if FIRST_RELEASE in missing and "firebaserules.releases.get" in granted and RulesClient(project, session, cancel).current():
            missing.remove(FIRST_RELEASE)
            note = "Rules were published before, so permission to create the first release is not needed."
        return AccessReport(True, tuple(missing), note)
    # The optional Cloud Resource Manager API is often disabled. Probe with harmless reads instead.
    missing = []
    probes = {"rules": ("firebaserules.releases.get", lambda: RulesClient(project, session, cancel).current()),
              "indexes": ("datastore.indexes.list", lambda: IndexClient(project, session, cancel).existing())}
    for area in areas:
        if area in probes:
            name, probe = probes[area]
            try:
                probe()
            except ApiError as exc:
                if exc.status != 403:
                    raise
                missing.append(name)
    return AccessReport(False, tuple(missing), "Only read access was checked. Write permissions could not be confirmed in advance because the optional Cloud Resource Manager API is disabled or unavailable.")


def require_access(report: AccessReport, log: Callable[[str], None]) -> None:
    if report.note:
        log("ACCESS     " + report.note)
    problems = report.problems()
    if problems:
        raise ProvisionError("This service account is missing permissions, so nothing was changed. Open Google Cloud Console → IAM, edit the account, and add the roles below. The same key keeps working.\n" + "\n".join("  • " + item for item in problems))
    log("ACCESS     Required permissions confirmed." if report.verified else "ACCESS     No missing read permission found.")


def deploy(plan: Plan, session, cancel: Event, log: Callable[[str], None]) -> dict:
    result = {}
    if plan.rules is not None:
        result["rules"] = RulesClient(plan.options.project, session, cancel).deploy(plan.rules, log)
        result["rules_fingerprint"] = rules_fingerprint(plan.rules)
    if plan.indexes is not None:
        created, kept = IndexClient(plan.options.project, session, cancel).deploy(plan.indexes, log)
        result.update(indexes_created=created, indexes_kept=kept)
        if created:
            log("INDEX      New indexes can take several minutes to build. Queries that need them fail until they are ready.")
    return result
