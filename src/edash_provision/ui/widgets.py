"""Reusable animated widgets. Each reads the theme when it paints, so themes switch live."""

from PySide6.QtCore import (QAbstractAnimation, QEasingCurve, QEvent, QPoint, QPointF, QPropertyAnimation, QRect, QRectF, QSize, Qt, QTimer,
                            QVariantAnimation, Signal)
from PySide6.QtGui import QColor, QFontMetrics, QLinearGradient, QPainter, QPainterPath, QPen
from PySide6.QtWidgets import (QAbstractButton, QAbstractItemView, QCheckBox, QComboBox, QFileDialog, QFrame, QGraphicsOpacityEffect, QHBoxLayout, QHeaderView,
                               QLabel, QLayout, QLineEdit, QListView, QPushButton, QScrollArea, QSizePolicy, QStackedWidget, QStyle, QStyledItemDelegate, QTableWidget,
                               QTableWidgetItem, QVBoxLayout, QWidget)

from .theme import THEME, draw_icon


def blend(first: QColor, second: QColor, amount: float) -> QColor:
    amount = max(0.0, min(1.0, amount))
    return QColor.fromRgbF(*(a + (b - a) * amount for a, b in zip(first.getRgbF(), second.getRgbF())))


def text_label(text="", role="", wrap=True) -> QLabel:
    label = QLabel(text)
    label.setTextFormat(Qt.TextFormat.PlainText)
    if role:
        label.setProperty("role", role)
    label.setWordWrap(wrap)
    return label


class Hover:
    """Animate `hover_amount` between 0 and 1 for a widget that paints itself."""

    def __init__(self, widget, duration=150):
        self.widget, self.amount = widget, 0.0
        self.duration = duration
        self.animation = QVariantAnimation(widget)
        self.animation.setEasingCurve(QEasingCurve.Type.OutCubic)
        self.animation.valueChanged.connect(self._step)

    def _step(self, value):
        self.amount = float(value)
        self.widget.update()

    def to(self, value: float):
        self.animation.stop()
        if not THEME.ms(self.duration):
            self._step(value)
            return
        self.animation.setDuration(self.duration)
        self.animation.setStartValue(self.amount)
        self.animation.setEndValue(float(value))
        self.animation.start()


class KeyboardFocus:
    """Show the focus ring only for keyboard focus, not after a click or on start-up."""

    keyboard = False

    def focusInEvent(self, event):
        self.keyboard = event.reason() in (Qt.FocusReason.TabFocusReason, Qt.FocusReason.BacktabFocusReason, Qt.FocusReason.ShortcutFocusReason)
        super().focusInEvent(event)

    def focusOutEvent(self, event):
        self.keyboard = False
        super().focusOutEvent(event)


class Spinner(QWidget):
    def __init__(self, size=18, color="accent", parent=None):
        super().__init__(parent)
        self.angle, self.color_name, self.base = 0, color, size
        self.setFixedSize(size, size)
        self.timer = QTimer(self)
        self.timer.setInterval(16)
        self.timer.timeout.connect(self._step)

    def _step(self):
        self.angle = (self.angle + 6) % 360
        self.update()

    def showEvent(self, event):
        self.timer.start()
        super().showEvent(event)

    def hideEvent(self, event):
        self.timer.stop()
        super().hideEvent(event)

    def paintEvent(self, _):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        paint_spinner(painter, QRectF(self.rect()), THEME.color(self.color_name), self.angle)


def paint_spinner(painter, rect, color, angle):
    width = max(2.0, rect.width() / 9)
    area = rect.adjusted(width, width, -width, -width)
    track = QColor(color)
    track.setAlphaF(0.2)
    painter.setPen(QPen(track, width))
    painter.drawEllipse(area)
    painter.setPen(QPen(color, width, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap))
    painter.drawArc(area, -angle * 16, 100 * 16)


