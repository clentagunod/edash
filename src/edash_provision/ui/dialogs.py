"""Dialogs: confirmation, JSON editing, tenants, provisioning, and registration preparation."""

import json
from pathlib import Path

from PySide6.QtCore import Qt
from PySide6.QtWidgets import QDialog, QFileDialog, QHBoxLayout, QPlainTextEdit, QScrollArea, QVBoxLayout, QWidget

from ..models import ASSETS, Options, ProvisionError
from ..registrations import SCHOOL_TYPE_NAMES, build_registration, parse_firebase_config, school_type, suggest_id
from ..registry import CONFIG_KEYS, fetch_web_config
from ..store import when, write_atomic
from ..validation import _unique_object, prepare_plan, read_json, reject_secrets, validate_project, validate_registration, validate_service_account, validate_year
from .controller import key_for
from .theme import THEME
from .widgets import JSON_FILES, Button, Choice, Field, Icon, Switch, TONES, card, text_label


class Dialog(QDialog):
    """A titled dialog with a scrolling body, inline error, and a button row."""

    def __init__(self, parent, title, text="", width=560, height=0):
        super().__init__(parent)
        self.setWindowTitle(title)
        self.setModal(True)
        outer = QVBoxLayout(self)
        outer.setContentsMargins(0, 0, 0, 0)
        outer.setSpacing(0)
        self.scroll = QScrollArea()
        self.scroll.setWidgetResizable(True)
        self.scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        holder = QWidget()
        holder.setObjectName("PageBody")
        self.body = QVBoxLayout(holder)
        self.body.setContentsMargins(26, 24, 26, 18)
        self.body.setSpacing(14)
        self.scroll.setWidget(holder)
        outer.addWidget(self.scroll, 1)
        title_label = text_label(title, "title")
        self.body.addWidget(title_label)
        if text:
            self.body.addWidget(text_label(text, "soft"))
        footer = QWidget()
        footer.setObjectName("Footer")
        footer.setAttribute(Qt.WidgetAttribute.WA_StyledBackground)
        column = QVBoxLayout(footer)
        column.setContentsMargins(26, 12, 26, 14)
        self.error = text_label("", "error")
        self.error.hide()
        column.addWidget(self.error)
        self.buttons = QHBoxLayout()
        self.buttons.setSpacing(8)
        self.buttons.addStretch()
        column.addLayout(self.buttons)
        outer.addWidget(footer)
        screen = (parent.screen() if parent else self.screen()).availableGeometry()
        self.setMinimumWidth(min(THEME.px(420), screen.width() - 60))
        self._size = (min(THEME.px(width), screen.width() - 60), THEME.px(height) if height else 0, screen.height() - 90)

    def add_button(self, text, kind="secondary", action=None):
        button = Button(text, kind)
        button.setAutoDefault(kind == "primary")
        button.clicked.connect(action or self.reject)
        self.buttons.addWidget(button)
        return button

    def fail(self, message):
        self.error.setText(str(message))
        self.error.setVisible(bool(message))

    def showEvent(self, event):
        width, height, limit = self._size
        if not height:
            self.resize(width, 200)
            self.scroll.widget().layout().activate()
            height = self.scroll.widget().layout().heightForWidth(width) if self.scroll.widget().layout().hasHeightForWidth() else self.scroll.widget().sizeHint().height()
            height += THEME.px(76)
        self.resize(width, min(height, limit))
        if self.parentWidget():
            center = self.parentWidget().window().frameGeometry().center()
            self.move(center - self.rect().center())
        super().showEvent(event)


def confirm(parent, title, text, details="", action="Continue", danger=False) -> bool:
    dialog = Dialog(parent, title, text)
    if details:
        box = QPlainTextEdit(details)
        box.setObjectName("Code")
        box.setReadOnly(True)
        box.setMinimumHeight(THEME.px(min(280, 60 + 19 * details.count("\n"))))
        dialog.body.addWidget(box)
    dialog.body.addStretch()
    cancel = dialog.add_button("Cancel")
    dialog.add_button(action, "danger" if danger else "primary", dialog.accept).setAutoDefault(False)
    cancel.setFocus()
    return dialog.exec() == QDialog.DialogCode.Accepted


