"""Background work, saved state, and the operations shared by all pages."""

import os
from pathlib import Path
from threading import Event

from PySide6.QtCore import QObject, QRunnable, Qt, QThreadPool, Signal, Slot

from ..deployment import AccessReport, OutputRedactor, RulesClient, check_access
from ..firestore import authorized_session
from ..models import Cancelled, Plan, ProvisionError
from ..registrations import Inbox, fetch_inbox
from ..registry import list_schools
from ..runner import run_plan
from ..secret_store import SecretStore
from ..store import Store, now
from ..validation import validate_service_account

READER_SECRET = "registrationReader"


def key_for(saved: str) -> Path | None:
    """The saved key path, or GOOGLE_APPLICATION_CREDENTIALS, or None for ADC."""
    value = saved.strip() or os.environ.get("GOOGLE_APPLICATION_CREDENTIALS", "")
    return Path(value).expanduser().resolve() if value else None


class _Job(QRunnable):
    class Signals(QObject):
        log = Signal(str)
        progress = Signal(object)
        done = Signal(object)
        failed = Signal(str, bool)

    def __init__(self, work):
        super().__init__()
        self.setAutoDelete(False)
        self.work, self.cancel, self.signals = work, Event(), _Job.Signals()

    def run(self):
        try:
            result = self.work(self)
        except Cancelled as exc:
            self.signals.failed.emit(str(exc), True)
        except ProvisionError as exc:
            self.signals.failed.emit(str(exc), False)
        except Exception as exc:  # Details could hold credentials; name only the kind of failure.
            self.signals.failed.emit(f"Unexpected local failure ({type(exc).__name__}). Verify any in-flight remote operation before retrying.", False)
        else:
            self.signals.done.emit(result)


