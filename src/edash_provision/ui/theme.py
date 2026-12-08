"""Colors, type scale, icons, and the application stylesheet."""

from functools import lru_cache

from PySide6.QtCore import QByteArray, QObject, QRectF, Qt, Signal
from PySide6.QtGui import QColor, QIcon, QPainter, QPalette, QPixmap
from PySide6.QtSvg import QSvgRenderer

LIGHT = {
    "bg": "#f5f8f6", "side": "#ffffff", "card": "#ffffff", "raised": "#ffffff", "field": "#ffffff", "line": "#e1eae6", "line_strong": "#c3d5cd",
    "ink": "#0f2f2a", "soft": "#51706a", "faint": "#66807a", "hover": "#f0f6f3", "accent": "#1a7265", "accent_hover": "#145d55",
    "accent_press": "#0f4a44", "on_accent": "#ffffff", "accent_soft": "#e4f4ec", "accent_text": "#145d55", "danger": "#b3362a",
    "danger_hover": "#962a20", "danger_soft": "#fdeeeb", "warn": "#8a5a00", "warn_soft": "#fdf3dc", "info": "#24588f", "info_soft": "#e8f0fa",
    "console": "#10211e", "console_ink": "#d5ebe3", "shadow": 14,
}
DARK = {
    "bg": "#0d1412", "side": "#111a18", "card": "#151f1c", "raised": "#1a2522", "field": "#111a18", "line": "#24322e", "line_strong": "#385049",
    "ink": "#e7f1ed", "soft": "#a3bab3", "faint": "#86a098", "hover": "#1c2925", "accent": "#3fb590", "accent_hover": "#55c79c",
    "accent_press": "#33a581", "on_accent": "#04130f", "accent_soft": "#17332b", "accent_text": "#7fdcbd", "danger": "#e5776b",
    "danger_hover": "#ef9389", "danger_soft": "#3a1f1c", "warn": "#e8b654", "warn_soft": "#352a13", "info": "#8fb9e8", "info_soft": "#1a2a3c",
    "console": "#090f0e", "console_ink": "#cfe6de", "shadow": 60,
}
SCALES = (85, 100, 115, 130, 150)


class Theme(QObject):
    changed = Signal()

    def __init__(self):
        super().__init__()
        self.name, self.scale, self.reduce_motion = "light", 100, False

    @property
    def colors(self) -> dict:
        return DARK if self.name == "dark" else LIGHT

    def color(self, name: str) -> QColor:
        return QColor(self.colors[name])

    def px(self, size: float) -> int:
        return max(1, round(size * self.scale / 100))

    def ms(self, duration: int) -> int:
        return 0 if self.reduce_motion else duration

    def apply(self, name=None, scale=None, reduce_motion=None) -> None:
        self.name = name if name in {"light", "dark"} else self.name
        self.scale = scale if scale in SCALES else self.scale
        self.reduce_motion = self.reduce_motion if reduce_motion is None else bool(reduce_motion)
        self.changed.emit()


THEME = Theme()