def confirm_live(parent, plans) -> bool:
    """Every remote change is reviewed here first."""
    text = "This changes live Firebase projects. Published rules are replaced for every user of the project. Existing indexes are never deleted."
    if any(plan.options.mode == "register" for plan in plans):
        text = "This saves the school to the live central registry and enables it, so its public details appear on the school selection page."
    elif any(plan.options.mode == "tenant" for plan in plans):
        text = "This writes to a live tenant project. Documents that already exist are preserved. Selected rules replace the published rules."
    return confirm(parent, "Review live changes", text, "\n\n".join(plan.summary() for plan in plans), "Apply live changes", danger=True)


class AccessDialog(Dialog):
    def __init__(self, parent, project, report):
        problems = report.problems()
        super().__init__(parent, "Service account access", project)
        ink, soft = TONES["warn" if problems else "ok"]
        self.body.addWidget(Icon("alert" if problems else "check", ink, 24, soft))
        self.body.addWidget(text_label("Add these roles, then try again" if problems else "No missing permissions found", "heading"))
        for problem in problems:
            box = card("", problem)
            self.body.addWidget(box)
        if problems:
            self.body.addWidget(text_label("Google Cloud Console → IAM & Admin → IAM → pencil icon beside this service account → Add another role → Save. Wait a few minutes. The same JSON key keeps working.", "soft"))
        if report.note:
            self.body.addWidget(text_label(report.note, "faint"))
        self.body.addStretch()
        self.add_button("Close", "primary", self.accept)


class JsonEditor(Dialog):
    """Edit JSON text and save it as a separate file outside the bundled assets."""

    def __init__(self, parent, title, value, filename):
        super().__init__(parent, title, "Saved to a file you choose. Private keys and passwords are rejected.", width=820, height=680)
        self.filename, self.path = filename, None
        self.editor = QPlainTextEdit(json.dumps(value, indent=2, ensure_ascii=False))
        self.editor.setObjectName("Code")
        self.editor.setLineWrapMode(QPlainTextEdit.LineWrapMode.NoWrap)
        self.editor.setAccessibleName("JSON text")
        self.body.addWidget(self.editor, 1)
        self.editor.textChanged.connect(lambda: self.fail(""))
        self.add_button("Cancel")
        self.add_button("Save as…", "primary", self.save)

    def value(self) -> dict:
        try:
            value = json.loads(self.editor.toPlainText(), object_pairs_hook=_unique_object)
        except json.JSONDecodeError as exc:
            raise ProvisionError(f"Invalid JSON at line {exc.lineno}, column {exc.colno}.") from exc
        except RecursionError as exc:
            raise ProvisionError("JSON nesting is too deep.") from exc
        if not isinstance(value, dict):
            raise ProvisionError("JSON must contain one object.")
        reject_secrets(value)
        return value

    def save(self):
        try:
            value = self.value()
            path, _ = QFileDialog.getSaveFileName(self, "Save JSON", self.filename, JSON_FILES)
            if not path:
                return
            if Path(path).resolve().is_relative_to(ASSETS.resolve()):
                raise ProvisionError("Save a separate copy outside the bundled assets folder.")
            write_atomic(Path(path), json.dumps(value, indent=2, ensure_ascii=False) + "\n")
        except (ProvisionError, OSError) as exc:
            self.fail(exc if isinstance(exc, ProvisionError) else "Choose a writable file location.")
            return
        self.path = Path(path)
        self.accept()