class Button(KeyboardFocus, QPushButton):
    """primary, secondary, ghost, or danger; with hover, focus, and loading states."""

    def __init__(self, text, kind="secondary", icon="", parent=None):
        super().__init__(text, parent)
        self.kind, self.icon_name = kind, icon
        self.hover = Hover(self)
        self.loading, self.angle = False, 0
        self.timer = QTimer(self)
        self.timer.setInterval(16)
        self.timer.timeout.connect(self._spin)
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setSizePolicy(QSizePolicy.Policy.Fixed, QSizePolicy.Policy.Fixed)

    def set_loading(self, loading: bool):
        self.loading = loading
        self.timer.start() if loading else self.timer.stop()
        self.updateGeometry()
        self.update()

    def _spin(self):
        self.angle = (self.angle + 6) % 360
        self.update()

    def _font(self):
        font = self.font()
        font.setPixelSize(THEME.px(13))
        font.setWeight(font.Weight.DemiBold)
        return font

    def sizeHint(self):
        width = QFontMetrics(self._font()).horizontalAdvance(self.text())
        icon = THEME.px(16) + (THEME.px(8) if self.text() else 0) if self.icon_name or self.loading else 0
        return QSize(width + icon + THEME.px(28 if self.text() else 18), THEME.px(36))

    minimumSizeHint = sizeHint

    def enterEvent(self, event):
        if self.isEnabled():
            self.hover.to(1)
        super().enterEvent(event)

    def leaveEvent(self, event):
        self.hover.to(0)
        super().leaveEvent(event)

    def changeEvent(self, event):
        if event.type() == QEvent.Type.EnabledChange:
            self.hover.to(0)
            self.setCursor(Qt.CursorShape.PointingHandCursor if self.isEnabled() else Qt.CursorShape.ArrowCursor)
        super().changeEvent(event)

    def paintEvent(self, _):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        color, amount = THEME.color, self.hover.amount
        rect = QRectF(self.rect()).adjusted(1, 1, -1, -1)
        radius = THEME.px(9)
        border = None
        if self.kind in {"primary", "danger"}:
            base = "accent" if self.kind == "primary" else "danger"
            fill = blend(color(base), color(base + "_hover"), amount)
            if self.isDown() and self.kind == "primary":
                fill = color("accent_press")
            ink = color("on_accent") if self.kind == "primary" or THEME.name == "dark" else QColor("#ffffff")
        elif self.kind == "ghost":
            fill = color("hover")
            fill.setAlphaF(amount)
            ink = blend(color("soft"), color("ink"), amount)
        else:
            fill = blend(color("card"), color("accent_soft"), amount)
            border = blend(color("line_strong"), color("accent"), amount)
            ink = blend(color("ink"), color("accent_text"), amount)
        if not self.isEnabled():
            painter.setOpacity(0.45 if not self.loading else 0.8)
        painter.setPen(QPen(border, 1) if border else Qt.PenStyle.NoPen)
        painter.setBrush(fill)
        painter.drawRoundedRect(rect, radius, radius)
        if self.keyboard and self.isEnabled():
            painter.setPen(QPen(color("accent_text" if self.kind != "primary" else "ink"), 2))
            painter.setBrush(Qt.BrushStyle.NoBrush)
            painter.drawRoundedRect(rect, radius, radius)
        painter.setFont(self._font())
        size = THEME.px(16)
        advance = painter.fontMetrics().horizontalAdvance(self.text())
        lead = size + (THEME.px(8) if self.text() else 0) if self.icon_name or self.loading else 0
        x = (self.width() - advance - lead) / 2
        box = QRectF(x, (self.height() - size) / 2, size, size)
        if self.loading:
            paint_spinner(painter, box, ink, self.angle)
        elif self.icon_name:
            draw_icon(painter, self.icon_name, box, ink)
        painter.setPen(ink)
        painter.drawText(QRectF(x + lead, 0, advance + 4, self.height()), Qt.AlignmentFlag.AlignVCenter | Qt.AlignmentFlag.AlignLeft, self.text())


class NavButton(KeyboardFocus, QAbstractButton):
    def __init__(self, text, icon, parent=None):
        super().__init__(parent)
        self.setText(text)
        self.setAccessibleName(text)
        self.setCheckable(True)
        self.setAutoExclusive(True)
        self.icon_name, self.badge, self.compact = icon, 0, False
        self.hover = Hover(self)
        self.active = Hover(self, 200)
        self.toggled.connect(lambda on: self.active.to(1 if on else 0))
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Fixed)

    def set_badge(self, count: int):
        self.badge = count
        self.setAccessibleDescription(f"{count} new" if count else "")
        self.update()

    def sizeHint(self):
        return QSize(THEME.px(48), THEME.px(42))

    def enterEvent(self, event):
        self.hover.to(1)
        super().enterEvent(event)

    def leaveEvent(self, event):
        self.hover.to(0)
        super().leaveEvent(event)

    def paintEvent(self, _):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        color, active = THEME.color, self.active.amount
        fill = blend(color("side"), color("hover"), self.hover.amount)
        fill = blend(fill, color("accent_soft"), active)
        rect = QRectF(self.rect()).adjusted(1, 2, -1, -2)
        painter.setPen(QPen(color("accent"), 1.5) if self.keyboard else Qt.PenStyle.NoPen)
        painter.setBrush(fill)
        painter.drawRoundedRect(rect, THEME.px(9), THEME.px(9))
        if active > 0:
            painter.setPen(Qt.PenStyle.NoPen)
            painter.setBrush(color("accent"))
            height = rect.height() * 0.5 * active
            painter.drawRoundedRect(QRectF(rect.left(), rect.center().y() - height / 2, 3, height), 1.5, 1.5)
        ink = blend(blend(color("soft"), color("ink"), self.hover.amount), color("accent_text"), active)
        size = THEME.px(18)
        x = (self.width() - size) / 2 if self.compact else THEME.px(14)
        draw_icon(painter, self.icon_name, QRectF(x, (self.height() - size) / 2, size, size), ink)
        if not self.compact:
            font = self.font()
            font.setPixelSize(THEME.px(13))
            font.setWeight(font.Weight.DemiBold if self.isChecked() else font.Weight.Medium)
            painter.setFont(font)
            painter.setPen(ink)
            painter.drawText(self.rect().adjusted(THEME.px(44), 0, -8, 0), Qt.AlignmentFlag.AlignVCenter, self.text())
        if self.badge:
            text = str(min(self.badge, 99))
            font = self.font()
            font.setPixelSize(THEME.px(11))
            font.setBold(True)
            painter.setFont(font)
            width = max(THEME.px(20), painter.fontMetrics().horizontalAdvance(text) + THEME.px(10))
            height = THEME.px(18)
            spot = QRectF(self.width() - width - (2 if self.compact else THEME.px(12)), 3 if self.compact else (self.height() - height) / 2, width, height)
            painter.setPen(Qt.PenStyle.NoPen)
            painter.setBrush(color("accent"))
            painter.drawRoundedRect(spot, height / 2, height / 2)
            painter.setPen(color("on_accent"))
            painter.drawText(spot, Qt.AlignmentFlag.AlignCenter, text)


