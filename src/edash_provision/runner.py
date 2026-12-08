"""Orchestrate independent database and rules/index deployment steps."""

from threading import Event
from typing import Callable

from .deployment import check_access, deploy, require_access
from .firestore import FirestoreClient, authorized_session, provision_documents
from .google_api import check_cancel
from .models import Cancelled, Plan, ProvisionError


def run_plan(plan: Plan, *, dry_run: bool, log: Callable[[str], None] = print, cancel: Event | None = None) -> dict:
    cancel = cancel or Event()
    log(plan.summary())
    check_cancel(cancel)
    if dry_run:
        if plan.targets:
            log("Planned deployment targets: " + ", ".join(plan.targets))
        log("DRY RUN COMPLETE — offline validation only. No authentication, network requests, Firestore writes, or deployments. Existing-document counts and IAM access are not checked.")
        return {}
    session = authorized_session(plan.options.project, plan.options.service_account)
    try:
        log("Checking this service account's permissions…")
        require_access(check_access(plan.options.project, session, cancel, plan.areas), log)
        result = {}
        prefix = ""
        if plan.documents:
            client = FirestoreClient(plan.options.project, session, cancel)
            log("Checking the selected project's (default) Firestore Native database…")
            client.preflight()
            created, skipped = provision_documents(plan, client, log)
            result.update(created=created, skipped=skipped)
            prefix = f"Database step completed ({created} saved, {skipped} preserved). "
        if plan.targets:
            try:
                check_cancel(cancel)
                result.update(deploy(plan, session, cancel, log))
            except Cancelled as exc:
                raise Cancelled(f"{prefix}{exc}") from exc
            except ProvisionError as exc:
                raise ProvisionError(f"{prefix}Deployment failed: {exc}{' Database changes are retained.' if prefix else ''}") from exc
        log("DONE — selected steps completed.")
        return result
    finally:
        session.close()
