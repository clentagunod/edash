"""The seven workspace pages."""

from datetime import datetime
from pathlib import Path

from PySide6.QtCore import QUrl
from PySide6.QtGui import QDesktopServices, QGuiApplication
from PySide6.QtWidgets import QFileDialog, QGridLayout, QHBoxLayout, QPlainTextEdit, QStackedWidget, QTableWidgetItem, QVBoxLayout, QWidget

from ..cli import command_for, doctor
from ..deployment import display_command
from ..models import ASSETS, Options, ProvisionError
from ..registrations import school_type, validate_endpoint
from ..store import when
from ..validation import prepare_plan, read_rules, validate_project, validate_service_account
from .. import __version__
from .controller import READER_SECRET, Controller, key_for, key_status
from .dialogs import AccessDialog, JsonEditor, ProvisionDialog, RegistrationDialog, TenantDialog, confirm, confirm_live, load_json
from .theme import SCALES, THEME
from .widgets import (JSON_FILES, Button, Choice, EmptyState, Field, Icon, ScrollPage, Segmented, Skeleton, Spinner, StatTile, Switch, TONES, Table, card, flow,
                      text_label)

ENTRY = Path(__file__).resolve().parents[1]
RULE_LABELS = {"current": ("Up to date", "ok"), "outdated": ("Outdated", "warn"), "none": ("Not published", "warn"), "": ("Not checked", "none")}
SHEET_TONES = {"Awaiting setup": "warn", "In setup": "info", "Ready": "ok", "Pending": "warn", "Invited": "info", "Rejected": "error"}
STATUS = {"ok": ("Done", "ok"), "warn": ("Attention", "warn"), "error": ("Failed", "error")}


def type_name(code: str) -> str:
    return {"ES": "ES", "JHS": "JHS", "JHS_SHS": "JHS + SHS", "SHS": "SHS"}.get(code, "Not set")


class Page(ScrollPage):
    def __init__(self, controller: Controller, title, subtitle, *actions):
        super().__init__(title, subtitle, *actions)
        self.controller, self.store = controller, controller.store
        controller.data_changed.connect(self.refresh)
        controller.inbox_changed.connect(self.refresh)

    def refresh(self):
        pass


