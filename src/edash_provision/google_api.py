"""Bounded, cancellable Google REST requests with operator-readable errors."""

import json
from threading import Event

from .models import Cancelled, ProvisionError


class ApiError(ProvisionError):
    """A Google response error. `detail` is only for callers that choose to show it."""

    def __init__(self, message: str, status: int, detail: str = ""):
        super().__init__(message)
        self.status = status
        self.detail = detail


def check_cancel(cancel: Event) -> None:
    if cancel.is_set():
        raise Cancelled("Cancellation requested. Completed remote operations are retained; inspect the log before retrying.")


def _error_message(response) -> str:
    """Google's message, without assuming a response shape."""
    try:
        message = response.json().get("error", {}).get("message", "")
        return message if isinstance(message, str) else ""
    except (ValueError, AttributeError, TypeError):
        return ""


def google_request(session, cancel: Event, method: str, url: str, payload=None, *, params=None, explanations: dict | None = None):
    check_cancel(cancel)
    try:
        options = {"params": params} if params else {}
        response = session.request(method, url, json=payload, timeout=(10, 45), max_allowed_time=80, **options)
    except Exception as exc:
        # Authentication/network exceptions may contain sensitive request details.
        raise ProvisionError("Google request failed or timed out. Check connectivity and credentials. If a change was in flight, verify the project before retrying; it may have completed.") from exc
    if not response.ok:
        code = response.status_code
        text = (explanations or {}).get(code, "Google service error. A change may have completed; verify remote state before retrying.")
        raise ApiError(f"HTTP {code}: {text}", code, _error_message(response))
    try:
        return response.json()
    except (ValueError, json.JSONDecodeError) as exc:
        raise ProvisionError("Google returned an unexpected response. If a change was sent, verify remote state before retrying.") from exc