class Card(QFrame):
    """A rounded surface. Interactive cards lift on hover and can be clicked."""

    clicked = Signal()

    def __init__(self, parent=None, interactive=False, padding=20):
        super().__init__(parent)
        self.interactive = interactive
        self.hover = Hover(self, 180)
        self.body = QVBoxLayout(self)
        self.body.setContentsMargins(padding, padding, padding, padding)
        self.body.setSpacing(12)
        if interactive:
            self.setCursor(Qt.CursorShape.PointingHandCursor)
            self.setFocusPolicy(Qt.FocusPolicy.TabFocus)

    def enterEvent(self, event):
        self.hover.to(1 if self.interactive else 0)
        super().enterEvent(event)

    def leaveEvent(self, event):
        self.hover.to(0)
        super().leaveEvent(event)

    def mouseReleaseEvent(self, event):
        if self.interactive and event.button() == Qt.MouseButton.LeftButton and self.rect().contains(event.position().toPoint()):
            self.clicked.emit()
        super().mouseReleaseEvent(event)

    def keyPressEvent(self, event):
        if self.interactive and event.key() in (Qt.Key.Key_Return, Qt.Key.Key_Space):
            self.clicked.emit()
        else:
            super().keyPressEvent(event)

    def paintEvent(self, _):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        radius = THEME.px(14)
        rect = QRectF(self.rect()).adjusted(3, 2, -3, -4)
        painter.setPen(Qt.PenStyle.NoPen)
        alpha = THEME.colors["shadow"] * (0.35 + 0.65 * self.hover.amount)
        for spread in (1, 2, 3):
            painter.setBrush(QColor(10, 54, 50, round(alpha / (spread * 1.6))))
            painter.drawRoundedRect(rect.adjusted(-spread + 1, 0, spread - 1, spread), radius + spread, radius + spread)
        focus = self.interactive and self.hasFocus()
        painter.setPen(QPen(THEME.color("accent") if focus else blend(THEME.color("line"), THEME.color("accent"), self.hover.amount * 0.7), 2 if focus else 1))
        painter.setBrush(THEME.color("card"))
        painter.drawRoundedRect(rect, radius, radius)


class Icon(QWidget):
    """A line icon, optionally on a soft tinted tile."""

    def __init__(self, name, color="accent_text", size=20, tile="", parent=None):
        super().__init__(parent)
        self.name, self.color_name, self.base, self.tile = name, color, size, tile
        THEME.changed.connect(self._resize)
        self._resize()

    def _resize(self):
        size = THEME.px(self.base * 2 if self.tile else self.base)
        self.setFixedSize(size, size)

    def set(self, name=None, color=None, tile=None):
        self.name, self.color_name = name or self.name, color or self.color_name
        self.tile = self.tile if tile is None else tile
        self.update()

    def paintEvent(self, _):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        rect = QRectF(self.rect())
        if self.tile:
            painter.setPen(Qt.PenStyle.NoPen)
            painter.setBrush(THEME.color(self.tile))
            painter.drawRoundedRect(rect, THEME.px(11), THEME.px(11))
            inset = rect.width() / 4
            rect = rect.adjusted(inset, inset, -inset, -inset)
        draw_icon(painter, self.name, rect, THEME.color(self.color_name))


TONES = {"ok": ("accent_text", "accent_soft"), "warn": ("warn", "warn_soft"), "error": ("danger", "danger_soft"),
         "info": ("info", "info_soft"), "none": ("soft", "hover")}


class StatTile(Card):
    def __init__(self, icon, title, parent=None):
        super().__init__(parent, interactive=True, padding=18)
        row = QHBoxLayout()
        row.addWidget(Icon(icon, size=18, tile="accent_soft"))
        row.addStretch()
        self.body.addLayout(row)
        self.value = text_label("—", "value", wrap=False)
        self.body.addWidget(self.value)
        self.body.addWidget(text_label(title, "label"))
        self.note = text_label("", "faint")
        self.body.addWidget(self.note)
        self.body.addStretch()
        self.setAccessibleName(title)

    def set(self, value, note):
        self.value.setText(str(value))
        self.note.setText(note)


