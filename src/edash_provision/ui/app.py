"""Main window and application start-up."""

import sys

from PySide6.QtCore import QLockFile, Qt
from PySide6.QtGui import QKeySequence, QShortcut
from PySide6.QtWidgets import QApplication, QButtonGroup, QHBoxLayout, QMainWindow, QMessageBox, QVBoxLayout, QWidget

from .. import __version__
from ..store import Store
from .controller import Controller
from .dialogs import confirm
from .pages import ActivityPage, DashboardPage, DeployPage, RegistrationsPage, RegistryPage, SettingsPage, TenantsPage
from .theme import SCALES, THEME, app_icon, palette, stylesheet
from .widgets import Button, Icon, NavButton, Pages, ProgressLine, Spinner, Toast, text_label

PAGES = (
    ("dashboard", "Dashboard", "dashboard", DashboardPage), ("registrations", "Registrations", "inbox", RegistrationsPage),
    ("tenants", "Tenants", "school", TenantsPage), ("registry", "Registry", "database", RegistryPage),
    ("deploy", "Deploy", "rocket", DeployPage), ("activity", "Activity", "activity", ActivityPage), ("settings", "Settings", "settings", SettingsPage),
)
COMPACT_WIDTH = 900


class MainWindow(QMainWindow):
    def __init__(self, controller: Controller):
        super().__init__()
        self.controller, self.store = controller, controller.store
        self.setWindowTitle("Edash Provision")
        self.setWindowIcon(app_icon())
        self.toasts: list[Toast] = []
        self.compact = None
        root = QWidget()
        outer = QHBoxLayout(root)
        outer.setContentsMargins(0, 0, 0, 0)
        outer.setSpacing(0)
        self.sidebar = QWidget()
        self.sidebar.setObjectName("Sidebar")
        self.sidebar.setAttribute(Qt.WidgetAttribute.WA_StyledBackground)
        side = QVBoxLayout(self.sidebar)
        side.setContentsMargins(12, 18, 12, 14)
        side.setSpacing(2)
        brand = QHBoxLayout()
        brand.setContentsMargins(2, 0, 0, 14)
        brand.setSpacing(10)
        brand.addWidget(Icon("school", "on_accent", 18, "accent"))
        self.brand = QWidget()
        words = QVBoxLayout(self.brand)
        words.setContentsMargins(0, 0, 0, 0)
        words.setSpacing(0)
        words.addWidget(text_label("Edash Provision", "brand", wrap=False))
        words.addWidget(text_label(f"Version {__version__}", "faint", wrap=False))
        brand.addWidget(self.brand, 1)
        side.addLayout(brand)
        self.pages = Pages()
        self.nav, self.views = {}, {}
        group = QButtonGroup(self)
        for number, (key, title, icon, page) in enumerate(PAGES, 1):
            button = self.nav[key] = NavButton(title, icon)
            button.setToolTip(f"{title} (Ctrl+{number})")
            group.addButton(button)
            button.clicked.connect(lambda _=False, name=key: self.open(name))
            side.addWidget(button)
            view = self.views[key] = page(controller)
            self.pages.addWidget(view)
            QShortcut(QKeySequence(f"Ctrl+{number}"), self, lambda name=key: self.open(name))
        side.addStretch()
        self.theme_button = Button("", "ghost", "moon")
        self.theme_button.clicked.connect(self._toggle_theme)
        side.addWidget(self.theme_button)
        outer.addWidget(self.sidebar)

        main = QVBoxLayout()
        main.setSpacing(0)
        self.progress = ProgressLine()
        main.addWidget(self.progress)
        main.addWidget(self.pages, 1)
        self.footer = QWidget()
        self.footer.setObjectName("Footer")
        self.footer.setAttribute(Qt.WidgetAttribute.WA_StyledBackground)
        row = QHBoxLayout(self.footer)
        row.setContentsMargins(20, 8, 20, 8)
        row.setSpacing(12)
        row.addWidget(Spinner(16))
        self.status = text_label("", "soft")
        row.addWidget(self.status, 1)
        details, stop = Button("View log", "ghost"), Button("Stop")
        details.clicked.connect(lambda: self.open("activity"))
        stop.clicked.connect(controller.cancel)
        row.addWidget(details)
        row.addWidget(stop)
        self.footer.hide()
        main.addWidget(self.footer)
        outer.addLayout(main, 1)
        self.setCentralWidget(root)

        controller.toast.connect(self.show_toast)
        controller.navigate.connect(self.open)
        controller.busy_changed.connect(self._busy)
        controller.inbox_changed.connect(self._badge)
        controller.data_changed.connect(self._badge)
        THEME.changed.connect(self._themed)
        for keys, action in (("Ctrl++", lambda: self._zoom(1)), ("Ctrl+=", lambda: self._zoom(1)), ("Ctrl+-", lambda: self._zoom(-1)), ("Ctrl+0", lambda: self._zoom(0))):
            QShortcut(QKeySequence(keys), self, action)
        self._themed()
        screen = self.screen().availableGeometry()
        self.setMinimumSize(min(640, screen.width()), min(480, screen.height()))
        self.resize(min(1180, screen.width() - 60), min(800, screen.height() - 80))
        self.open(self.store.preferences["lastPage"] if self.store.preferences["lastPage"] in self.views else "dashboard")
        controller.log(f"Edash Provision {__version__} · Python {sys.version.split()[0]}")
        controller.log(f"App data: {self.store.folder}")
        if self.store.warning:
            controller.log("WARNING: " + self.store.warning)
            self.show_toast(self.store.warning, "warn")

    def open(self, name):
        self.nav[name].setChecked(True)
        self.pages.show_page(self.views[name])
        self.store.preferences["lastPage"] = name  # Written with the next save or on close.

    def _toggle_theme(self):
        # The Settings control applies and saves the change.
        self.views["settings"].theme.set("light" if THEME.name == "dark" else "dark")

    def _zoom(self, direction):
        index = SCALES.index(THEME.scale)
        value = 100 if not direction else SCALES[max(0, min(len(SCALES) - 1, index + direction))]
        self.views["settings"].scale.set(value)

    def _themed(self):
        app = QApplication.instance()
        app.styleHints().setColorScheme(Qt.ColorScheme.Dark if THEME.name == "dark" else Qt.ColorScheme.Light)
        app.setPalette(palette())
        app.setStyleSheet(stylesheet())
        self.theme_button.icon_name = "sun" if THEME.name == "dark" else "moon"
        name = f"Switch to {'light' if THEME.name == 'dark' else 'dark'} theme"
        self.theme_button.setToolTip(name)
        self.theme_button.setAccessibleName(name)
        self._layout(force=True)
        self._stack_toasts()
        for widget in self.findChildren(QWidget):
            widget.updateGeometry()
            widget.update()

    def _layout(self, force=False):
        compact = self.width() < THEME.px(COMPACT_WIDTH)
        if compact != self.compact or force:
            self.compact = compact
            self.sidebar.setFixedWidth(THEME.px(68) + 4 if compact else THEME.px(216))
            self.brand.setVisible(not compact)
            for button in self.nav.values():
                button.compact = compact
                button.update()

    def resizeEvent(self, event):
        super().resizeEvent(event)
        self._layout()
        self._stack_toasts()

    def _busy(self, busy, title):
        self.progress.set_active(busy)
        self.footer.setVisible(busy)
        self.status.setText(title)

    def _badge(self):
        self.nav["registrations"].set_badge(len(self.controller.pending_registrations()))

    def show_toast(self, text, tone="ok"):
        toast = Toast(self, text, tone)
        self.toasts.append(toast)
        toast.destroyed.connect(lambda _=None, item=toast: self.toasts.remove(item) if item in self.toasts else None)
        while len(self.toasts) > 3:
            self.toasts.pop(0).dismiss()
        self._stack_toasts()

    def _stack_toasts(self):
        bottom = 24
        for toast in reversed(self.toasts):
            toast.present(bottom)
            bottom += toast.height() + 10

    def closeEvent(self, event):
        if self.controller.busy:
            if not confirm(self, "Work is still running", "Stop after the current request and close? Completed remote changes are kept.", action="Stop and close", danger=True):
                event.ignore()
                return
            self.controller.cancel()
            self.hide()
            self.controller.pool.waitForDone(90_000)
        try:
            self.store.save()
        except Exception:
            pass  # Closing must not be blocked by an unwritable folder.
        event.accept()


def launch() -> int:
    app = QApplication.instance() or QApplication(sys.argv[:1])
    app.setApplicationName("Edash Provision")
    app.setStyle("Fusion")
    if sys.platform == "win32":
        import ctypes
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("edash.provision")
    store = Store()
    try:
        store.folder.mkdir(parents=True, exist_ok=True)
    except OSError:
        pass  # Saving reports a readable error later.
    lock = QLockFile(str(store.folder / "app.lock"))
    lock.setStaleLockTime(0)
    if not lock.tryLock(200) and lock.error() == QLockFile.LockError.LockFailedError:
        QMessageBox.information(None, "Edash Provision", "Edash Provision is already open with this data folder.")
        return 0
    preferences = store.preferences
    THEME.apply(preferences["theme"], preferences["textScale"], preferences["reduceMotion"])
    window = MainWindow(Controller(store))
    window.show()
    code = app.exec()
    lock.unlock()
    return code