class TenantDialog(Dialog):
    def __init__(self, parent, controller, project=""):
        super().__init__(parent, "Edit tenant" if project else "Add tenant", "Only the location of the key file is remembered. The key itself stays where it is.")
        self.controller, self.original = controller, project
        entry = controller.store.tenants.get(project, {})
        self.project = Field("Tenant project ID", "Firebase Console → Project settings → Project ID", project, "school-project-id")
        self.project.edit.setEnabled(not project)
        self.name = Field("School name", value=entry.get("name", ""))
        self.kind = Choice("School type", [("", "Not set"), *SCHOOL_TYPE_NAMES.items()], entry.get("schoolType", ""))
        self.key = Field("Service account key", "Leave blank to use Application Default Credentials.", entry.get("keyPath", ""), r"C:\secure\school-key.json", JSON_FILES)
        for widget in (self.project, self.name, self.kind, self.key):
            self.body.addWidget(widget)
        self.body.addStretch()
        self.add_button("Cancel")
        self.add_button("Save tenant", "primary", self.save)

    def save(self):
        project = self.project.text()
        try:
            validate_project(project)
            if not self.original and project in self.controller.store.tenants:
                raise ProvisionError("That tenant is already saved.")
        except ProvisionError as exc:
            self.project.set_error(str(exc))
            return
        if self.key.text():
            try:
                validate_service_account(Path(self.key.text()).expanduser(), project)
            except ProvisionError as exc:
                self.key.set_error(str(exc))
                return
        fields = {"name": self.name.text(), "keyPath": self.key.text()}
        # An unset type stays unset; the registry supplies it during a sync.
        if self.kind.value():
            fields["schoolType"] = self.kind.value()
        if self.controller.save(lambda: self.controller.store.set_tenant(project, **fields)):
            self.accept()


class ProvisionDialog(Dialog):
    """Create the missing tenant documents, with optional rules and indexes."""

    def __init__(self, parent, controller, project):
        entry = controller.store.tenant(project)
        super().__init__(parent, "Provision tenant", f"{entry['name'] or project} · {project}", width=620)
        self.controller, self.project, self.plan = controller, project, None
        preferences = controller.store.preferences
        self.year = Field("School year", "An existing current school year is kept.", preferences["schoolYear"])
        self.body.addWidget(self.year)
        self.structure = Choice("Structure", [("default", "Default structure (all school types)"), ("custom", "Custom JSON file")],
                                "custom" if preferences["structurePath"] else "default",
                                "ES, JHS, JHS+SHS, and SHS use the same database structure. NLPA is only a display name on high school pages.")
        self.file = Field("Custom structure file", value=preferences["structurePath"], browse=JSON_FILES)
        self.file.setVisible(self.structure.value() == "custom")
        self.structure.changed.connect(lambda: self.file.setVisible(self.structure.value() == "custom"))
        self.rules, self.indexes = Switch("Deploy tenant rules"), Switch("Deploy indexes")
        self.rules.setChecked(True)
        self.indexes.setChecked(True)
        self.admin = Switch("Add the first School Admin profile")
        self.uid = Field("Firebase Auth UID", "The account must already exist in Authentication → Users.")
        self.email = Field("Admin email")
        self.admin_name = Field("Admin name", value="School Administrator")
        for widget in (self.structure, self.file, self.rules, self.indexes, self.admin, self.uid, self.email, self.admin_name):
            self.body.addWidget(widget)
        for widget in (self.uid, self.email, self.admin_name):
            widget.hide()
            self.admin.toggled.connect(widget.setVisible)
        self.dry = Switch("Dry run: check locally, change nothing")
        self.dry.setChecked(preferences["dryRun"])
        self.body.addWidget(self.dry)
        self.body.addStretch()
        self.add_button("Cancel")
        self.go = self.add_button("", "primary", self.submit)
        self.dry.toggled.connect(self._label)
        self._label()

    def _label(self):
        self.go.setText("Run dry run" if self.dry.isChecked() else "Review and provision")
        self.go.updateGeometry()

    def options(self) -> Options:
        entry = self.controller.store.tenant(self.project)
        custom = self.structure.value() == "custom"
        if custom and not self.file.text():
            raise ProvisionError("Choose the custom structure file, or use the default structure.")
        admin = self.admin.isChecked()
        return Options("tenant", self.project, Path(self.file.text()).expanduser().resolve() if custom else None, key_for(entry["keyPath"]),
                       validate_year(self.year.text()), self.rules.isChecked(), self.indexes.isChecked(),
                       self.uid.text() if admin else "", self.email.text() if admin else "", self.admin_name.text() if admin else "School Administrator")

    def submit(self):
        try:
            options = self.options()
            if self.admin.isChecked() and not options.admin_uid:
                raise ProvisionError("Enter the Firebase Auth UID, or turn off the School Admin profile.")
            plan = prepare_plan(options)
        except (ProvisionError, OSError, ValueError) as exc:
            self.fail(exc)
            return
        dry = self.dry.isChecked()
        if not dry and not confirm_live(self, [plan]):
            return
        preferences = self.controller.store.preferences
        preferences.update(schoolYear=options.school_year, structurePath=str(options.source or ""), dryRun=dry)
        if not self.controller.save(self.controller.store.save):
            return
        if self.controller.run(plan, dry):
            self.accept()
            self.controller.navigate.emit("activity")


