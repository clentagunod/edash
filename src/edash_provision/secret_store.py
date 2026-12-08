"""Keep the registration reader secret encrypted for the current Windows user (DPAPI)."""

import base64
import ctypes
import json
import os
from pathlib import Path

from .models import ProvisionError
from .store import write_atomic

ENTROPY = b"edash-provision"


class _Blob(ctypes.Structure):
    _fields_ = [("size", ctypes.c_uint32), ("data", ctypes.POINTER(ctypes.c_char))]


def available() -> bool:
    return os.name == "nt"


def _crypt(function: str, value: bytes) -> bytes:
    from ctypes import wintypes
    call = getattr(ctypes.WinDLL("crypt32", use_last_error=True), function)
    pointer = ctypes.POINTER(_Blob)
    # (in, description, entropy, reserved, prompt, flags, out)
    call.argtypes = [pointer, ctypes.c_void_p, pointer, ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, pointer]
    call.restype = wintypes.BOOL
    free = ctypes.WinDLL("kernel32").LocalFree
    free.argtypes, free.restype = [ctypes.c_void_p], ctypes.c_void_p

    def blob(data: bytes):
        buffer = ctypes.create_string_buffer(data, len(data))
        return _Blob(len(data), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_char))), buffer

    source, _source = blob(value)
    entropy, _entropy = blob(ENTROPY)
    result = _Blob()
    if not call(ctypes.byref(source), None, ctypes.byref(entropy), None, None, 1, ctypes.byref(result)):  # 1: never prompt
        raise ProvisionError("Windows could not protect or read the saved secret. Enter it again in Settings.")
    try:
        return ctypes.string_at(result.data, result.size)
    finally:
        free(ctypes.cast(result.data, ctypes.c_void_p))


class SecretStore:
    """On systems without DPAPI, a secret lasts only until the app closes."""

    def __init__(self, folder: Path):
        self.path = Path(folder) / "secrets.json"
        self.memory: dict[str, str] = {}

    def _read(self) -> dict:
        try:
            value = json.loads(self.path.read_text(encoding="utf-8"))
            return value if isinstance(value, dict) else {}
        except (OSError, ValueError):
            return {}

    def get(self, name: str) -> str:
        if name in self.memory:
            return self.memory[name]
        saved = self._read().get(name)
        if not saved or not available():
            return ""
        try:
            self.memory[name] = _crypt("CryptUnprotectData", base64.b64decode(saved)).decode("utf-8")
        except (ProvisionError, ValueError):
            return ""  # Another user or computer; ask for it again.
        return self.memory[name]

    def set(self, name: str, value: str) -> None:
        self.memory[name] = value
        if not available():
            return
        saved = self._read()
        if value:
            saved[name] = base64.b64encode(_crypt("CryptProtectData", value.encode("utf-8"))).decode("ascii")
        else:
            saved.pop(name, None)
        try:
            write_atomic(self.path, json.dumps(saved, indent=2))
        except OSError as exc:
            raise ProvisionError("The secret could not be saved. It will be used until the app closes.") from exc