class EmptyState(QWidget):
    def __init__(self, icon, title, text, button="", parent=None):
        super().__init__(parent)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(24, 40, 24, 40)
        layout.setSpacing(10)
        layout.addStretch()
        self.icon = Icon(icon, size=26, tile="accent_soft")
        layout.addWidget(self.icon, 0, Qt.AlignmentFlag.AlignHCenter)
        self.title, self.text = text_label(title, "heading"), text_label(text, "soft")
        for label in (self.title, self.text):
            label.setAlignment(Qt.AlignmentFlag.AlignCenter)
            layout.addWidget(label)
        self.button = Button(button or "Continue", "primary")
        self.button.setVisible(bool(button))
        layout.addSpacing(6)
        layout.addWidget(self.button, 0, Qt.AlignmentFlag.AlignHCenter)
        layout.addStretch()

    def set(self, icon, title, text, button="", tone="ok"):
        self.icon.set(icon, *TONES[tone])
        self.title.setText(title)
        self.text.setText(text)
        self.button.setText(button)
        self.button.updateGeometry()
        self.button.setVisible(bool(button))


class Skeleton(QWidget):
    """Shimmering placeholder rows while data loads."""

    def __init__(self, rows=6, parent=None):
        super().__init__(parent)
        self.rows, self.phase = rows, 0.0
        self.timer = QTimer(self)
        self.timer.setInterval(24)
        self.timer.timeout.connect(self._step)
        self.setMinimumHeight(rows * 52)

    def _step(self):
        self.phase = (self.phase + 0.025) % 1.6
        self.update()

    def showEvent(self, event):
        if not THEME.reduce_motion:
            self.timer.start()
        super().showEvent(event)

    def hideEvent(self, event):
        self.timer.stop()
        super().hideEvent(event)

    def paintEvent(self, _):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        painter.setPen(Qt.PenStyle.NoPen)
        base, light = THEME.color("hover"), blend(THEME.color("hover"), THEME.color("line"), 0.9)
        gradient = QLinearGradient(QPointF((self.phase - 0.5) * self.width(), 0), QPointF((self.phase + 0.1) * self.width(), 0))
        for stop, color in ((0, base), (0.5, light), (1, base)):
            gradient.setColorAt(stop, color)
        painter.setBrush(gradient)
        for row in range(self.rows):
            y = row * 52 + 16
            for start, width in ((0.02, 0.3), (0.38, 0.2), (0.64, 0.14), (0.84, 0.13)):
                painter.drawRoundedRect(QRectF(start * self.width(), y, width * self.width(), 18), 6, 6)


class Toast(QWidget):
    def __init__(self, parent, text, tone="ok"):
        super().__init__(parent)
        self.tone = tone
        row = QHBoxLayout(self)
        row.setContentsMargins(16, 12, 16, 12)
        row.setSpacing(12)
        icon = {"ok": "check", "warn": "alert", "error": "alert"}.get(tone, "info")
        row.addWidget(Icon(icon, TONES[tone][0], 18), 0, Qt.AlignmentFlag.AlignTop)
        self.label = text_label(text)
        row.addWidget(self.label, 1)
        self.setAccessibleName(text)
        self.move_animation = QPropertyAnimation(self, b"pos", self)
        self.move_animation.setEasingCurve(QEasingCurve.Type.OutCubic)
        QTimer.singleShot(7000 if tone == "error" else 4200, self.dismiss)

    def present(self, bottom):
        parent = self.parentWidget()
        self.label.ensurePolished()
        width = min(THEME.px(360), parent.width() - 110, self.label.fontMetrics().horizontalAdvance(self.label.text()) + 8)
        self.label.setFixedSize(width, max(THEME.px(20), self.label.heightForWidth(width)))
        self.layout().activate()
        self.adjustSize()
        end = QPoint(parent.width() - self.width() - 24, parent.height() - self.height() - bottom)
        self.move_animation.setDuration(THEME.ms(260))
        self.move_animation.setStartValue(end + QPoint(40, 0))
        self.move_animation.setEndValue(end)
        self.show()
        self.raise_()
        self.move_animation.start()

    def dismiss(self):
        self.hide()
        self.deleteLater()

    def mousePressEvent(self, _):
        self.dismiss()

    def paintEvent(self, _):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        rect = QRectF(self.rect()).adjusted(1, 1, -1, -1)
        painter.setPen(QPen(THEME.color("line_strong"), 1))
        painter.setBrush(THEME.color("raised"))
        painter.drawRoundedRect(rect, 12, 12)
        path = QPainterPath()
        path.addRoundedRect(rect, 12, 12)
        painter.setClipPath(path)
        painter.fillRect(QRectF(rect.left(), rect.top(), 4, rect.height()), THEME.color(TONES[self.tone][0]))


class ProgressLine(QWidget):
    """Thin moving bar while a job runs."""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setFixedHeight(3)
        self.phase, self.active = 0.0, False
        self.timer = QTimer(self)
        self.timer.setInterval(16)
        self.timer.timeout.connect(self._step)

    def set_active(self, active):
        self.active = active
        self.timer.start() if active and not THEME.reduce_motion else self.timer.stop()
        self.update()

    def _step(self):
        self.phase = (self.phase + 0.011) % 1.3
        self.update()

    def paintEvent(self, _):
        if not self.active:
            return
        painter = QPainter(self)
        painter.fillRect(self.rect(), THEME.color("accent_soft"))
        if THEME.reduce_motion:
            painter.fillRect(self.rect(), THEME.color("accent"))
        else:
            painter.fillRect(QRectF((self.phase - 0.3) * self.width(), 0, self.width() * 0.3, 3), THEME.color("accent"))