class RegistrationDialog(Dialog):
    """Turn one sheet submission into a registration JSON, then save or register it."""

    def __init__(self, parent, controller, record):
        super().__init__(parent, "Prepare registration", f"{record.get('name', '')} · School ID {record.get('officialSchoolId', '')}", width=780, height=760)
        self.controller, self.record = controller, record
        tenants = controller.store.tenants
        taken = {entry["schoolId"] for entry in tenants.values() if entry["schoolId"]}

        source = card("From the registration sheet", "These details are filled in for you.")
        for label, key in (("Submitted", "submittedAt"), ("Contact", "contactName"), ("Contact role", "contactRole"), ("Contact email", "contactEmail"), ("Contact phone", "contactPhone"),
                           ("School head", "headName"), ("Division", "divisionOffice"), ("Media folder", "driveLink")):
            row = QHBoxLayout()
            name = text_label(label, "label", wrap=False)
            name.setFixedWidth(THEME.px(120))
            row.addWidget(name, 0, Qt.AlignmentFlag.AlignTop)
            value = text_label((when(record[key]) if key == "submittedAt" else record[key]) if record.get(key) else "Not provided", "soft")
            value.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
            row.addWidget(value, 1)
            source.body.addLayout(row)
        source.body.addWidget(text_label("Contact person and media folder are for your team only. They are not added to the public registration.", "faint"))
        self.body.addWidget(source)

        setup = card("Added by your team")
        self.school_id = Field("School web ID", "Permanent. Lowercase letters, digits, and hyphens.", suggest_id(record, taken))
        detected = school_type(record)
        self.kind = Choice("School type", [("", "Choose…"), *SCHOOL_TYPE_NAMES.items()], detected,
                           "" if detected else "The submission has no school type. Confirm it with the school.")
        self.logo = Field("Logo", "A website path such as /assets/schools/ES/name/logo.webp, or an HTTPS image URL.", "/assets/edash/edash.webp")
        self.video = Field("Video (optional)", "A website path or HTTPS video URL. Drive folder links do not play.")
        self.audit = Field("Audit log URL (optional)", "The tenant's Apps Script /exec URL.")
        self.feedback = Field("Feedback URL (optional)")
        self.eduai = Switch("Allow EduAI for this school")
        for widget in (self.school_id, self.kind, self.logo, self.video, self.audit, self.feedback, self.eduai):
            setup.body.addWidget(widget)
        self.body.addWidget(setup)

        firebase = card("Tenant Firebase project", "Paste the Web App configuration from Firebase Console → Project settings → Your apps, or fetch it with the tenant's key.")
        self.tenant = Choice("Saved tenant", [("", "Choose to fetch…"), *((project, f"{entry['name'] or project} · {project}") for project, entry in controller.store.sorted_tenants())], self._match())
        self.fetch = Button("Fetch configuration", icon="refresh")
        self.fetch.clicked.connect(self._fetch)
        firebase.body.addWidget(self.tenant)
        firebase.body.addWidget(self.fetch)
        self.config = QPlainTextEdit()
        self.config.setObjectName("Code")
        self.config.setAccessibleName("Firebase Web App configuration")
        self.config.setPlaceholderText('const firebaseConfig = {\n  apiKey: "…",\n  authDomain: "…",\n  projectId: "…",\n  …\n};')
        self.config.setMinimumHeight(THEME.px(170))
        firebase.body.addWidget(self.config)
        self.body.addWidget(firebase)
        self.dry = Switch("Dry run: check locally, change nothing")
        self.dry.setChecked(controller.store.preferences["dryRun"])
        self.body.addWidget(self.dry)

        self.add_button("Cancel")
        self.add_button("Preview JSON", action=self.preview)
        self.add_button("Save JSON", action=self.save)
        self.go = self.add_button("Check registration", "primary", self.register)
        self.dry.toggled.connect(self._label)
        self._label()

    def _label(self):
        self.go.setText("Check registration" if self.dry.isChecked() else "Review and register")
        self.go.updateGeometry()

    def _match(self):
        official = self.record.get("officialSchoolId")
        return next((project for project, entry in self.controller.store.tenants.items() if official and entry["officialId"] == official), "")

    def _fetch(self):
        project = self.tenant.value()
        if not project:
            self.fail("Choose a saved tenant to fetch from, or paste the configuration.")
            return
        key = key_for(self.controller.store.tenant(project)["keyPath"])
        self.fail("")

        def finished(config=None, message=""):
            try:
                self.fetch.set_loading(False)
                self.fetch.setEnabled(True)
                if config:
                    self.config.setPlainText(json.dumps(config, indent=2))
                self.fail(message)
            except RuntimeError:
                pass  # The dialog was closed while the request was running.

        if self.controller.start("Fetch Web App configuration", lambda job: fetch_web_config(project, key, job.cancel), finished, lambda message, _: finished(None, message)):
            self.fetch.set_loading(True)
            self.fetch.setEnabled(False)

    def build(self, require_config=True) -> dict:
        text = self.config.toPlainText()
        config = parse_firebase_config(text) if text.strip() or require_config else {name: "" for name in CONFIG_KEYS}
        return build_registration(self.record, school_id=self.school_id.text(), type_code=self.kind.value(), firebase_config=config, logo_url=self.logo.text(),
                                  video_url=self.video.text(), can_use_eduai=self.eduai.isChecked(), audit_url=self.audit.text(), feedback_url=self.feedback.text())

    def preview(self):
        try:
            value = self.build(require_config=False)
        except ProvisionError as exc:
            self.fail(exc)
            return
        self.fail("")
        JsonEditor(self, "Registration JSON", value, f"{value['id'] or 'school'}.json").exec()

    def validated(self) -> dict:
        value = self.build()
        # Same checks as a real registration, including the separate-project rule.
        validate_registration(value, self.controller.store.registry["projectId"] or "central-registry")
        owner = next((entry for entry in self.controller.store.tenants.values() if entry["schoolId"] == value["id"] and entry["source"] == "registry"), None)
        if owner and owner["officialId"] and owner["officialId"] != self.record.get("officialSchoolId"):
            raise ProvisionError(f"The web ID “{value['id']}” already belongs to {owner['name']}. Registering it again would overwrite that school.")
        return value

    def _store(self) -> Path | None:
        try:
            return self.controller.store.save_registration(self.validated())
        except ProvisionError as exc:
            self.fail(exc)
            return None

    def save(self):
        path = self._store()
        if path:
            self.fail("")
            self.controller.toast.emit(f"Saved to {path}", "ok")
            self.accept()

    def register(self):
        registry = self.controller.store.registry
        if not registry["projectId"]:
            self.fail("Set up the central registry on the Registry page first. You can save the JSON now.")
            return
        dry = self.dry.isChecked()
        if not dry and not registry["syncedAt"]:
            self.fail("Sync the registry on the Registry page first, so an existing school with the same web ID is not overwritten.")
            return
        path = self._store()
        if not path:
            return
        try:
            plan = prepare_plan(Options("register", registry["projectId"], path, key_for(registry["keyPath"])))
        except (ProvisionError, OSError) as exc:
            self.fail(exc)
            return
        if not dry and not confirm_live(self, [plan]):
            return
        if self.controller.run(plan, dry):
            self.accept()
            self.controller.navigate.emit("activity")


def load_json(path: Path) -> dict:
    value, _ = read_json(path)
    reject_secrets(value)
    return value