class Controller(QObject):
    logged = Signal(str)
    toast = Signal(str, str)          # text, tone
    busy_changed = Signal(bool, str)  # busy, title
    data_changed = Signal()
    inbox_changed = Signal()
    navigate = Signal(str)

    def __init__(self, store: Store, secrets: SecretStore | None = None):
        super().__init__()
        self.store = store
        self.secrets = secrets or SecretStore(store.folder)
        self.redactor = OutputRedactor()
        self.pool = QThreadPool(self)
        self.pool.setMaxThreadCount(1)
        self.job: _Job | None = None
        self.title = ""
        self.callbacks = (None, None, None)
        self.inbox: Inbox | None = None
        self.inbox_error = ""
        self.inbox_loading = False

    # Jobs -------------------------------------------------------------------
    @property
    def busy(self) -> bool:
        return self.job is not None

    @Slot(str)
    def log(self, text: str) -> None:
        for line in str(text).splitlines():
            self.logged.emit(self.redactor.line(line))

    def start(self, title, work, done=None, failed=None, progress=None) -> bool:
        """Run `work(job)` off the UI thread. One job at a time keeps the log readable."""
        if self.busy:
            self.toast.emit(f"Wait for “{self.title}” to finish first.", "warn")
            return False
        job = self.job = _Job(work)
        self.title = title
        self.callbacks = (done, failed, progress)
        # Queued to this object's methods, so every callback runs on the UI thread.
        for signal, slot in ((job.signals.log, self.log), (job.signals.progress, self._on_progress), (job.signals.done, self._on_done), (job.signals.failed, self._on_failed)):
            signal.connect(slot, Qt.ConnectionType.QueuedConnection)
        self.log(f"── {title}")
        self.busy_changed.emit(True, title)
        self.pool.start(job)
        return True

    @Slot(object)
    def _on_progress(self, value):
        if self.callbacks[2]:
            self.callbacks[2](value)

    @Slot(object)
    def _on_done(self, result):
        self._finish(self.callbacks[0], result)

    @Slot(str, bool)
    def _on_failed(self, message, cancelled):
        self.log(("STOPPED: " if cancelled else "ERROR: ") + message)
        self.toast.emit("Stopped. Completed remote changes are retained." if cancelled else message.splitlines()[0][:240], "warn" if cancelled else "error")
        self._finish(self.callbacks[1], message, cancelled)

    def _finish(self, callback, *values):
        self.job, self.title, self.callbacks = None, "", (None, None, None)
        self.busy_changed.emit(False, "")
        if callback:
            try:
                callback(*values)
            except ProvisionError as exc:  # For example, app data could not be saved.
                self.log(f"ERROR: {exc}")
                self.toast.emit(str(exc), "error")

    def cancel(self) -> None:
        if self.job and not self.job.cancel.is_set():
            self.job.cancel.set()
            self.log("Cancellation requested. An in-flight request finishes first; completed changes cannot be undone.")

    def save(self, change) -> bool:
        """Apply a saved-data change and show a readable error when it fails."""
        try:
            change()
        except ProvisionError as exc:
            self.toast.emit(str(exc), "error")
            return False
        self.data_changed.emit()
        return True

    def _record(self, action, project, status, summary):
        try:
            self.store.record(action, project, status, summary)
        except ProvisionError as exc:
            self.toast.emit(str(exc), "error")

    # Registry and access ----------------------------------------------------
    def sync_registry(self, done=None, failed=None) -> bool:
        registry = self.store.registry
        if not registry["projectId"]:
            self.toast.emit("Set up the central registry first.", "warn")
            self.navigate.emit("registry")
            return False
        project, key = registry["projectId"], key_for(registry["keyPath"])

        def finished(schools):
            added, updated, skipped = self.store.merge_registry_schools(schools)
            text = f"{len(schools)} schools read: {added} added, {updated} refreshed" + (f", {skipped} skipped (no usable project ID)" if skipped else "")
            self.log(text)
            self._record("Sync registry", project, "ok", text)
            self.toast.emit(text, "warn" if skipped else "ok")
            self.data_changed.emit()
            if done:
                done()

        return self.start("Sync central registry", lambda job: list_schools(project, key, job.cancel), finished, failed)

    def check_access(self, project, key_path, kind, done=None) -> bool:
        key = key_for(key_path)

        def work(job):
            session = authorized_session(project, key)
            try:
                return check_access(project, session, job.cancel, ("documents", "rules") + (("indexes",) if kind == "tenant" else ()))
            finally:
                session.close()

        def finished(report: AccessReport):
            problems = report.problems()
            if report.note:
                self.log("ACCESS     " + report.note)
            for problem in problems:
                self.log("MISSING    " + problem)
            if not problems:
                self.log("ACCESS     All checked permissions are available.")
            self._record("Check access", project, "warn" if problems else "ok", "; ".join(problems) or "Permissions available")
            self.toast.emit("Roles are missing. See the details." if problems else "This service account is ready." if report.verified else "Read access works. Write access is confirmed during deployment.",
                            "warn" if problems else "ok")
            self.data_changed.emit()
            if done:
                done(report)

        return self.start(f"Check access · {project}", work, finished)

    # Registrations ----------------------------------------------------------
    @property
    def reader_configured(self) -> bool:
        return bool(self.store.state["registrationSource"]["endpoint"] and self.secrets.get(READER_SECRET))

    def refresh_inbox(self) -> bool:
        endpoint, secret = self.store.state["registrationSource"]["endpoint"], self.secrets.get(READER_SECRET)

        def finished(inbox: Inbox):
            self.inbox, self.inbox_error, self.inbox_loading = inbox, "", False
            self.log(f"Received {len(inbox.registrations)} completed registrations and {len(inbox.requests)} requests.")
            self.inbox_changed.emit()

        def failed(message, cancelled):
            self.inbox_error, self.inbox_loading = ("" if cancelled else message), False
            self.inbox_changed.emit()

        if not self.start("Load registrations", lambda job: fetch_inbox(endpoint, secret, job.cancel), finished, failed):
            return False
        self.inbox_loading = True
        self.inbox_changed.emit()
        return True

    def pending_registrations(self) -> list[dict]:
        if not self.inbox:
            return []
        known = {tenant["officialId"] for tenant in self.store.tenants.values() if tenant["officialId"] and tenant["source"] == "registry"}
        return [row for row in self.inbox.registrations if row.get("officialSchoolId") not in known and row.get("status") not in {"Ready", "Rejected"}]

    def is_registered(self, row: dict) -> bool:
        official = row.get("officialSchoolId")
        return bool(official) and any(tenant["officialId"] == official and tenant["source"] == "registry" for tenant in self.store.tenants.values())

    # Plans ------------------------------------------------------------------
    def run(self, plan: Plan, dry_run: bool, done=None) -> bool:
        project = plan.options.project
        action = {"register": "Register school", "tenant": "Provision tenant", "deploy": "Deploy"}[plan.options.mode]

        def finished(result):
            if dry_run:
                self._record(action + " (dry run)", project, "ok", "Validated locally")
                self.toast.emit("Dry run passed. Nothing was changed.", "ok")
            else:
                self._applied(plan, result)
                self._record(action, project, "ok", describe(result))
                self.toast.emit(f"{action} finished. {describe(result)}", "ok")
            self.data_changed.emit()
            if done:
                done(result)

        def failed(message, cancelled):
            self._record(action, project, "warn" if cancelled else "error", message)
            self.data_changed.emit()

        title = f"{action}{' · dry run' if dry_run else ''} · {project}"
        return self.start(title, lambda job: run_plan(plan, dry_run=dry_run, log=job.signals.log.emit, cancel=job.cancel), finished, failed)

    def _applied(self, plan: Plan, result: dict) -> None:
        options = plan.options
        stamps = {}
        if "rules" in result:
            stamps.update(rulesFingerprint=result["rules_fingerprint"], deployedAt=now())
        if options.target_kind == "registry":
            self.store.registry.update(stamps)
            if options.mode == "register":
                document = plan.documents[0]
                config = document.data["firebaseConfig"]
                info = document.data.get("schoolInfo", {})
                # Keep a key path that was already chosen for this tenant.
                self.store.set_tenant(config["projectId"], source="registry", schoolId=document.path.rsplit("/", 1)[-1], name=document.data["name"],
                                      nickname=document.data["nickname"], schoolType=document.data.get("schoolType", "ES"), enabled=True, officialId=str(info.get("id", "")))
            else:
                self.store.save()
            return
        if "indexes_created" in result or "rules" in result:
            stamps["deployedAt"] = now()
        if "rules" in result:
            stamps.update(rulesState="current", checkedAt=now())
        if options.mode == "tenant":
            stamps["provisionedAt"] = now()
        self.store.set_tenant(options.project, **stamps)

    def run_many(self, plans: list[Plan], dry_run: bool, progress, done=None) -> bool:
        """Deploy to several projects. One failure does not stop the others."""

        def work(job):
            outcomes = []
            for plan in plans:
                project = plan.options.project
                job.signals.progress.emit((project, "running", ""))
                try:
                    result = run_plan(plan, dry_run=dry_run, log=job.signals.log.emit, cancel=job.cancel)
                    outcomes.append((plan, "ok", result, ""))
                    job.signals.progress.emit((project, "ok", "Dry run passed" if dry_run else describe(result)))
                except Cancelled as exc:
                    outcomes.append((plan, "warn", {}, str(exc)))
                    job.signals.log.emit(f"STOPPED: {project}: {exc}")
                    job.signals.progress.emit((project, "warn", "Stopped"))
                    break
                except ProvisionError as exc:
                    outcomes.append((plan, "error", {}, str(exc)))
                    job.signals.log.emit(f"ERROR: {project}: {exc}")
                    job.signals.progress.emit((project, "error", str(exc)))
            return outcomes

        def finished(outcomes):
            for plan, status, result, message in outcomes:
                if status == "ok" and not dry_run:
                    self._applied(plan, result)
                self._record("Deploy (dry run)" if dry_run else "Deploy", plan.options.project, status, message or ("Validated locally" if dry_run else describe(result)))
            good = sum(status == "ok" for _, status, _, _ in outcomes)
            self.toast.emit(f"{good} of {len(plans)} projects {'validated' if dry_run else 'deployed'}.", "ok" if good == len(plans) else "warn")
            self.data_changed.emit()
            if done:
                done()

        return self.start(f"Deploy to {len(plans)} project{'s' if len(plans) != 1 else ''}{' · dry run' if dry_run else ''}", work, finished, progress=progress)

    def check_rules(self, targets, texts, progress, done=None) -> bool:
        """Compare published rules with the selected ones. Read-only.

        targets: (project, key path, kind); texts: rules by kind.
        """

        def work(job):
            states = {}
            for project, key_path, kind in targets:
                job.signals.progress.emit((project, "running", ""))
                try:
                    session = authorized_session(project, key_for(key_path))
                    try:
                        matches = RulesClient(project, session, job.cancel).matches(texts[kind])
                    finally:
                        session.close()
                    states[project] = {None: "none", True: "current", False: "outdated"}[matches]
                    job.signals.progress.emit((project, "ok" if matches else "warn", {"none": "Not published", "current": "Up to date", "outdated": "Outdated"}[states[project]]))
                except Cancelled:
                    raise
                except ProvisionError as exc:
                    job.signals.log.emit(f"ERROR: {project}: {exc}")
                    job.signals.progress.emit((project, "error", str(exc)))
            return states

        def finished(states):
            for project, state in states.items():
                if project in self.store.tenants:
                    self.store.set_tenant(project, save=False, rulesState=state, checkedAt=now())
            self.store.save()
            outdated = sum(state != "current" for state in states.values())
            failed = len(targets) - len(states)
            parts = [f"{outdated} need an update" if outdated else "All checked rules are up to date"]
            if failed:
                parts.append(f"{failed} could not be checked")
            self.toast.emit(" · ".join(parts), "warn" if outdated or failed else "ok")
            self.data_changed.emit()
            if done:
                done()

        return self.start("Check published rules", work, finished, progress=progress)


def describe(result: dict) -> str:
    parts = []
    if "created" in result:
        parts.append(f"{result['created']} documents saved, {result['skipped']} preserved")
    if "rules" in result:
        parts.append("rules published" if result["rules"] == "published" else "rules already up to date")
    if "indexes_created" in result:
        parts.append(f"{result['indexes_created']} index{'' if result['indexes_created'] == 1 else 'es'} created, {result['indexes_kept']} already there")
    return "; ".join(parts) or "Done"


def key_status(path: str, project: str) -> tuple[str, str]:
    """A short label and tone for a saved key path. Reads only the key's shape."""
    if not path:
        return ("No key file", "none")
    try:
        validate_service_account(Path(path).expanduser(), project)
        return ("Key ready", "ok")
    except ProvisionError:
        return ("Key missing" if not Path(path).expanduser().is_file() else "Wrong key", "error")