class Switch(KeyboardFocus, QCheckBox):
    """A checkbox drawn as a sliding switch."""

    def __init__(self, text="", parent=None):
        super().__init__(text, parent)
        self.slide = Hover(self, 160)
        self.toggled.connect(lambda on: self.slide.to(1 if on else 0))
        self.setCursor(Qt.CursorShape.PointingHandCursor)

        policy = self.sizePolicy()
        policy.setHeightForWidth(True)
        policy.setHorizontalPolicy(QSizePolicy.Policy.Preferred)
        self.setSizePolicy(policy)

    def sizeHint(self):
        return QSize(THEME.px(50) + self.fontMetrics().horizontalAdvance(self.text()) + 8, THEME.px(28))

    def minimumSizeHint(self):
        return QSize(THEME.px(180), THEME.px(28))

    def hasHeightForWidth(self):
        return True

    def heightForWidth(self, width):
        area = QRect(0, 0, max(1, width - THEME.px(50)), 1000)
        return max(THEME.px(28), self.fontMetrics().boundingRect(area, Qt.TextFlag.TextWordWrap, self.text()).height() + 6)

    def hitButton(self, _):
        return True

    def paintEvent(self, _):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        if not self.isEnabled():
            painter.setOpacity(0.5)
        width, height = THEME.px(38), THEME.px(22)
        track = QRectF(2, (self.height() - height) / 2, width, height)
        painter.setPen(QPen(THEME.color("ink"), 2) if self.keyboard else Qt.PenStyle.NoPen)
        painter.setBrush(blend(THEME.color("faint"), THEME.color("accent"), self.slide.amount))
        painter.drawRoundedRect(track, height / 2, height / 2)
        knob = height - 6
        painter.setPen(Qt.PenStyle.NoPen)
        painter.setBrush(QColor("#ffffff"))
        painter.drawEllipse(QRectF(track.left() + 3 + (width - knob - 6) * self.slide.amount, track.top() + 3, knob, knob))
        painter.setPen(THEME.color("ink"))
        painter.drawText(self.rect().adjusted(width + THEME.px(12), 0, 0, 0), Qt.AlignmentFlag.AlignVCenter | Qt.TextFlag.TextWordWrap, self.text())


class OptionDelegate(QStyledItemDelegate):
    """A dropdown option: rounded highlight, and a check beside the current choice."""

    def sizeHint(self, option, index):
        return QSize(0, THEME.px(38))

    def paint(self, painter, option, index):
        combo = self.parent()
        painter.save()
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        rect = QRectF(option.rect).adjusted(0, 1, 0, -1)
        current = index.row() == combo.currentIndex()
        if option.state & (QStyle.StateFlag.State_Selected | QStyle.StateFlag.State_MouseOver):
            painter.setPen(Qt.PenStyle.NoPen)
            painter.setBrush(THEME.color("accent_soft"))
            painter.drawRoundedRect(rect, THEME.px(7), THEME.px(7))
        font = combo.font()
        font.setPixelSize(THEME.px(13))
        font.setWeight(font.Weight.DemiBold if current else font.Weight.Normal)
        painter.setFont(font)
        size = THEME.px(16)
        area = rect.adjusted(THEME.px(10), 0, -(THEME.px(18) + size), 0)
        painter.setPen(THEME.color("accent_text" if current else "ink"))
        painter.drawText(area, Qt.AlignmentFlag.AlignVCenter, painter.fontMetrics().elidedText(str(index.data() or ""), Qt.TextElideMode.ElideRight, int(area.width())))
        if current:
            draw_icon(painter, "check", QRectF(rect.right() - size - THEME.px(8), rect.center().y() - size / 2, size, size), THEME.color("accent_text"))
        painter.restore()


class Combo(QComboBox):
    """A themed dropdown. It ignores the wheel, so scrolling a form never changes it."""

    ROWS = 8

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setFocusPolicy(Qt.FocusPolicy.StrongFocus)
        self.setMinimumHeight(THEME.px(36))
        self.setMaxVisibleItems(self.ROWS)
        options = QListView()
        options.setObjectName("Options")
        options.setMouseTracking(True)
        options.setVerticalScrollMode(QAbstractItemView.ScrollMode.ScrollPerPixel)
        options.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        self.setView(options)
        self.setItemDelegate(OptionDelegate(self))
        self.popup = self.view().parentWidget()
        # Qt's own frame follows the Windows theme; the list draws its own rounded frame.
        self.popup.setWindowFlags(Qt.WindowType.Popup | Qt.WindowType.FramelessWindowHint | Qt.WindowType.NoDropShadowWindowHint)
        self.popup.setAttribute(Qt.WidgetAttribute.WA_TranslucentBackground)
        self.fade = QPropertyAnimation(self.popup, b"windowOpacity", self)

    def wheelEvent(self, event):
        event.ignore()

    def showPopup(self):
        super().showPopup()
        frame = THEME.px(6) * 2 + 2
        rows = max(1, min(self.count(), self.ROWS))
        height = rows * THEME.px(38) + frame
        screen = self.screen().availableGeometry()
        below = self.mapToGlobal(QPoint(0, self.height() + 4))
        above = self.mapToGlobal(QPoint(0, -height - 4))
        fits = below.y() + height <= screen.bottom() or above.y() < screen.top()
        place = below if fits else above
        height = min(height, screen.bottom() - place.y())
        self.popup.setGeometry(QRect(place, QSize(self.width(), height)))
        self.view().scrollTo(self.model().index(max(0, self.currentIndex()), 0))
        if THEME.ms(120):
            self.fade.setDuration(120)
            self.fade.setStartValue(0.0)
            self.fade.setEndValue(1.0)
            self.fade.start()
        self.update()

    def hidePopup(self):
        super().hidePopup()
        self.update()

    def paintEvent(self, event):
        super().paintEvent(event)
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        x, y = self.width() - THEME.px(18), self.height() / 2
        painter.setPen(QPen(THEME.color("soft"), 1.8, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap))
        tip = -2 if self.popup.isVisible() else 2
        painter.drawPolyline([QPointF(x - 4, y - tip), QPointF(x, y + tip), QPointF(x + 4, y - tip)])


