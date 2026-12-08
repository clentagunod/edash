"""The real PySide6 window, off screen, with remote calls replaced. No network."""

import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

try:
    from PySide6.QtCore import Qt
    from PySide6.QtTest import QTest
    from PySide6.QtWidgets import QApplication, QLabel, QLineEdit
except ImportError as exc:
    raise unittest.SkipTest("PySide6 is not installed") from exc

from edash_provision.deployment import AccessReport
from edash_provision.models import ASSETS, Cancelled, ProvisionError
from edash_provision.registrations import Inbox
from edash_provision.store import Store
from edash_provision.ui import controller as controller_module, dialogs, pages
from edash_provision.ui.app import PAGES, MainWindow
from edash_provision.ui.controller import READER_SECRET, Controller
from edash_provision.ui.theme import THEME
from edash_provision.ui.widgets import Table

CONFIG = {"apiKey": "public", "authDomain": "t.firebaseapp.com", "projectId": "new-tenant", "storageBucket": "t.app", "messagingSenderId": "1", "appId": "1:1:web:a"}
RECORD = {"registrationId": "REG-1", "name": "Sample National High School", "officialSchoolId": "001234", "nickname": "Sample NHS", "schoolType": "JHS", "submittedAt": "2026-12-01T02:00:00Z",
          "status": "Awaiting setup", "region": "XI", "divisionOffice": "D", "district": "1", "headName": "Head", "headPosition": "P", "headEmail": "h@e.co", "headPhoneNumber": "1", "contactName": "C"}


class WindowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = QApplication.instance() or QApplication([])
        cls.app.setStyle("Fusion")

    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="edash-ui-")
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        THEME.apply("light", 100, True)
        self.open()

    def open(self):
        self.store = Store(self.folder)
        self.controller = Controller(self.store)
        self.window = MainWindow(self.controller)
        self.window.show()
        self.addCleanup(self.dispose, self.window)

    def dispose(self, window):
        self.controller.cancel()
        self.controller.pool.waitForDone(5000)
        window.hide()
        window.deleteLater()
        self.app.processEvents()

    def wait(self, condition=None):
        condition = condition or (lambda: not self.controller.busy)
        deadline = time.monotonic() + 10
        while not condition():
            self.assertLess(time.monotonic(), deadline, "timed out")
            QTest.qWait(10)

    def page(self, name):
        self.window.open(name)
        self.app.processEvents()
        return self.window.views[name]

    def add_schools(self):
        self.store.set_registry("central-registry", "")
        self.store.set_tenant("tenant-one", name="One", schoolType="ES", source="registry", schoolId="one", officialId="000001")
        self.store.set_tenant("tenant-two", name="Two", schoolType="JHS")
        self.controller.data_changed.emit()

    def log(self):
        return self.window.views["activity"].console.toPlainText()

    def test_every_page_opens_in_both_themes_and_all_text_sizes(self):
        self.add_schools()
        for theme in ("light", "dark"):
            for scale in (85, 150):
                THEME.apply(theme, scale)
                for name, *_ in PAGES:
                    with self.subTest(theme=theme, scale=scale, page=name):
                        self.page(name)
                        self.assertFalse(self.window.grab().isNull())

    def test_narrow_window_keeps_navigation_and_controls_reachable(self):
        self.add_schools()
        self.window.resize(640, 480)
        self.app.processEvents()
        self.assertTrue(self.window.compact)
        for name, *_ in PAGES:
            page = self.page(name)
            self.assertEqual(page.horizontalScrollBar().maximum(), 0, name)
            self.assertTrue(self.window.nav[name].accessibleName())

    def test_restart_restores_tenants_registry_theme_and_page(self):
        self.add_schools()
        self.window.views["settings"].theme.set("dark")
        self.page("tenants")
        self.window.close()
        THEME.apply("light")
        self.open()
        THEME.apply(self.store.preferences["theme"])
        self.assertEqual(THEME.name, "dark")
        self.assertIs(self.window.pages.currentWidget(), self.window.views["tenants"])
        self.assertEqual(self.window.views["tenants"].table.rowCount(), 2)
        self.assertEqual(self.window.views["registry"].project.text(), "central-registry")

    def test_work_runs_off_the_ui_thread_and_callbacks_return_to_it(self):
        threads = {}
        self.assertTrue(self.controller.start("Test", lambda job: threads.setdefault("work", threading.current_thread()), lambda _: threads.setdefault("done", threading.current_thread())))
        self.assertTrue(self.window.footer.isVisible())
        self.wait()
        self.assertIsNot(threads["work"], threading.main_thread())
        self.assertIs(threads["done"], threading.main_thread())
        self.assertFalse(self.window.footer.isVisible())

    def test_one_job_at_a_time_and_cancellation(self):
        def work(job):
            job.cancel.wait(5)
            raise Cancelled("stopped")
        self.controller.start("Slow", work)
        self.assertFalse(self.controller.start("Second", lambda job: None))
        self.controller.cancel()
        self.wait()
        self.assertIn("STOPPED: stopped", self.log())

    def test_unexpected_errors_do_not_reveal_details(self):
        def work(job):
            raise RuntimeError("private_key=hidden")
        self.controller.start("Broken", work)
        self.wait()
        self.assertIn("RuntimeError", self.log())
        self.assertNotIn("hidden", self.log())

    def test_registry_sync_fills_tenants_and_failure_keeps_them(self):
        self.store.set_registry("central-registry", "")
        school = {"schoolId": "one", "officialId": "000001", "name": "One", "nickname": "", "schoolType": "SHS", "enabled": True, "projectId": "tenant-one"}
        with patch.object(controller_module, "list_schools", return_value=[school]):
            self.controller.sync_registry()
            self.wait()
        self.assertEqual(self.window.views["tenants"].table.rowCount(), 1)
        with patch.object(controller_module, "list_schools", side_effect=ProvisionError("offline")):
            self.controller.sync_registry()
            self.wait()
        self.assertEqual(self.window.views["tenants"].table.rowCount(), 1)
        self.assertIn("ERROR: offline", self.log())

    def test_inbox_states_empty_loading_error_and_rows(self):
        page = self.page("registrations")
        self.assertIs(page.stack.currentWidget(), page.empty)
        self.assertEqual(page.empty.button.text(), "Open settings")
        self.controller.secrets.set(READER_SECRET, "x" * 40)
        self.store.state["registrationSource"]["endpoint"] = "https://script.google.com/macros/s/a/exec"
        gate = threading.Event()

        def slow(*_):
            gate.wait(5)
            raise ProvisionError("The reader secret does not match")
        with patch.object(controller_module, "fetch_inbox", side_effect=slow):
            page.load()
            self.assertIs(page.stack.currentWidget(), page.skeleton)
            gate.set()
            self.wait()
        self.assertIs(page.stack.currentWidget(), page.empty)
        self.assertIn("does not match", page.empty.text.text())
        with patch.object(controller_module, "fetch_inbox", return_value=Inbox([{"schoolName": "A", "status": "Pending"}], [RECORD])):
            page.load()
            self.wait()
        self.assertEqual(page.table.rowCount(), 1)
        self.assertEqual(self.window.nav["registrations"].badge, 1)
        page.search.set_text("no such school")
        self.assertIs(page.stack.currentWidget(), page.empty)
        page.search.set_text("")
        page.tabs.select("requests")
        self.assertFalse(page.use.isVisible())
        self.assertEqual(page.table.item(0, 0).text(), "A")
        saved = "".join(path.read_text(encoding="utf-8") for path in self.folder.rglob("*.json"))
        self.assertNotIn("Sample National High School", saved)

    def test_submission_becomes_a_saved_registration(self):
        self.add_schools()
        dialog = dialogs.RegistrationDialog(self.window, self.controller, RECORD)
        self.assertEqual((dialog.school_id.text(), dialog.kind.value()), ("sample-nhs", "JHS"))
        dialog.save()
        self.assertIn("missing", dialog.error.text())
        dialog.config.setPlainText(json.dumps(CONFIG))
        dialog.save()
        value = json.loads((self.store.registrations_folder / "sample-nhs.json").read_text(encoding="utf-8"))
        self.assertEqual((value["schoolInfo"]["id"], value["firebaseConfig"]), ("001234", CONFIG))
        dialog.deleteLater()

    def test_registration_never_overwrites_another_school_or_skips_review(self):
        self.add_schools()
        dialog = dialogs.RegistrationDialog(self.window, self.controller, RECORD)
        dialog.config.setPlainText(json.dumps(CONFIG))
        dialog.school_id.set_text("one")
        dialog.save()
        self.assertIn("would overwrite", dialog.error.text())
        dialog.school_id.set_text("sample-nhs")
        dialog.dry.setChecked(False)
        with patch.object(self.controller, "run") as run, patch.object(dialogs, "confirm_live", return_value=False) as review:
            dialog.register()
            self.assertIn("Sync the registry", dialog.error.text())
            self.store.registry["syncedAt"] = "2026-12-01T00:00:00+00:00"
            dialog.register()
            review.assert_called_once()
            run.assert_not_called()
            review.return_value = True
            dialog.register()
            self.assertFalse(run.call_args.args[1])
        dialog.deleteLater()

    def test_provision_uses_the_default_structure_unless_a_file_is_chosen(self):
        self.add_schools()
        dialog = dialogs.ProvisionDialog(self.window, self.controller, "tenant-two")
        self.assertIsNone(dialog.options().source)
        self.assertTrue(dialog.dry.isChecked())
        dialog.structure.set("custom")
        with self.assertRaises(ProvisionError):
            dialog.options()
        dialog.file.set_text(str(ASSETS / "tenant-structure.json"))
        self.assertEqual(dialog.options().source, ASSETS / "tenant-structure.json")
        dialog.structure.set("default")
        dialog.submit()
        self.wait()
        self.assertIn("DRY RUN COMPLETE", self.log())
        self.assertEqual(self.store.tenant("tenant-two")["provisionedAt"], "")
        dialog.deleteLater()

    def test_live_provision_is_reviewed_and_remembered(self):
        self.add_schools()
        dialog = dialogs.ProvisionDialog(self.window, self.controller, "tenant-two")
        dialog.dry.setChecked(False)
        result = {"created": 10, "skipped": 0, "rules": "published", "rules_fingerprint": "f", "indexes_created": 1, "indexes_kept": 0}
        with patch.object(dialogs, "confirm_live", return_value=False), patch.object(controller_module, "run_plan", return_value=result) as run:
            dialog.submit()
            self.assertFalse(self.controller.busy)
            run.assert_not_called()
        with patch.object(dialogs, "confirm_live", return_value=True), patch.object(controller_module, "run_plan", return_value=result):
            dialog.submit()
            self.wait()
        entry = Store(self.folder).tenant("tenant-two")
        self.assertTrue(entry["provisionedAt"] and entry["deployedAt"])
        self.assertEqual(entry["rulesState"], "current")
        dialog.deleteLater()

    def test_bulk_deploy_continues_after_one_project_fails(self):
        self.add_schools()
        page = self.page("deploy")
        page._select(True)
        page.dry.setChecked(False)
        plans = page.plans()
        self.assertEqual([(plan.options.kind, plan.options.deploy_indexes) for plan in plans], [("registry", False), ("tenant", True), ("tenant", True)])

        def run(plan, **_):
            if plan.options.project == "tenant-one":
                raise ProvisionError("missing role")
            return {"rules": "published", "rules_fingerprint": "f"}
        with patch.object(controller_module, "run_plan", side_effect=run), patch.object(pages, "confirm_live", return_value=True) as review:
            page._deploy()
            self.wait()
        review.assert_called_once()
        self.assertEqual(self.store.tenant("tenant-one")["deployedAt"], "")
        self.assertTrue(self.store.tenant("tenant-two")["deployedAt"])
        self.assertTrue(self.store.registry["deployedAt"])
        self.assertEqual(page.results["tenant-one"], ("missing role", "error"))
        self.assertEqual({entry["status"] for entry in self.store.state["history"]}, {"ok", "error"})

    def test_rules_check_shows_outdated_projects(self):
        self.add_schools()
        page = self.page("deploy")
        matches = {"central-registry": True, "tenant-one": False, "tenant-two": None}

        class Client:
            def __init__(self, project, *_):
                self.project = project

            def matches(self, _):
                return matches[self.project]
        with patch.object(controller_module, "RulesClient", Client), patch.object(controller_module, "authorized_session"):
            page._check()
            self.wait()
        self.assertEqual((self.store.tenant("tenant-one")["rulesState"], self.store.tenant("tenant-two")["rulesState"]), ("outdated", "none"))
        self.assertEqual(self.window.views["dashboard"].tiles["rules"].value.text(), "2")

    def test_access_dialog_names_roles(self):
        dialog = dialogs.AccessDialog(self.window, "tenant-one", AccessReport(True, ("datastore.indexes.create",)))
        text = " ".join(label.text() for label in dialog.findChildren(QLabel))
        self.assertIn("Cloud Datastore Index Admin", text)
        dialog.deleteLater()

    def test_tenant_form_rejects_a_key_from_another_project(self):
        key = self.folder / "key.json"
        key.write_text(json.dumps({"type": "service_account", "project_id": "other-project", "client_email": "a@b.c", "token_uri": "https://oauth2.googleapis.com/token",
                                   "private_key": "-----BEGIN PRIVATE KEY-----\nnot-real\n-----END PRIVATE KEY-----"}), encoding="utf-8")
        dialog = dialogs.TenantDialog(self.window, self.controller)
        dialog.project.set_text("tenant-new")
        dialog.key.set_text(str(key))
        dialog.save()
        self.assertIn("different project", dialog.key.hint.text())
        self.assertNotIn("tenant-new", self.store.tenants)
        dialog.key.set_text("")
        dialog.save()
        self.assertIn("tenant-new", Store(self.folder).tenants)
        dialog.deleteLater()

    def test_settings_keep_the_reader_secret_hidden(self):
        page = self.page("settings")
        self.assertEqual(page.secret.edit.echoMode(), QLineEdit.EchoMode.Password)
        page.endpoint.set_text("https://script.google.com/macros/s/abc/exec")
        page.secret.set_text("y" * 40)
        with patch.object(controller_module, "fetch_inbox", return_value=Inbox()):
            page._save_sheet()
            self.wait()
        self.assertEqual(page.secret.text(), "")
        self.assertNotIn("y" * 40, self.log())
        self.assertTrue(self.controller.reader_configured)

    def test_dropdown_shows_every_option_without_system_colored_bars(self):
        hints = self.app.styleHints()
        self.addCleanup(hints.unsetColorScheme)
        for system in (Qt.ColorScheme.Dark, Qt.ColorScheme.Light):
            for theme in ("light", "dark"):
                with self.subTest(system=system, theme=theme):
                    hints.setColorScheme(system)  # The Windows setting must not show through.
                    THEME.apply(theme, 100)
                    choice = dialogs.Choice("School type", [("", "Choose"), ("a", "First"), ("b", "Second"), ("c", "Third"), ("d", "Fourth")], "b")
                    choice.resize(320, 80)
                    choice.show()
                    combo = choice.combo
                    combo.showPopup()
                    QTest.qWait(30)
                    view = combo.view()
                    viewport = view.viewport().rect()
                    for row in range(combo.count()):
                        self.assertTrue(viewport.contains(view.visualRect(combo.model().index(row, 0))), row)
                    image = view.window().grab().toImage()
                    for y in (0, 1, 2, image.height() - 3, image.height() - 2, image.height() - 1):
                        color = image.pixelColor(image.width() // 2, y)
                        if color.alpha() > 40:
                            self.assertEqual(color.lightness() > 128, theme == "light", (y, color.name()))
                    combo.hidePopup()
                    choice.deleteLater()

    def test_dropdown_is_chosen_with_the_keyboard_and_ignores_the_wheel(self):
        choice = dialogs.Choice("Type", [("a", "First"), ("b", "Second")], "a")
        choice.show()
        choice.combo.showPopup()
        QTest.keyClick(choice.combo.view(), Qt.Key.Key_Down)
        QTest.keyClick(choice.combo.view(), Qt.Key.Key_Return)
        self.assertEqual(choice.value(), "b")
        choice.deleteLater()

    def test_table_checkboxes_work_with_mouse_and_keyboard(self):
        table = Table(["Project"])
        table.fill([("a", [{"text": "a", "checked": False}]), ("b", [{"text": "b", "checked": False}])])
        table.resize(300, 200)
        table.show()
        self.app.processEvents()
        table.setCurrentCell(0, 0)
        QTest.keyClick(table, Qt.Key.Key_Space)
        self.assertEqual(table.checked(), ["a"])
        box = table.visualItemRect(table.item(1, 0))
        point = box.center()
        point.setX(box.left() + THEME.px(18))
        QTest.mouseClick(table.viewport(), Qt.MouseButton.LeftButton, Qt.KeyboardModifier.NoModifier, point)
        self.assertEqual(table.checked(), ["a", "b"])
        table.deleteLater()


if __name__ == "__main__":
    unittest.main()