# 24x24 line icons drawn for this app.
ICONS = {
    "dashboard": '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    "inbox": '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z"/>',
    "school": '<path d="M12 4 2.5 9 12 14l9.5-5z"/><path d="M6 11.2V16c0 1.4 2.7 2.8 6 2.8s6-1.4 6-2.8v-4.8"/><path d="M21.5 9v5"/>',
    "database": '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    "rocket": '<path d="M12 15l-3-3c.8-4.200 3.600-8.600 11-9-.4 7.400-4.800 10.200-9 11z"/><path d="M9 12H5l2-3.500h3.500"/><path d="M12 15v4l3.500-2V13.500"/><path d="M6 16c-1.500 1-2 4-2 4s3-.5 4-2"/>',
    "activity": '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    "settings": '<circle cx="12" cy="12" r="3"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M18.700 5.300l-2.100 2.100M7.400 16.600l-2.100 2.100"/>',
    "refresh": '<path d="M20 11a8 8 0 0 0-14.300-4L3 9.500"/><path d="M3 4v5.500h5.500"/><path d="M4 13a8 8 0 0 0 14.300 4l2.700-2.500"/><path d="M21 20v-5.500h-5.500"/>',
    "plus": '<path d="M12 5v14M5 12h14"/>',
    "check": '<path d="M4.500 12.500l5 5 10-11"/>',
    "alert": '<path d="M12 3.500 2.500 20h19z"/><path d="M12 10v4.500M12 17.200v.3"/>',
    "info": '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.500M12 7.500v.3"/>',
    "x": '<path d="M6 6l12 12M18 6 6 18"/>',
    "shield": '<path d="M12 3l8 3v6c0 4.500-3.200 7.800-8 9-4.800-1.200-8-4.500-8-9V6z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>',
    "key": '<circle cx="8" cy="15.500" r="4.500"/><path d="M11.300 12.200 20 3.500M16 7.500l3 3"/>',
    "file": '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/>',
    "folder": '<path d="M3 6.500A1.500 1.500 0 0 1 4.500 5H9l2 2.500h8.500A1.500 1.500 0 0 1 21 9v9a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18z"/>',
    "trash": '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    "edit": '<path d="M4 20l1-4.500L16.500 4l3.500 3.500L8.500 19z"/>',
    "moon": '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z"/>',
    "sun": '<circle cx="12" cy="12" r="4"/><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M18.700 5.300l-1.400 1.400M6.700 17.300l-1.400 1.400"/>',
    "search": '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>',
}


@lru_cache(maxsize=256)
def _renderer(name: str, color: str) -> QSvgRenderer:
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="{color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{ICONS[name]}</svg>'
    return QSvgRenderer(QByteArray(svg.encode()))


def draw_icon(painter: QPainter, name: str, rect: QRectF, color: QColor) -> None:
    _renderer(name, color.name()).render(painter, rect)


def pixmap(name: str, color: QColor, size: int, ratio: float = 2.0) -> QPixmap:
    image = QPixmap(round(size * ratio), round(size * ratio))
    image.fill(Qt.GlobalColor.transparent)
    painter = QPainter(image)
    draw_icon(painter, name, QRectF(0, 0, image.width(), image.height()), color)
    painter.end()
    image.setDevicePixelRatio(ratio)
    return image


def app_icon() -> QIcon:
    image = QPixmap(128, 128)
    image.fill(Qt.GlobalColor.transparent)
    painter = QPainter(image)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    painter.setPen(Qt.PenStyle.NoPen)
    painter.setBrush(QColor(LIGHT["accent"]))
    painter.drawRoundedRect(QRectF(4, 4, 120, 120), 30, 30)
    draw_icon(painter, "school", QRectF(26, 26, 76, 76), QColor("#ffffff"))
    painter.end()
    return QIcon(image)


def palette() -> QPalette:
    """Follow the app's theme everywhere, whatever the Windows theme is."""
    color, role, result = THEME.color, QPalette.ColorRole, QPalette()
    for name, roles in (("bg", (role.Window, role.AlternateBase)), ("field", (role.Base,)), ("card", (role.Button,)), ("raised", (role.ToolTipBase,)),
                        ("ink", (role.WindowText, role.Text, role.ButtonText, role.ToolTipText, role.BrightText)), ("accent", (role.Highlight, role.Link)),
                        ("on_accent", (role.HighlightedText,)), ("faint", (role.PlaceholderText,)), ("line_strong", (role.Mid,)), ("line", (role.Midlight, role.Light)),
                        ("soft", (role.Dark, role.Shadow))):
        for item in roles:
            result.setColor(item, color(name))
    for item in (role.WindowText, role.Text, role.ButtonText):
        result.setColor(QPalette.ColorGroup.Disabled, item, color("faint"))
    return result