class Segmented(QWidget):
    """Mutually exclusive tabs."""

    changed = Signal(str)

    def __init__(self, options, parent=None):
        super().__init__(parent)
        row = QHBoxLayout(self)
        row.setContentsMargins(0, 0, 0, 0)
        row.setSpacing(4)
        self.buttons, self.value = {}, ""
        for key, label in options:
            button = Button(label, "ghost")
            button.clicked.connect(lambda _=False, name=key: self.select(name))
            row.addWidget(button)
            self.buttons[key] = button
        row.addStretch()
        self.select(options[0][0], emit=False)

    def select(self, key, emit=True):
        self.value = key
        for name, button in self.buttons.items():
            button.kind = "secondary" if name == key else "ghost"
            button.setAccessibleDescription("Selected" if name == key else "")
            button.update()
        if emit:
            self.changed.emit(key)

    def set_label(self, key, text):
        self.buttons[key].setText(text)
        self.buttons[key].updateGeometry()


class Field(QWidget):
    """Label, input, optional Browse button, hint, and inline error."""

    changed = Signal()

    def __init__(self, label, hint="", value="", placeholder="", browse="", password=False, parent=None):
        super().__init__(parent)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(5)
        self.label = text_label(label, "label")
        layout.addWidget(self.label)
        row = QHBoxLayout()
        row.setSpacing(8)
        self.edit = QLineEdit(value)
        self.edit.setPlaceholderText(placeholder)
        self.edit.setAccessibleName(label)
        self.edit.setMinimumHeight(THEME.px(36))
        if password:
            self.edit.setEchoMode(QLineEdit.EchoMode.Password)
        self.label.setBuddy(self.edit)
        row.addWidget(self.edit, 1)
        if browse:
            button = Button("Browse", icon="folder")
            button.clicked.connect(lambda: self._browse(browse))
            row.addWidget(button)
        layout.addLayout(row)
        self.hint_text = hint
        self.hint = text_label(hint, "faint")
        self.hint.setVisible(bool(hint))
        layout.addWidget(self.hint)
        self.edit.textChanged.connect(self._edited)

    def _edited(self):
        self.set_error("")
        self.changed.emit()

    def _browse(self, kinds):
        path, _ = QFileDialog.getOpenFileName(self.window(), self.label.text(), self.text(), kinds)
        if path:
            self.edit.setText(path)

    def text(self):
        return self.edit.text().strip()

    def set_text(self, value):
        self.edit.setText(value)

    def set_error(self, message):
        self.edit.setProperty("invalid", bool(message))
        self.edit.style().unpolish(self.edit)
        self.edit.style().polish(self.edit)
        self.hint.setProperty("role", "error" if message else "faint")
        self.hint.style().unpolish(self.hint)
        self.hint.style().polish(self.hint)
        self.hint.setText(message or self.hint_text)
        self.hint.setVisible(bool(message or self.hint_text))


JSON_FILES = "JSON files (*.json);;All files (*)"


class Choice(QWidget):
    changed = Signal()

    def __init__(self, label, options, value="", hint="", parent=None):
        super().__init__(parent)
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(5)
        layout.addWidget(text_label(label, "label"))
        self.combo = Combo()
        self.combo.setAccessibleName(label)
        for key, name in options:
            self.combo.addItem(name, key)
        self.set(value)
        layout.addWidget(self.combo)
        if hint:
            layout.addWidget(text_label(hint, "faint"))
        self.combo.currentIndexChanged.connect(lambda _: self.changed.emit())

    def value(self):
        return self.combo.currentData()

    def set(self, value):
        index = self.combo.findData(value)
        if index >= 0:
            self.combo.setCurrentIndex(index)