class DashboardPage(Page):
    def __init__(self, controller):
        super().__init__(controller, "Dashboard", "Your schools, registrations, and deployments at a glance.")
        self.grid = QGridLayout()
        self.grid.setSpacing(14)
        self.tiles, self.columns = {}, 0
        for key, icon, title, page in (("registry", "database", "Central registry", "registry"), ("tenants", "school", "School tenants", "tenants"),
                                       ("inbox", "inbox", "Awaiting setup", "registrations"), ("rules", "shield", "Rules to update", "deploy")):
            tile = self.tiles[key] = StatTile(icon, title)
            tile.clicked.connect(lambda name=page: controller.navigate.emit(name))
        self._tile_columns()
        THEME.changed.connect(self._tile_columns)
        self.column.addLayout(self.grid)
        self.steps_card = card("Get started")
        self.steps = QVBoxLayout()
        self.steps.setSpacing(4)
        self.steps_card.body.addLayout(self.steps)
        self.column.addWidget(self.steps_card)
        self.recent_card = card("Recent activity")
        self.recent = QVBoxLayout()
        self.recent.setSpacing(10)
        self.recent_card.body.addLayout(self.recent)
        self.column.addWidget(self.recent_card)
        self.column.addStretch()
        self.refresh()

    def _tile_columns(self):
        fit = self.width() // THEME.px(210)
        columns = 4 if fit >= 4 else 2 if fit >= 2 else 1
        if columns == self.columns:
            return
        self.columns = columns
        for number, tile in enumerate(self.tiles.values()):
            self.grid.removeWidget(tile)
            self.grid.addWidget(tile, number // columns, number % columns)
        for column in range(4):
            self.grid.setColumnStretch(column, 1 if column < columns else 0)

    def resizeEvent(self, event):
        self._tile_columns()
        super().resizeEvent(event)

    @staticmethod
    def _clear(layout):
        while layout.count():
            item = layout.takeAt(0)
            if item.widget():
                item.widget().deleteLater()

    def refresh(self):
        registry, tenants, inbox = self.store.registry, self.store.tenants, self.controller.inbox
        self.tiles["registry"].set("Connected" if registry["projectId"] else "—", registry["projectId"] or "Not set up yet")
        linked = sum(tenant["source"] == "registry" for tenant in tenants.values())
        self.tiles["tenants"].set(len(tenants), f"{linked} from the registry" if tenants else "None saved yet")
        self.tiles["inbox"].set("—" if inbox is None else len(self.controller.pending_registrations()), "Not loaded yet" if inbox is None else "From the registration sheet")
        outdated = sum(tenant["rulesState"] in {"outdated", "none"} for tenant in tenants.values())
        unchecked = sum(not tenant["rulesState"] for tenant in tenants.values())
        self.tiles["rules"].set("—" if tenants and unchecked == len(tenants) else outdated, f"{unchecked} not checked" if unchecked else "Compared with your rules")

        steps = [
            (bool(registry["projectId"]), "Connect the central registry", "Project ID and service-account key", "registry"),
            (bool(registry["syncedAt"]), "Sync registered schools", "Adds every school in the registry as a tenant", "tenants"),
            (self.controller.reader_configured, "Connect the registration sheet", "Receive submissions from the website", "settings"),
            (any(tenant["deployedAt"] for tenant in tenants.values()), "Deploy rules and indexes", "Check roles first, then deploy", "deploy"),
        ]
        self.steps_card.setVisible(not all(done for done, *_ in steps))
        self._clear(self.steps)
        for done, title, text, page in steps:
            row = QWidget()
            layout = QHBoxLayout(row)
            layout.setContentsMargins(0, 4, 0, 4)
            layout.setSpacing(14)
            tone = "ok" if done else "none"
            layout.addWidget(Icon("check" if done else "info", TONES[tone][0], 15, TONES[tone][1]))
            words = QVBoxLayout()
            words.setSpacing(1)
            words.addWidget(text_label(title, "heading" if not done else "soft"))
            words.addWidget(text_label("Done" if done else text, "faint"))
            layout.addLayout(words, 1)
            if not done:
                button = Button("Open")
                button.setAccessibleName(f"Open: {title}")
                button.clicked.connect(lambda _=False, name=page: self.controller.navigate.emit(name))
                layout.addWidget(button)
            self.steps.addWidget(row)

        self._clear(self.recent)
        history = list(reversed(self.store.state["history"]))[:6]
        if not history:
            self.recent.addWidget(text_label("Nothing has run yet. Dry runs and live changes appear here.", "soft"))
        for entry in history:
            row = QWidget()
            layout = QHBoxLayout(row)
            layout.setContentsMargins(0, 2, 0, 2)
            layout.setSpacing(12)
            tone = entry.get("status") if entry.get("status") in TONES else "none"
            layout.addWidget(Icon("check" if tone == "ok" else "alert", TONES[tone][0], 14, TONES[tone][1]))
            words = QVBoxLayout()
            words.setSpacing(1)
            words.addWidget(text_label(f"{entry.get('action', '')} · {entry.get('project', '')}"))
            summary = str(entry.get("summary", "")).splitlines()
            words.addWidget(text_label(summary[0][:160] if summary else "", "faint"))
            layout.addLayout(words, 1)
            layout.addWidget(text_label(when(entry.get("at", "")), "faint", wrap=False))
            self.recent.addWidget(row)


class RegistrationsPage(Page):
    def __init__(self, controller):
        self.reload = Button("Refresh", "primary", "refresh")
        super().__init__(controller, "Registrations", "Submissions from the website's registration sheet. Applicant details stay in memory and are not saved.", self.reload)
        self.reload.clicked.connect(self.load)
        self.tabs = Segmented([("registrations", "Completed"), ("requests", "Requests")])
        self.tabs.changed.connect(lambda _: self.refresh())
        self.search = Field("Search", placeholder="School, school ID, contact, or status")
        self.search.changed.connect(self.refresh)
        self.column.addWidget(self.tabs)
        self.column.addWidget(self.search)
        self.stack = QStackedWidget()
        self.table = Table(["School", "School ID", "Type", "Submitted", "Status"])
        self.table.set_widths(220, 110, 110, 170, 150)
        self.table.setMinimumHeight(THEME.px(330))
        self.table.itemSelectionChanged.connect(self._buttons)
        self.table.cellDoubleClicked.connect(lambda *_: self.prepare())
        self.empty = EmptyState("inbox", "", "")
        self.empty.button.clicked.connect(self._empty_action)
        self.skeleton = Skeleton()
        for widget in (self.table, self.empty, self.skeleton):
            self.stack.addWidget(widget)
        holder = card()
        holder.body.setContentsMargins(12, 12, 12, 14)
        holder.body.addWidget(self.stack, 1)
        self.note = text_label("", "faint")
        holder.body.addWidget(self.note)
        self.column.addWidget(holder, 1)
        self.use = Button("Prepare registration", "primary", "file")
        self.use.clicked.connect(self.prepare)
        self.column.addWidget(flow(self.use))
        controller.busy_changed.connect(lambda *_: self._buttons())
        self.loaded_once = False
        self.refresh()

    def showEvent(self, event):
        super().showEvent(event)
        if not self.loaded_once and self.controller.reader_configured and not self.controller.busy:
            self.load()

    def load(self):
        if not self.controller.reader_configured:
            self.controller.navigate.emit("settings")
            return
        self.loaded_once = self.controller.refresh_inbox() or self.loaded_once

    def _empty_action(self):
        self.load() if self.controller.reader_configured else self.controller.navigate.emit("settings")

    def rows(self) -> list[dict]:
        inbox = self.controller.inbox
        if inbox is None:
            return []
        rows = inbox.registrations if self.tabs.value == "registrations" else inbox.requests
        words = self.search.text().casefold().split()
        return [row for row in rows if all(word in " ".join(row.values()).casefold() for word in words)]

    def refresh(self):
        inbox = self.controller.inbox
        if inbox:
            self.tabs.set_label("registrations", f"Completed ({len(inbox.registrations)})")
            self.tabs.set_label("requests", f"Requests ({len(inbox.requests)})")
        self.note.setText("Showing the newest 500 rows of each tab." if inbox and inbox.truncated else "")
        self.note.setVisible(bool(self.note.text()))
        if self.controller.inbox_loading:
            self.stack.setCurrentWidget(self.skeleton)
        elif self.controller.inbox_error:
            self.empty.set("alert", "Registrations could not be loaded", self.controller.inbox_error, "Try again", "error")
            self.stack.setCurrentWidget(self.empty)
        elif inbox is None:
            if self.controller.reader_configured:
                self.empty.set("inbox", "Load registrations", "Get the latest submissions from your registration sheet.", "Load now")
            else:
                self.empty.set("inbox", "Connect the registration sheet", "Add the Apps Script URL and reader secret once. They are remembered.", "Open settings")
            self.stack.setCurrentWidget(self.empty)
        else:
            rows = self.rows()
            filled = []
            for row in rows:
                if self.tabs.value == "registrations":
                    status = ("Registered", "ok") if self.controller.is_registered(row) else (row.get("status") or "Unknown", SHEET_TONES.get(row.get("status"), "none"))
                    filled.append((row, [row.get("name", ""), row.get("officialSchoolId", ""), type_name(school_type(row)), when(row.get("submittedAt", "")), status]))
                else:
                    status = (row.get("status") or "Unknown", SHEET_TONES.get(row.get("status"), "none"))
                    filled.append((row, [row.get("schoolName", ""), row.get("schoolId", ""), row.get("contactName", ""), when(row.get("receivedAt", "")), status]))
            self.table.setHorizontalHeaderItem(2, self._header("Type" if self.tabs.value == "registrations" else "Contact"))
            self.table.setHorizontalHeaderItem(3, self._header("Submitted" if self.tabs.value == "registrations" else "Received"))
            self.table.fill(filled)
            if rows:
                self.stack.setCurrentWidget(self.table)
            else:
                searching = bool(self.search.text())
                self.empty.set("search" if searching else "inbox", "No matches" if searching else "Nothing here yet",
                               "Try a different search." if searching else "New submissions appear here after you refresh.", "")
                self.stack.setCurrentWidget(self.empty)
        self._buttons()

    @staticmethod
    def _header(text):
        return QTableWidgetItem(text)

    def _buttons(self):
        busy = self.controller.busy
        self.reload.setEnabled(not busy)
        self.reload.set_loading(self.controller.inbox_loading)
        self.use.setVisible(self.tabs.value == "registrations")
        self.use.setEnabled(self.table.selected() is not None and self.stack.currentWidget() is self.table)

    def prepare(self):
        row = self.table.selected()
        if row and self.tabs.value == "registrations":
            RegistrationDialog(self.window(), self.controller, row).exec()


class TenantsPage(Page):
    def __init__(self, controller):
        self.sync = Button("Sync from registry", "primary", "refresh")
        self.add = Button("Add tenant", icon="plus")
        super().__init__(controller, "Tenants", "Each school's own Firebase project. Saved here until you remove it.", self.sync, self.add)
        self.sync.clicked.connect(lambda: controller.sync_registry())
        self.add.clicked.connect(lambda: TenantDialog(self.window(), controller).exec())
        self.search = Field("Search", placeholder="School, project ID, or type")
        self.search.changed.connect(self.refresh)
        self.column.addWidget(self.search)
        self.table = Table(["School", "Project ID", "Type", "Service key", "Rules", "Provisioned"])
        self.table.set_widths(230, 165, 100, 120, 130, 120)
        self.table.setMinimumHeight(THEME.px(330))
        self.table.itemSelectionChanged.connect(self._buttons)
        self.table.cellDoubleClicked.connect(lambda *_: self.edit_selected())
        self.empty = EmptyState("school", "No tenants yet", "Sync the central registry to add every registered school, or add one by its project ID.", "Sync from registry")
        self.empty.button.clicked.connect(lambda: controller.sync_registry())
        self.skeleton = Skeleton()
        self.stack = QStackedWidget()
        for widget in (self.table, self.empty, self.skeleton):
            self.stack.addWidget(widget)
        holder = card()
        holder.body.setContentsMargins(12, 12, 12, 14)
        holder.body.addWidget(self.stack)
        self.column.addWidget(holder, 1)
        self.provision = Button("Provision", "primary", "rocket")
        self.access = Button("Check access", icon="shield")
        self.edit = Button("Edit", icon="edit")
        self.console = Button("Open in Firebase", icon="database")
        self.remove = Button("Remove", "ghost", "trash")
        self.provision.clicked.connect(lambda: self._with(lambda project: ProvisionDialog(self.window(), controller, project).exec()))
        self.access.clicked.connect(lambda: self._with(self._access))
        self.edit.clicked.connect(self.edit_selected)
        self.console.clicked.connect(lambda: self._with(lambda project: QDesktopServices.openUrl(QUrl(f"https://console.firebase.google.com/project/{project}/overview"))))
        self.remove.clicked.connect(lambda: self._with(self._remove))
        self.column.addWidget(flow(self.provision, self.access, self.edit, self.console, self.remove))
        controller.busy_changed.connect(lambda *_: self.refresh())
        self.refresh()

    def _with(self, action):
        project = self.table.selected()
        if project in self.store.tenants:
            action(project)

    def edit_selected(self):
        self._with(lambda project: TenantDialog(self.window(), self.controller, project).exec())

    def _access(self, project):
        self.controller.check_access(project, self.store.tenant(project)["keyPath"], "tenant", lambda report: AccessDialog(self.window(), project, report).exec())

    def _remove(self, project):
        if confirm(self.window(), "Remove tenant from this app?", f"{project} is only forgotten on this computer. Its Firebase project, data, and registry entry are not changed.", action="Remove", danger=True):
            self.controller.save(lambda: self.store.remove_tenant(project))

    def refresh(self):
        words = self.search.text().casefold().split()
        rows = []
        for project, entry in self.store.sorted_tenants():
            kind = type_name(entry["schoolType"])
            if not all(word in f"{entry['name']} {entry['nickname']} {project} {kind}".casefold() for word in words):
                continue
            name = entry["name"] or "Unnamed school"
            if entry["enabled"] is False:
                name += " (disabled)"
            rows.append((project, [name, project, kind, key_status(entry["keyPath"], project), RULE_LABELS.get(entry["rulesState"], RULE_LABELS[""]), when(entry["provisionedAt"])[:11]]))
        self.table.fill(rows)
        if self.controller.busy and self.controller.title == "Sync central registry" and not self.store.tenants:
            self.stack.setCurrentWidget(self.skeleton)
        elif rows:
            self.stack.setCurrentWidget(self.table)
        else:
            if self.store.tenants:
                self.empty.set("search", "No matches", "Try a different search.", "")
            else:
                self.empty.set("school", "No tenants yet", "Sync the central registry to add every registered school, or add one by its project ID.", "Sync from registry")
            self.stack.setCurrentWidget(self.empty)
        self._buttons()

    def _buttons(self):
        chosen, busy = self.table.selected() is not None, self.controller.busy
        for button in (self.edit, self.console, self.remove):
            button.setEnabled(chosen and not (busy and button is self.remove))
        for button in (self.provision, self.access):
            button.setEnabled(chosen and not busy)
        self.sync.setEnabled(not busy)
        self.sync.set_loading(busy and self.controller.title == "Sync central registry")


class RegistryPage(Page):
    def __init__(self, controller):
        super().__init__(controller, "Central registry", "The Firebase project that lists every school on the E-Dash selection page.")
        setup = card("Connection")
        self.project = Field("Central project ID", placeholder="central-project-id")
        self.key = Field("Service account key", "Leave blank to use Application Default Credentials. Only its location is remembered.", placeholder=r"C:\secure\registry-key.json", browse=JSON_FILES)
        self.save = Button("Save connection", "primary", "check")
        self.access = Button("Check access", icon="shield")
        self.sync = Button("Sync schools", icon="refresh")
        self.state = text_label("", "faint")
        for widget in (self.project, self.key, flow(self.save, self.access, self.sync), self.state):
            setup.body.addWidget(widget)
        self.column.addWidget(setup)
        self.save.clicked.connect(self._save)
        self.access.clicked.connect(self._access)
        self.sync.clicked.connect(lambda: controller.sync_registry())

        register = card("Register a school from a JSON file", "To start from a website submission, use the Registrations page. An existing school with the same ID is updated; omitted fields are kept.")
        self.file = Field("Registration JSON", browse=JSON_FILES)
        edit, example = Button("Edit JSON", icon="edit"), Button("Export example", icon="file")
        edit.clicked.connect(self._edit)
        example.clicked.connect(self._example)
        self.rules = Switch("Also deploy registry rules")
        self.dry = Switch("Dry run: check locally, change nothing")
        self.dry.setChecked(self.store.preferences["dryRun"])
        self.go = Button("", "primary")
        self.go.clicked.connect(self._register)
        self.dry.toggled.connect(lambda _: self._label())
        for widget in (self.file, flow(edit, example), self.rules, self.dry, flow(self.go)):
            register.body.addWidget(widget)
        self.column.addWidget(register)
        self.column.addStretch()
        self.project.set_text(self.store.registry["projectId"])
        self.key.set_text(self.store.registry["keyPath"])
        controller.busy_changed.connect(lambda *_: self.refresh())
        self._label()
        self.refresh()

    def _label(self):
        self.go.setText("Check registration" if self.dry.isChecked() else "Review and register")
        self.go.updateGeometry()

    def refresh(self):
        registry, busy = self.store.registry, self.controller.busy
        ready = bool(registry["projectId"])
        self.state.setText(f"Connected to {registry['projectId']} · last synced: {when(registry['syncedAt'])} · rules deployed: {when(registry['deployedAt'])}" if ready else "Not connected yet.")
        for button in (self.access, self.sync):
            button.setEnabled(ready and not busy)
        self.go.setEnabled(not busy)
        self.sync.set_loading(busy and self.controller.title == "Sync central registry")

    def _save(self):
        try:
            project = validate_project(self.project.text())
        except ProvisionError as exc:
            self.project.set_error(str(exc))
            return
        if self.key.text():
            try:
                validate_service_account(Path(self.key.text()).expanduser(), project)
            except ProvisionError as exc:
                self.key.set_error(str(exc))
                return
        if self.controller.save(lambda: self.store.set_registry(project, self.key.text())):
            self.controller.toast.emit("Central registry saved.", "ok")

    def _access(self):
        registry = self.store.registry
        self.controller.check_access(registry["projectId"], registry["keyPath"], "registry", lambda report: AccessDialog(self.window(), registry["projectId"], report).exec())

    def _edit(self):
        try:
            value = load_json(Path(self.file.text()).expanduser() if self.file.text() else ASSETS / "school-registration.example.json")
        except ProvisionError as exc:
            self.file.set_error(str(exc))
            return
        editor = JsonEditor(self.window(), "Edit registration JSON", value, f"{value.get('id') or 'school'}.json")
        if editor.exec():
            self.file.set_text(str(editor.path))

    def _example(self):
        path, _ = QFileDialog.getSaveFileName(self.window(), "Export example", "school-registration.json", JSON_FILES)
        if path:
            try:
                Path(path).write_text((ASSETS / "school-registration.example.json").read_text(encoding="utf-8"), encoding="utf-8")
                self.file.set_text(path)
            except OSError:
                self.controller.toast.emit("Choose a writable file location.", "error")

    def _register(self):
        registry = self.store.registry
        if not registry["projectId"]:
            self.project.set_error("Save the central registry connection first.")
            return
        if not self.file.text():
            self.file.set_error("Choose a registration JSON file.")
            return
        dry = self.dry.isChecked()
        try:
            plan = prepare_plan(Options("register", registry["projectId"], Path(self.file.text()).expanduser().resolve(), key_for(registry["keyPath"]), deploy_rules=self.rules.isChecked()))
        except (ProvisionError, OSError) as exc:
            self.file.set_error(str(exc))
            return
        if not dry and not confirm_live(self.window(), [plan]):
            return
        self.controller.save(lambda: self.store.set_preference("dryRun", dry))
        if self.controller.run(plan, dry):
            self.controller.navigate.emit("activity")


class DeployPage(Page):
    def __init__(self, controller):
        self.check = Button("Check published rules", icon="refresh")
        super().__init__(controller, "Deploy", "Publish Firestore rules and create indexes directly. No Node.js, Firebase CLI, or paid plan needed.", self.check)
        options = card("What to deploy")
        self.rules, self.indexes = Switch("Firestore rules"), Switch("Firestore indexes (tenants only)")
        self.rules.setChecked(True)
        self.indexes.setChecked(True)
        self.source = Choice("Source", [("bundled", "Bundled with this app"), ("custom", "My own files")], "bundled",
                             "Choose your own files when the website has newer rules than this app.")
        self.rules_file = Field("Tenant rules file", "Leave blank to use the bundled file.", browse="Firestore rules (*.rules);;All files (*)")
        self.registry_file = Field("Registry rules file", "Leave blank to use the bundled file.", browse="Firestore rules (*.rules);;All files (*)")
        self.index_file = Field("Index file", "Leave blank to use the bundled file.", browse=JSON_FILES)
        for widget in (self.rules, self.indexes, self.source, self.rules_file, self.registry_file, self.index_file):
            options.body.addWidget(widget)
        self.source.changed.connect(self._files)
        self._files()
        self.column.addWidget(options)

        targets = card("Projects")
        self.all = Button("Select all", "ghost")
        self.none = Button("Clear", "ghost")
        self.all.clicked.connect(lambda: self._select(True))
        self.none.clicked.connect(lambda: self._select(False))
        targets.body.addWidget(flow(self.all, self.none))
        self.table = Table(["Project", "School", "Service key", "Published rules", "Result"], stretch=4)
        self.table.set_widths(200, 200, 120, 130, 160)
        self.table.setMinimumHeight(THEME.px(260))
        self.table.itemChanged.connect(lambda _: self._buttons())
        self.empty = EmptyState("rocket", "No projects to deploy to", "Connect the registry or add a tenant first.", "Open tenants")
        self.empty.button.clicked.connect(lambda: controller.navigate.emit("tenants"))
        self.stack = QStackedWidget()
        self.stack.addWidget(self.table)
        self.stack.addWidget(self.empty)
        targets.body.addWidget(self.stack)
        self.column.addWidget(targets, 1)
        self.dry = Switch("Dry run: check locally, change nothing")
        self.dry.setChecked(self.store.preferences["dryRun"])
        self.go = Button("", "primary", "rocket")
        self.copy = Button("Copy command", "ghost")
        self.column.addWidget(self.dry)
        self.column.addWidget(flow(self.go, self.copy))
        self.go.clicked.connect(self._deploy)
        self.copy.clicked.connect(self._copy)
        self.check.clicked.connect(self._check)
        self.dry.toggled.connect(lambda _: self._buttons())
        self.results, self.chosen = {}, set()
        controller.busy_changed.connect(lambda *_: self._buttons())
        self.refresh()

    def _files(self):
        for field in (self.rules_file, self.registry_file, self.index_file):
            field.setVisible(self.source.value() == "custom")

    def _file(self, field) -> Path | None:
        return Path(field.text()).expanduser().resolve() if self.source.value() == "custom" and field.text() else None

    def _targets(self) -> list[tuple[str, str, str, str]]:
        registry = self.store.registry
        rows = [(registry["projectId"], registry["keyPath"], "registry", "Central registry")] if registry["projectId"] else []
        return rows + [(project, entry["keyPath"], "tenant", entry["name"] or "Unnamed school") for project, entry in self.store.sorted_tenants()]

    def _select(self, on):
        self.chosen = {row[0] for row in self._targets()} if on else set()
        self.refresh(keep=False)

    def refresh(self, keep=True):
        if keep and self.table.rowCount():
            self.chosen = set(self.table.checked())
        rows = []
        for project, key, kind, name in self._targets():
            state = RULE_LABELS.get(self.store.tenants[project]["rulesState"], RULE_LABELS[""]) if kind == "tenant" else RULE_LABELS[""]
            result = self.results.get(project, ("", None))
            rows.append((project, [{"text": project, "checked": project in self.chosen}, name, key_status(key, project), state, result]))
        self.table.fill(rows)
        self.stack.setCurrentWidget(self.table if rows else self.empty)
        self._buttons()

    def _progress(self, update):
        project, status, text = update
        self.results[project] = ("Working…", "info") if status == "running" else (text, status)
        self.refresh()

    def _buttons(self):
        busy, count = self.controller.busy, len(self.table.checked())
        self.go.setText(f"{'Check' if self.dry.isChecked() else 'Review and deploy'}{f' ({count})' if count else ''}")
        self.go.updateGeometry()
        self.go.setEnabled(not busy and count > 0)
        self.copy.setEnabled(count > 0)
        self.check.setEnabled(not busy and bool(self._targets()))
        self.check.set_loading(busy and self.controller.title == "Check published rules")

    def plans(self):
        chosen = set(self.table.checked())
        plans = []
        for project, key, kind, name in self._targets():
            if project not in chosen:
                continue
            indexes = kind == "tenant" and self.indexes.isChecked()
            if not self.rules.isChecked() and not indexes:
                if kind == "registry" and self.indexes.isChecked():
                    raise ProvisionError("The central registry needs no indexes. Clear it, or turn on rules.")
                raise ProvisionError("Choose rules, indexes, or both to deploy.")
            options = Options("deploy", project, None, key_for(key), deploy_rules=self.rules.isChecked(), deploy_indexes=indexes, kind=kind,
                              rules_file=self._file(self.registry_file if kind == "registry" else self.rules_file), indexes_file=self._file(self.index_file) if indexes else None)
            try:
                plans.append(prepare_plan(options))
            except ProvisionError as exc:
                raise ProvisionError(f"{name} ({project}): {exc}") from exc
        return plans

    def _deploy(self):
        try:
            plans = self.plans()
        except (ProvisionError, OSError) as exc:
            self.controller.toast.emit(str(exc), "error")
            return
        dry = self.dry.isChecked()
        if not plans or not dry and not confirm_live(self.window(), plans):
            return
        self.controller.save(lambda: self.store.set_preference("dryRun", dry))
        for plan in plans:
            self.results.pop(plan.options.project, None)
        self.controller.run_many(plans, dry, self._progress)

    def _check(self):
        try:
            texts = {kind: read_rules(self._file(field) or ASSETS / name, kind)
                     for kind, field, name in (("tenant", self.rules_file, "firestore.rules"), ("registry", self.registry_file, "school-registry.rules"))}
        except ProvisionError as exc:
            self.controller.toast.emit(str(exc), "error")
            return
        self.results.clear()
        self.controller.check_rules([row[:3] for row in self._targets()], texts, self._progress)

    def _copy(self):
        try:
            commands = [display_command(command_for(plan.options, dry_run=self.dry.isChecked(), entry=ENTRY)) for plan in self.plans()]
        except (ProvisionError, OSError) as exc:
            self.controller.toast.emit(str(exc), "error")
            return
        QGuiApplication.clipboard().setText("\n".join(commands))
        self.controller.toast.emit("Command copied. It contains local file paths.", "ok")


class ActivityPage(Page):
    def __init__(self, controller):
        self.cancel = Button("Stop", "danger", "x")
        save, copy, clear = Button("Save log", icon="file"), Button("Copy log"), Button("Clear log", "ghost")
        super().__init__(controller, "Activity", "The live log of this session and the history of past runs.", self.cancel, save, copy, clear)
        row = QHBoxLayout()
        self.spinner = Spinner(18)
        self.running = text_label("Nothing is running.", "soft")
        row.addWidget(self.spinner)
        row.addWidget(self.running, 1)
        self.column.addLayout(row)
        self.console = QPlainTextEdit()
        self.console.setObjectName("Console")
        self.console.setReadOnly(True)
        self.console.setMaximumBlockCount(2000)
        self.console.setMinimumHeight(THEME.px(280))
        self.console.setAccessibleName("Activity log")
        self.column.addWidget(self.console, 3)
        history = card("History")
        self.table = Table(["When", "Action", "Project", "Status", "Summary"], stretch=4, bold_column=1)
        self.table.set_widths(180, 170, 190, 120, 240)
        self.table.setMinimumHeight(THEME.px(220))
        self.empty = EmptyState("activity", "No history yet", "Dry runs and live changes are recorded here.")
        self.stack = QStackedWidget()
        self.stack.addWidget(self.table)
        self.stack.addWidget(self.empty)
        history.body.addWidget(self.stack)
        self.column.addWidget(history, 2)
        self.cancel.clicked.connect(controller.cancel)
        clear.clicked.connect(self.console.clear)
        copy.clicked.connect(lambda: QGuiApplication.clipboard().setText(self.console.toPlainText()))
        save.clicked.connect(self._save)
        controller.logged.connect(self._append)
        controller.busy_changed.connect(self._busy)
        self._busy(False, "")
        self.refresh()

    def _append(self, line):
        self.console.appendPlainText(f"{datetime.now():%H:%M:%S}  {line}")

    def _busy(self, busy, title):
        self.cancel.setVisible(busy)
        self.spinner.setVisible(busy)
        self.running.setText(f"Running: {title}" if busy else "Nothing is running.")

    def _save(self):
        path, _ = QFileDialog.getSaveFileName(self.window(), "Save log", "edash-provision.log", "Log files (*.log)")
        if path:
            try:
                Path(path).write_text(self.console.toPlainText(), encoding="utf-8")
            except OSError:
                self.controller.toast.emit("Choose a writable file location.", "error")

    def refresh(self):
        rows = []
        for entry in reversed(self.store.state["history"]):
            summary = str(entry.get("summary", "")).replace("\n", " ")
            rows.append((None, [when(entry.get("at", "")), entry.get("action", ""), entry.get("project", ""), STATUS.get(entry.get("status"), ("Unknown", "none")), summary]))
        self.table.fill(rows)
        self.stack.setCurrentWidget(self.table if rows else self.empty)


class SettingsPage(Page):
    def __init__(self, controller):
        super().__init__(controller, "Settings", "Saved on this computer for your Windows account.")
        look = card("Appearance")
        preferences = self.store.preferences
        self.theme = Choice("Theme", [("light", "Light"), ("dark", "Dark")], THEME.name)
        self.scale = Choice("Text size", [(value, f"{value}%") for value in SCALES], THEME.scale)
        self.motion = Switch("Reduce motion")
        self.motion.setChecked(preferences["reduceMotion"])
        for widget in (self.theme, self.scale, self.motion):
            look.body.addWidget(widget)
        self.theme.changed.connect(lambda: self._look("theme", self.theme.value(), name=self.theme.value()))
        self.scale.changed.connect(lambda: self._look("textScale", self.scale.value(), scale=self.scale.value()))
        self.motion.toggled.connect(lambda on: self._look("reduceMotion", on, reduce_motion=on))
        self.column.addWidget(look)

        sheet = card("Registration sheet", "Connects to the Apps Script behind the website's registration form. The reader secret can only list submissions; it cannot create or change them.")
        self.endpoint = Field("Apps Script web app URL", value=self.store.state["registrationSource"]["endpoint"], placeholder="https://script.google.com/macros/s/…/exec")
        self.secret = Field("Reader secret", "The value of REGISTRATION_READER_SECRET in Apps Script. Encrypted for your Windows account.", password=True)
        if controller.secrets.get(READER_SECRET):
            self.secret.edit.setPlaceholderText("Saved. Enter a new value to replace it.")
        self.save = Button("Save and test", "primary", "check")
        self.forget = Button("Forget secret", "ghost", "trash")
        for widget in (self.endpoint, self.secret, flow(self.save, self.forget)):
            sheet.body.addWidget(widget)
        self.save.clicked.connect(self._save_sheet)
        self.forget.clicked.connect(self._forget)
        self.column.addWidget(sheet)

        data = card("App data", str(self.store.folder).replace("\\", "\\\u200b"))  # Lets long paths wrap.
        open_folder, export, restore = Button("Open folder", icon="folder"), Button("Export backup", icon="file"), Button("Import backup")
        open_folder.clicked.connect(self._open)
        export.clicked.connect(self._export)
        restore.clicked.connect(self._import)
        data.body.addWidget(text_label("A backup holds project IDs, key file locations, history, and preferences. It has no keys and no reader secret.", "faint"))
        data.body.addWidget(flow(open_folder, export, restore))
        self.column.addWidget(data)

        about = card("About", f"Edash Provision {__version__}")
        check = Button("Check components", icon="shield")
        check.clicked.connect(lambda: (doctor(controller.log), controller.navigate.emit("activity")))
        guide = Button("Open setup guide", icon="file")
        guide.clicked.connect(lambda: QDesktopServices.openUrl(QUrl.fromLocalFile(str(ENTRY / "SETUP_GUIDE.md"))))
        about.body.addWidget(flow(check, guide))
        self.column.addWidget(about)
        self.column.addStretch()
        controller.busy_changed.connect(lambda busy, _: self.save.setEnabled(not busy))
        self.refresh()

    def refresh(self):
        self.forget.setVisible(bool(self.controller.secrets.get(READER_SECRET)))

    def _look(self, key, value, **change):
        THEME.apply(**change)
        self.controller.save(lambda: self.store.set_preference(key, value))

    def _save_sheet(self):
        try:
            endpoint = validate_endpoint(self.endpoint.text())
        except ProvisionError as exc:
            self.endpoint.set_error(str(exc))
            return
        secret = self.secret.text()
        if secret and len(secret) < 32 or not secret and not self.controller.secrets.get(READER_SECRET):
            self.secret.set_error("Enter the reader secret. It has at least 32 characters.")
            return

        def change():
            if secret:
                self.controller.secrets.set(READER_SECRET, secret)
            self.store.state["registrationSource"]["endpoint"] = endpoint
            self.store.save()

        if self.controller.save(change):
            self.secret.edit.clear()
            self.secret.edit.setPlaceholderText("Saved. Enter a new value to replace it.")
            if self.controller.refresh_inbox():
                self.controller.navigate.emit("registrations")

    def _forget(self):
        if self.controller.save(lambda: self.controller.secrets.set(READER_SECRET, "")):
            self.secret.edit.setPlaceholderText("")
            self.controller.toast.emit("Reader secret removed from this computer.", "ok")

    def _open(self):
        try:
            self.store.folder.mkdir(parents=True, exist_ok=True)
        except OSError:
            pass
        QDesktopServices.openUrl(QUrl.fromLocalFile(str(self.store.folder)))

    def _export(self):
        path, _ = QFileDialog.getSaveFileName(self.window(), "Export backup", "edash-provision-backup.json", JSON_FILES)
        if path and self.controller.save(lambda: self.store.export_state(Path(path))):
            self.controller.toast.emit("Backup saved.", "ok")

    def _import(self):
        path, _ = QFileDialog.getOpenFileName(self.window(), "Import backup", "", JSON_FILES)
        if path and confirm(self.window(), "Replace saved data?", "The registry, tenants, history, and preferences saved in this app are replaced by the backup.", action="Replace", danger=True):
            if self.controller.save(lambda: self.store.import_state(Path(path))):
                preferences = self.store.preferences
                THEME.apply(preferences["theme"], preferences["textScale"], preferences["reduceMotion"])
                self.endpoint.set_text(self.store.state["registrationSource"]["endpoint"])
                self.controller.toast.emit("Backup restored.", "ok")

