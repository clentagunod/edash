"""Shared immutable inputs and provisioning plans."""

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

ASSETS = Path(__file__).resolve().parent / "assets"


class ProvisionError(Exception):
    """An operator-readable error that contains no credential material."""


class Cancelled(ProvisionError):
    """Cooperative cancellation; completed remote operations are not undone."""


@dataclass(frozen=True)
class Options:
    mode: Literal["register", "tenant", "deploy"]
    project: str
    source: Path | None = None
    service_account: Path | None = None
    school_year: str = "2026-2027"
    deploy_rules: bool = False
    deploy_indexes: bool = False
    admin_uid: str = ""
    admin_email: str = ""
    admin_name: str = "School Administrator"
    kind: Literal["", "registry", "tenant"] = ""  # Deploy-only mode must name its target.
    rules_file: Path | None = None
    indexes_file: Path | None = None

    @property
    def target_kind(self) -> str:
        return {"register": "registry", "tenant": "tenant"}.get(self.mode, self.kind)


@dataclass(frozen=True)
class Document:
    path: str
    data: dict[str, Any]


@dataclass(frozen=True)
class Plan:
    options: Options
    documents: tuple[Document, ...]
    source_hash: str
    rules: str | None = None
    indexes: dict[str, Any] | None = None
    collection_paths: tuple[str, ...] = ()

    @property
    def targets(self) -> tuple[str, ...]:
        return tuple(name for name, enabled in (
            ("firestore:rules", self.options.deploy_rules),
            ("firestore:indexes", self.options.deploy_indexes),
        ) if enabled)

    @property
    def areas(self) -> tuple[str, ...]:
        """Permission areas this plan needs."""
        return tuple(name for name, enabled in (
            ("documents", bool(self.documents)), ("rules", self.rules is not None), ("indexes", self.indexes is not None),
        ) if enabled)

    def summary(self) -> str:
        files = [f"  {name} file: {path or 'bundled'}" for name, path, used in (
            ("Rules", self.options.rules_file, self.rules is not None),
            ("Indexes", self.options.indexes_file, self.indexes is not None)) if used]
        if self.options.mode == "deploy":
            return "\n".join([
                f"Mode: Deploy only ({self.options.kind})",
                f"Project: {self.options.project} / (default) database",
                "Policy: Replace published rules; create missing indexes; never delete indexes",
                f"Deployment: {', '.join(self.targets)}",
                *files,
            ])
        policy = "Merge supplied fields; preserve omitted fields" if self.options.mode == "register" else "Create missing documents; preserve existing documents"
        lines = [
            f"Mode: {'Registration' if self.options.mode == 'register' else 'Tenant provision'}",
            f"Project: {self.options.project} / (default) database",
            f"Policy: {policy}",
            f"Document candidates: {len(self.documents)}",
            f"Deployment: {', '.join(self.targets) or 'None'}",
            *files,
        ]
        if self.options.mode == "tenant":
            lines.append(f"School year: {self.options.school_year} (existing current year is retained)")
        elif self.documents:
            logo = self.documents[0].data.get("logoUrl", "")
            kind = "HTTPS URL" if logo.startswith("https://") else "website path"
            lines.append(f"Logo ({kind}): {logo}")
        lines.extend(f"  {'MERGE' if self.options.mode == 'register' else 'CREATE IF MISSING'}  {doc.path}" for doc in self.documents)
        if self.collection_paths:
            lines.append(f"Logical collection paths: {len(self.collection_paths)}; no placeholder records are created.")
        return "\n".join(lines)