class RowDelegate(QStyledItemDelegate):
    """Whole-row hover, rounded selection, and status pills (a tone stored in UserRole + 1)."""

    TONE = Qt.ItemDataRole.UserRole + 1

    def paint(self, painter, option, index):
        table = self.parent()
        painter.save()
        rect = QRectF(option.rect)
        selected = bool(option.state & QStyle.StateFlag.State_Selected)
        lit = selected or table.hover_row == index.row()
        # Filled without antialiasing, so neighboring cells meet without a seam.
        if lit:
            painter.fillRect(option.rect, THEME.color("accent_soft" if selected else "hover"))
        painter.fillRect(QRect(option.rect.left(), option.rect.bottom(), option.rect.width(), 1), THEME.color("line"))
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)
        x = rect.left() + THEME.px(10)
        if index.flags() & Qt.ItemFlag.ItemIsUserCheckable:
            size = THEME.px(17)
            box = QRectF(x, rect.center().y() - size / 2, size, size)
            checked = index.data(Qt.ItemDataRole.CheckStateRole) == Qt.CheckState.Checked.value or index.data(Qt.ItemDataRole.CheckStateRole) == Qt.CheckState.Checked
            painter.setPen(QPen(THEME.color("accent" if checked else "line_strong"), 1.5))
            painter.setBrush(THEME.color("accent" if checked else "field"))
            painter.drawRoundedRect(box, 5, 5)
            if checked:
                draw_icon(painter, "check", box.adjusted(2, 2, -2, -2), THEME.color("on_accent"))
            x += size + THEME.px(10)
        text = str(index.data() or "")
        tone = index.data(self.TONE)
        font = option.font
        font.setPixelSize(THEME.px(12 if tone else 13))
        if tone or index.column() == table.bold_column:
            font.setWeight(font.Weight.DemiBold)
        painter.setFont(font)
        metrics = painter.fontMetrics()
        available = rect.right() - x - THEME.px(8)
        if tone and text:
            text = metrics.elidedText(text, Qt.TextElideMode.ElideRight, int(available - THEME.px(18)))
            pill = QRectF(x, rect.center().y() - THEME.px(12), metrics.horizontalAdvance(text) + THEME.px(18), THEME.px(24))
            ink, soft = TONES[tone]
            painter.setPen(Qt.PenStyle.NoPen)
            painter.setBrush(THEME.color("card" if lit and tone in {"none", "ok"} else soft))
            painter.drawRoundedRect(pill, pill.height() / 2, pill.height() / 2)
            painter.setPen(THEME.color(ink))
            painter.drawText(pill, Qt.AlignmentFlag.AlignCenter, text)
        else:
            painter.setPen(THEME.color("ink" if index.column() == table.bold_column else "soft"))
            painter.drawText(QRectF(x, rect.top(), available, rect.height()), Qt.AlignmentFlag.AlignVCenter,
                             metrics.elidedText(text, Qt.TextElideMode.ElideRight, int(available)))
        painter.restore()


class Table(QTableWidget):
    def __init__(self, columns, stretch=0, bold_column=0, parent=None):
        super().__init__(0, len(columns), parent)
        self.hover_row, self.bold_column = -1, bold_column
        self.setHorizontalHeaderLabels(columns)
        self.setItemDelegate(RowDelegate(self))
        self.setMouseTracking(True)
        self.viewport().setMouseTracking(True)
        self.setShowGrid(False)
        self.verticalHeader().hide()
        self.setEditTriggers(QAbstractItemView.EditTrigger.NoEditTriggers)
        self.setSelectionBehavior(QAbstractItemView.SelectionBehavior.SelectRows)
        self.setSelectionMode(QAbstractItemView.SelectionMode.SingleSelection)
        self.setVerticalScrollMode(QAbstractItemView.ScrollMode.ScrollPerPixel)
        self.setHorizontalScrollMode(QAbstractItemView.ScrollMode.ScrollPerPixel)
        header = self.horizontalHeader()
        header.setHighlightSections(False)
        header.setDefaultAlignment(Qt.AlignmentFlag.AlignLeft | Qt.AlignmentFlag.AlignVCenter)
        header.setMinimumSectionSize(60)
        header.setSectionResizeMode(QHeaderView.ResizeMode.Interactive)
        self.stretch = stretch
        self.widths = [150] * len(columns)
        THEME.changed.connect(self._metrics)
        self._metrics()

    def set_widths(self, *widths):
        self.widths = list(widths)
        self._metrics()

    def _metrics(self):
        self.verticalHeader().setDefaultSectionSize(THEME.px(48))
        for row in range(self.rowCount()):
            self.setRowHeight(row, THEME.px(48))
        for column, width in enumerate(self.widths):
            self.setColumnWidth(column, THEME.px(width))
        self._stretch()

    def _stretch(self):
        """Give spare width to one column, but never shrink it below its readable width."""
        others = sum(self.columnWidth(column) for column in range(self.columnCount()) if column != self.stretch)
        self.setColumnWidth(self.stretch, max(THEME.px(self.widths[self.stretch]), self.viewport().width() - others))

    def resizeEvent(self, event):
        super().resizeEvent(event)
        self._stretch()

    def mouseMoveEvent(self, event):
        self._hover(self.rowAt(round(event.position().y())))
        super().mouseMoveEvent(event)

    def leaveEvent(self, event):
        self._hover(-1)
        super().leaveEvent(event)

    def _hover(self, row):
        if row != self.hover_row:
            self.hover_row = row
            self.viewport().update()

    def fill(self, rows):
        """rows: (data, [cell, …]); a cell is text, (text, tone), or {'text', 'checked'}."""
        selected = self.selected()
        self.blockSignals(True)
        self.setRowCount(len(rows))
        for number, (data, cells) in enumerate(rows):
            self.setRowHeight(number, THEME.px(48))
            for column, cell in enumerate(cells):
                tone, checked = None, None
                if isinstance(cell, tuple):
                    cell, tone = cell
                elif isinstance(cell, dict):
                    cell, checked = cell["text"], cell["checked"]
                item = QTableWidgetItem(cell)
                item.setToolTip(cell)
                item.setData(Qt.ItemDataRole.UserRole, data)
                if tone:
                    item.setData(RowDelegate.TONE, tone)
                if checked is not None:
                    item.setFlags(item.flags() | Qt.ItemFlag.ItemIsUserCheckable)
                    item.setCheckState(Qt.CheckState.Checked if checked else Qt.CheckState.Unchecked)
                else:
                    item.setFlags(item.flags() & ~Qt.ItemFlag.ItemIsUserCheckable)
                self.setItem(number, column, item)
            if data is not None and data == selected:
                self.selectRow(number)
        self.blockSignals(False)
        self.itemSelectionChanged.emit()

    def selected(self):
        rows = self.selectionModel().selectedRows() if self.selectionModel() else []
        return self.item(rows[0].row(), 0).data(Qt.ItemDataRole.UserRole) if rows else None

    def checked(self):
        return [self.item(row, 0).data(Qt.ItemDataRole.UserRole) for row in range(self.rowCount())
                if self.item(row, 0).checkState() == Qt.CheckState.Checked]


