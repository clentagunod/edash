"""Command-line interface; defaults to an offline dry run."""

import argparse
import importlib.util
import os
from pathlib import Path
import sys
from threading import Event

from .deployment import AccessReport, check_access
from .firestore import authorized_session
from .models import Cancelled, Options, ProvisionError
from .runner import run_plan
from .validation import prepare_plan, validate_project


def arguments(argv=None):
    parser = argparse.ArgumentParser(prog="edash-provision", description="Edash Provision — school registration, tenant setup, and rules/index deployment")
    sub = parser.add_subparsers(dest="mode", required=True)
    sub.add_parser("doctor", help="Show local dependencies; no network calls")
    check = sub.add_parser("check", help="Report missing service-account roles; read-only")
    check.add_argument("--project", required=True)
    check.add_argument("--service-account", type=Path)
    check.add_argument("--kind", choices=("tenant", "registry"), default="tenant")
    helps = {"register": "Register a school in the central project", "tenant": "Create missing tenant structure documents",
             "deploy": "Deploy rules and/or indexes without writing documents"}
    for mode, text in helps.items():
        child = sub.add_parser(mode, help=text)
        child.add_argument("--project", required=True, help="Explicit target Firebase project ID")
        child.add_argument("--service-account", type=Path, help="Selected project's service-account JSON; otherwise ADC")
        child.add_argument("--deploy-rules", action="store_true")
        child.add_argument("--rules-file", type=Path, help="Use this rules file instead of the bundled copy")
        if mode == "deploy":
            child.add_argument("--kind", choices=("tenant", "registry"), required=True)
        if mode == "register":
            child.add_argument("--registration", type=Path, required=True)
        else:
            child.add_argument("--deploy-indexes", action="store_true")
            child.add_argument("--indexes-file", type=Path, help="Use this index file instead of the bundled copy")
        if mode == "tenant":
            child.add_argument("--structure", type=Path, help="Custom structure JSON (default: the shared structure for all school types)")
            child.add_argument("--school-year", default="2026-2027")
            child.add_argument("--admin-uid", default="", help="Optional existing Firebase Authentication UID (no Auth account is created)")
            child.add_argument("--admin-email", default="")
            child.add_argument("--admin-name", default="School Administrator")
        group = child.add_mutually_exclusive_group()
        group.add_argument("--dry-run", action="store_true", help="Offline validation only (default)")
        group.add_argument("--apply", action="store_true", help="Write to the selected project; requires --confirm-project")
        child.add_argument("--confirm-project", default="")
        child.add_argument("--input-sha256", default="", help=argparse.SUPPRESS)
    return parser.parse_args(argv)


def doctor(log=print):
    log(f"Python: {sys.version.split()[0]} | environment: {Path(sys.prefix).name}")
    for module, label in (("PySide6", "PySide6 (desktop interface)"), ("google.auth", "google-auth"), ("requests", "requests")):
        try:
            found = importlib.util.find_spec(module) is not None
        except ModuleNotFoundError:
            found = False
        log(f"{label}: {'available' if found else 'missing'}")


def print_access(report: AccessReport, log=print) -> int:
    if report.note:
        log(report.note)
    for problem in report.problems():
        log("MISSING  " + problem)
    if not report.problems():
        log("All checked permissions are available.")
    return 1 if report.problems() else 0


def command_for(options: Options, *, dry_run: bool, entry: Path, source_hash: str = "") -> list[str]:
    command = [sys.executable, str(entry), options.mode, "--project", options.project]
    if options.source:
        command.extend(["--registration" if options.mode == "register" else "--structure", str(options.source)])
    if options.mode == "deploy":
        command.extend(["--kind", options.kind])
    if options.service_account:
        command.extend(["--service-account", str(options.service_account)])
    if options.mode == "tenant":
        command.extend(["--school-year", options.school_year])
        if options.admin_uid or options.admin_email:
            command.extend(["--admin-uid", options.admin_uid, "--admin-email", options.admin_email, "--admin-name", options.admin_name])
    for name, enabled, path in (("rules", options.deploy_rules, options.rules_file), ("indexes", options.deploy_indexes, options.indexes_file)):
        if enabled:
            command.append(f"--deploy-{name}")
            if path:
                command.extend([f"--{name}-file", str(path)])
    if dry_run:
        command.append("--dry-run")
    else:
        command.extend(["--apply", "--confirm-project", options.project])
    if source_hash:
        command.extend(["--input-sha256", source_hash])
    return command


def _path(value: Path | None) -> Path | None:
    return value.expanduser().resolve() if value else None


def main(argv=None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace", line_buffering=True)
    args = arguments(argv)
    if args.mode == "doctor":
        doctor()
        return 0
    cancel = Event()
    try:
        service = args.service_account
        if service is None and os.environ.get("GOOGLE_APPLICATION_CREDENTIALS"):
            service = Path(os.environ["GOOGLE_APPLICATION_CREDENTIALS"])
        if args.mode == "check":
            validate_project(args.project)
            session = authorized_session(args.project, _path(service))
            try:
                return print_access(check_access(args.project, session, cancel, ("documents", "rules") + (("indexes",) if args.kind == "tenant" else ())))
            finally:
                session.close()
        if args.apply and args.confirm_project != args.project:
            raise ProvisionError("Live provisioning requires --confirm-project exactly matching --project.")
        options = Options(
            mode=args.mode, project=args.project, source=_path(getattr(args, "registration", None) or getattr(args, "structure", None)),
            service_account=_path(service), school_year=getattr(args, "school_year", "2026-2027"), deploy_rules=args.deploy_rules,
            deploy_indexes=getattr(args, "deploy_indexes", False), admin_uid=getattr(args, "admin_uid", ""),
            admin_email=getattr(args, "admin_email", ""), admin_name=getattr(args, "admin_name", "School Administrator"),
            kind=getattr(args, "kind", ""), rules_file=_path(args.rules_file), indexes_file=_path(getattr(args, "indexes_file", None)),
        )
        plan = prepare_plan(options, args.input_sha256)
        run_plan(plan, dry_run=not args.apply, cancel=cancel)
        return 0
    except (Cancelled, KeyboardInterrupt) as exc:
        print(f"STOPPED: {exc or 'Interrupted; verify any in-flight remote operations.'}")
        return 130
    except ProvisionError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    except Exception:
        print("ERROR: Unexpected local failure. Verify any in-flight remote operation before retrying. No credential details were logged.", file=sys.stderr)
        return 1