def stylesheet() -> str:
    c, px = THEME.colors, THEME.px
    return f"""
    * {{ font-family: "Segoe UI Variable Text", "Segoe UI", "Inter", sans-serif; font-size: {px(13)}px; color: {c['ink']}; }}
    QMainWindow, QDialog, QWidget#Page, QWidget#PageBody, QScrollArea {{ background: {c['bg']}; border: none; }}
    QWidget#Sidebar {{ background: {c['side']}; border-right: 1px solid {c['line']}; }}
    QLabel {{ background: transparent; }}
    QLabel[role="title"] {{ font-family: "Segoe UI Variable Display", "Segoe UI Semibold", "Segoe UI"; font-size: {px(24)}px; font-weight: 600; }}
    QLabel[role="heading"] {{ font-size: {px(15)}px; font-weight: 600; }}
    QLabel[role="brand"] {{ font-size: {px(15)}px; font-weight: 700; }}
    QLabel[role="value"] {{ font-family: "Segoe UI Variable Display", "Segoe UI"; font-size: {px(26)}px; font-weight: 600; }}
    QLabel[role="label"] {{ font-weight: 600; font-size: {px(12)}px; color: {c['soft']}; }}
    QLabel[role="soft"] {{ color: {c['soft']}; }}
    QLabel[role="faint"] {{ color: {c['faint']}; font-size: {px(12)}px; }}
    QLabel[role="error"] {{ color: {c['danger']}; }}
    QLabel[role="mono"] {{ font-family: "Cascadia Mono", Consolas, monospace; font-size: {px(12)}px; color: {c['soft']}; }}
    QLineEdit, QComboBox, QPlainTextEdit {{ background: {c['field']}; border: 1px solid {c['line_strong']}; border-radius: {px(8)}px; padding: {px(7)}px {px(10)}px;
        selection-background-color: {c['accent']}; selection-color: {c['on_accent']}; }}
    QLineEdit:hover, QComboBox:hover, QPlainTextEdit:hover {{ border-color: {c['accent']}; }}
    QLineEdit:focus, QComboBox:focus, QPlainTextEdit:focus {{ border: 2px solid {c['accent']}; padding: {px(6)}px {px(9)}px; }}
    QLineEdit:disabled, QComboBox:disabled {{ color: {c['faint']}; background: {c['bg']}; border-color: {c['line']}; }}
    QLineEdit[invalid="true"] {{ border-color: {c['danger']}; }}
    QComboBox::drop-down {{ border: none; width: {px(26)}px; }}
    QComboBox {{ combobox-popup: 0; }}
    QComboBoxPrivateContainer {{ background: transparent; border: none; margin: 0; padding: 0; }}
    QListView#Options {{ background: {c['raised']}; border: 1px solid {c['line_strong']}; border-radius: {px(10)}px; padding: {px(6)}px; outline: none; }}
    QListView#Options::item {{ border: none; }}
    QPlainTextEdit#Console {{ background: {c['console']}; color: {c['console_ink']}; border: none; border-radius: {px(12)}px; padding: {px(14)}px;
        font-family: "Cascadia Mono", Consolas, monospace; font-size: {px(12)}px; }}
    QPlainTextEdit#Code {{ font-family: "Cascadia Mono", Consolas, monospace; font-size: {px(12)}px; }}
    QTableView {{ background: {c['card']}; border: none; gridline-color: transparent; outline: none; selection-background-color: transparent; }}
    QTableView::item {{ border: none; padding: 0 {px(10)}px; }}
    QHeaderView, QHeaderView::section {{ background: {c['card']}; color: {c['faint']}; border: none; }}
    QHeaderView::section {{ border-bottom: 1px solid {c['line']}; padding: {px(9)}px {px(10)}px; font-size: {px(12)}px; font-weight: 600; text-align: left; }}
    QTableCornerButton::section {{ background: {c['card']}; border: none; }}
    QScrollBar:vertical {{ background: transparent; width: 10px; margin: 2px; }}
    QScrollBar:horizontal {{ background: transparent; height: 10px; margin: 2px; }}
    QScrollBar::handle {{ background: {c['line_strong']}; border-radius: 3px; min-height: 32px; min-width: 32px; }}
    QScrollBar::handle:hover {{ background: {c['faint']}; }}
    QScrollBar::add-line, QScrollBar::sub-line {{ width: 0; height: 0; }}
    QScrollBar::add-page, QScrollBar::sub-page {{ background: transparent; }}
    QToolTip {{ background: {c['raised']}; color: {c['ink']}; border: 1px solid {c['line_strong']}; padding: 5px 8px; }}
    QWidget#Footer {{ background: {c['side']}; border-top: 1px solid {c['line']}; }}
    """