class Pages(QStackedWidget):
    """Fade a page in when it is shown."""

    def show_page(self, widget):
        if self.currentWidget() is widget:
            return
        self.setCurrentWidget(widget)
        if not THEME.ms(180):
            return
        effect = QGraphicsOpacityEffect(widget)
        widget.setGraphicsEffect(effect)
        animation = QPropertyAnimation(effect, b"opacity", widget)
        animation.setDuration(180)
        animation.setStartValue(0.0)
        animation.setEndValue(1.0)
        animation.setEasingCurve(QEasingCurve.Type.OutCubic)
        # Remove the effect afterwards; it would otherwise slow every repaint.
        animation.finished.connect(lambda: widget.setGraphicsEffect(None) if widget.graphicsEffect() is effect else None)
        animation.start(QAbstractAnimation.DeletionPolicy.DeleteWhenStopped)


class FlowLayout(QLayout):
    """Wrap a row of buttons onto more rows in narrow windows."""

    def __init__(self, parent=None, spacing=8):
        super().__init__(parent)
        self.items = []
        self.gap = spacing
        self.setContentsMargins(0, 0, 0, 0)

    def addItem(self, item):
        self.items.append(item)

    def count(self):
        return len(self.items)

    def itemAt(self, index):
        return self.items[index] if 0 <= index < len(self.items) else None

    def takeAt(self, index):
        return self.items.pop(index) if 0 <= index < len(self.items) else None

    def expandingDirections(self):
        return Qt.Orientation(0)

    def hasHeightForWidth(self):
        return True

    def heightForWidth(self, width):
        return self._arrange(QRect(0, 0, width, 0), False)

    def setGeometry(self, rect):
        super().setGeometry(rect)
        self._arrange(rect, True)

    def sizeHint(self):
        return self.minimumSize()

    def minimumSize(self):
        size = QSize()
        for item in self.items:
            size = size.expandedTo(item.minimumSize())
        return size

    def _arrange(self, rect, apply):
        x, y, height = rect.x(), rect.y(), 0
        for item in self.items:
            if item.widget() and item.widget().isHidden():
                continue
            size = item.sizeHint()
            if x > rect.x() and x + size.width() > rect.right() + 1:
                x, y, height = rect.x(), y + height + self.gap, 0
            if apply:
                item.setGeometry(QRect(QPoint(x, y), size))
            x += size.width() + self.gap
            height = max(height, size.height())
        return y + height - rect.y()


def flow(*widgets) -> QWidget:
    holder = QWidget()
    layout = FlowLayout(holder)
    for widget in widgets:
        layout.addWidget(widget)
    policy = holder.sizePolicy()
    policy.setHeightForWidth(True)
    policy.setHorizontalPolicy(QSizePolicy.Policy.Expanding)
    holder.setSizePolicy(policy)
    return holder


class ScrollPage(QScrollArea):
    """A page with a title, optional actions, and a scrolling column."""

    def __init__(self, title, subtitle, *actions):
        super().__init__()
        self.setObjectName("Page")
        self.setWidgetResizable(True)
        self.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        body = QWidget()
        body.setObjectName("PageBody")
        self.setWidget(body)
        self.column = QVBoxLayout(body)
        self.column.setContentsMargins(28, 26, 28, 28)
        self.column.setSpacing(16)
        self.column.addWidget(text_label(title, "title"))
        self.subtitle = text_label(subtitle, "soft")
        self.column.addWidget(self.subtitle)
        if actions:
            self.column.addWidget(flow(*actions))


def card(title="", text="") -> Card:
    result = Card()
    if title:
        result.body.addWidget(text_label(title, "heading"))
    if text:
        result.body.addWidget(text_label(text, "soft"))
    return result
