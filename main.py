"""Convenience launcher. The app itself lives entirely in src/edash_provision."""

from pathlib import Path
import runpy

if __name__ == "__main__":
    runpy.run_path(str(Path(__file__).resolve().parent / "src" / "edash_provision"), run_name="__main__")
