"""Start the app from this folder alone, whatever the folder is called or wherever it is.

    python path/to/folder              open the desktop app
    python path/to/folder tenant …     command line
"""

import importlib.util
from pathlib import Path
import sys

FOLDER = Path(__file__).resolve().parent
NAME = "edash_provision"


def load_package() -> None:
    """Register this folder as `edash_provision`, even after it was renamed."""
    if NAME in sys.modules:
        return
    # Running a folder puts it on sys.path, where modules such as codec.py could shadow others.
    sys.path[:] = [entry for entry in sys.path if not entry or Path(entry).resolve() != FOLDER]
    spec = importlib.util.spec_from_file_location(NAME, FOLDER / "__init__.py", submodule_search_locations=[str(FOLDER)])
    module = importlib.util.module_from_spec(spec)
    sys.modules[NAME] = module
    spec.loader.exec_module(module)


def main() -> int:
    load_package()
    if sys.argv[1:]:
        from edash_provision.cli import main as command_main
        return command_main()
    try:
        from edash_provision.ui.app import launch
    except ModuleNotFoundError as exc:
        if (exc.name or "").split(".")[0] not in {"PySide6", "shiboken6"}:
            raise
        message = f"The desktop interface needs PySide6. Install it once with:\n\n\"{sys.executable}\" -m pip install -r \"{FOLDER / 'requirements.lock.txt'}\""
        if sys.platform == "win32":
            import ctypes
            ctypes.windll.user32.MessageBoxW(None, message, "Edash Provision", 0x10)
        else:
            print(message, file=sys.stderr)
        return 1
    return launch()


if __name__ == "__main__":
    raise SystemExit(main())
