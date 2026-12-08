"""Rules, indexes, and permission checks against a scripted Google API. No network."""

import json
from pathlib import Path
import sys
import tempfile
from threading import Event
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from edash_provision.cli import main
from edash_provision.deployment import IndexClient, RulesClient, check_access, index_key, require_access, rules_fingerprint
from edash_provision.models import ASSETS, Cancelled, Options, ProvisionError
from edash_provision.runner import run_plan
from edash_provision.validation import prepare_plan, read_indexes

PROJECT = "sample-tenant"
RELEASE = f"/projects/{PROJECT}/releases/cloud.firestore"
RULES = (ASSETS / "firestore.rules").read_text(encoding="utf-8")


class Google:
    """Answers requests from {(method, url suffix): [(status, body), …]} and records them."""

    def __init__(self, routes):
        self.routes = {key: list(value) for key, value in routes.items()}
        self.calls = []
        self.closed = False

    def request(self, method, url, json=None, timeout=None, max_allowed_time=None, params=None):
        self.calls.append((method, url, json))
        for (verb, suffix), replies in self.routes.items():
            if verb == method and url.endswith(suffix):
                status, body = replies.pop(0) if len(replies) > 1 else replies[0]
                return Mock(ok=status < 400, status_code=status, json=Mock(return_value=body))
        raise AssertionError(f"Unexpected request: {method} {url}")

    def close(self):
        self.closed = True

    def sent(self, method):
        return [(url, body) for verb, url, body in self.calls if verb == method]


def error(status, message="", reason=""):
    return status, {"error": {"code": status, "message": message}}


def ruleset(name="new"):
    return {"name": f"projects/{PROJECT}/rulesets/{name}"}


def release(name):
    return 200, {"name": RELEASE[1:], "rulesetName": f"projects/{PROJECT}/rulesets/{name}"}


class RulesTests(unittest.TestCase):
    def deploy(self, google, text=RULES):
        log = []
        result = RulesClient(PROJECT, google, Event()).deploy(text, log.append)
        return result, "\n".join(log)

    def test_first_publication_creates_the_release(self):
        google = Google({("GET", RELEASE): [error(404), release("new")], ("POST", "/rulesets"): [(200, ruleset())], ("POST", "/releases"): [(200, {})]})
        result, _ = self.deploy(google)
        self.assertEqual(result, "published")
        self.assertEqual(google.sent("PATCH"), [])
        upload, created = google.sent("POST")
        self.assertIn("match /schoolYears/{yearId}", upload[1]["source"]["files"][0]["content"])
        self.assertNotIn("\r", upload[1]["source"]["files"][0]["content"])
        self.assertEqual(created[1], {"name": RELEASE[1:], "rulesetName": ruleset()["name"]})

    def test_update_replaces_the_release_and_names_the_previous_ruleset(self):
        google = Google({("GET", RELEASE): [release("old"), release("new")], ("GET", "/rulesets/old"): [(200, {"source": {"files": [{"content": "old rules"}]}})],
                         ("POST", "/rulesets"): [(200, ruleset())], ("PATCH", RELEASE): [(200, {})]})
        result, log = self.deploy(google)
        self.assertEqual(result, "published")
        self.assertEqual(google.sent("PATCH")[0][1]["release"]["rulesetName"], ruleset()["name"])
        self.assertIn("rollback: old", log)

    def test_identical_rules_are_not_published_again_even_with_other_line_endings(self):
        google = Google({("GET", RELEASE): [release("same")], ("GET", "/rulesets/same"): [(200, {"source": {"files": [{"content": RULES.replace("\n", "\r\n") + "\r\n"}]}})]})
        result, log = self.deploy(google)
        self.assertEqual(result, "unchanged")
        self.assertIn("up to date", log)
        self.assertEqual(google.sent("POST") + google.sent("PATCH"), [])
        self.assertEqual(rules_fingerprint("a\r\nb\n\n"), rules_fingerprint("a\nb"))

    def test_rules_that_do_not_compile_never_change_the_release(self):
        google = Google({("GET", RELEASE): [error(404)], ("POST", "/rulesets"): [error(400, "Line 3: mismatched input")]})
        with self.assertRaisesRegex(ProvisionError, "not changed.*Line 3: mismatched input"):
            self.deploy(google)
        self.assertEqual(len(google.sent("POST")), 1)

    def test_release_created_meanwhile_is_updated(self):
        google = Google({("GET", RELEASE): [error(404), release("new")], ("POST", "/rulesets"): [(200, ruleset())],
                         ("POST", "/releases"): [error(409)], ("PATCH", RELEASE): [(200, {})]})
        self.assertEqual(self.deploy(google)[0], "published")

    def test_unconfirmed_release_is_reported(self):
        google = Google({("GET", RELEASE): [error(404), release("other")], ("POST", "/rulesets"): [(200, ruleset())], ("POST", "/releases"): [(200, {})]})
        with self.assertRaisesRegex(ProvisionError, "could not be confirmed"):
            self.deploy(google)

    def test_permission_error_names_the_role_without_google_text(self):
        google = Google({("GET", RELEASE): [error(403, "secret-detail")]})
        with self.assertRaisesRegex(ProvisionError, "Firebase Rules Admin") as caught:
            self.deploy(google)
        self.assertNotIn("secret-detail", str(caught.exception))

    def test_matches_reports_current_outdated_and_unpublished(self):
        def matches(google):
            return RulesClient(PROJECT, google, Event()).matches(RULES)
        source = lambda text: {("GET", RELEASE): [release("x")], ("GET", "/rulesets/x"): [(200, {"source": {"files": [{"content": text}]}})]}
        self.assertIs(matches(Google(source(RULES))), True)
        self.assertIs(matches(Google(source("other"))), False)
        self.assertIsNone(matches(Google({("GET", RELEASE): [error(404)]})))

    def test_cancellation_before_publishing_leaves_the_release_alone(self):
        cancel = Event()
        google = Google({("GET", RELEASE): [error(404)], ("POST", "/rulesets"): [(200, ruleset())]})
        original = google.request

        def request(method, url, **options):
            reply = original(method, url, **options)
            if method == "POST":
                cancel.set()
            return reply

        google.request = request
        with self.assertRaises(Cancelled):
            RulesClient(PROJECT, google, cancel).deploy(RULES, lambda _: None)
        self.assertEqual(len(google.sent("POST")), 1)


class IndexTests(unittest.TestCase):
    SPEC = read_indexes(ASSETS / "firebase.index.json")
    BASE = f"projects/{PROJECT}/databases/(default)/collectionGroups"

    def existing(self, *fields, group="learners", state="READY"):
        return {"name": f"{self.BASE}/{group}/indexes/abc", "queryScope": "COLLECTION", "state": state,
                "fields": [{"fieldPath": name, "order": "ASCENDING"} for name in (*fields, "__name__")]}

    def deploy(self, google):
        log = []
        return IndexClient(PROJECT, google, Event()).deploy(self.SPEC, log.append), "\n".join(log)

    def test_existing_index_is_skipped_and_nothing_is_deleted(self):
        google = Google({("GET", "/collectionGroups/-/indexes"): [(200, {"indexes": [self.existing("gradeLevel", "section"), self.existing("other", "field")]})]})
        counts, log = self.deploy(google)
        self.assertEqual(counts, (0, 1))
        self.assertIn("Already exists", log)
        self.assertEqual({method for method, *_ in google.calls}, {"GET"})

    def test_missing_index_is_created(self):
        google = Google({("GET", "/collectionGroups/-/indexes"): [(200, {"indexes": [self.existing("section", "gradeLevel")]})],
                         ("POST", "/collectionGroups/learners/indexes"): [(200, {"name": "operation"})]})
        self.assertEqual(self.deploy(google)[0], (1, 0))
        self.assertEqual(google.sent("POST")[0][1], {"queryScope": "COLLECTION", "fields": self.SPEC["indexes"][0]["fields"]})

    def test_conflict_counts_as_existing_and_repair_state_is_reported(self):
        google = Google({("GET", "/collectionGroups/-/indexes"): [(200, {})], ("POST", "/indexes"): [error(409)]})
        self.assertEqual(self.deploy(google)[0], (0, 1))
        google = Google({("GET", "/collectionGroups/-/indexes"): [(200, {"indexes": [self.existing("gradeLevel", "section", state="NEEDS_REPAIR")]})]})
        self.assertIn("needs repair", self.deploy(google)[1])

    def test_all_pages_are_read_before_creating(self):
        google = Google({("GET", "/collectionGroups/-/indexes"): [(200, {"indexes": [], "nextPageToken": "t"}), (200, {"indexes": [self.existing("gradeLevel", "section")]})]})
        self.assertEqual(self.deploy(google)[0], (0, 1))

    def test_explicit_descending_name_field_is_a_different_index(self):
        plain = self.existing("gradeLevel", "section")
        other = json.loads(json.dumps(plain))
        other["fields"][-1]["order"] = "DESCENDING"
        self.assertNotEqual(index_key("learners", plain), index_key("learners", other))

    def test_invalid_index_files_are_rejected_offline(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "indexes.json"
            for value in ({}, {"indexes": [{}]}, {"indexes": [{"collectionGroup": "a/b", "fields": [{"fieldPath": "x", "order": "ASCENDING"}]}]},
                          {"indexes": [{"collectionGroup": "a", "fields": [{"fieldPath": "x"}]}]}, {"indexes": [], "fieldOverrides": [{"x": 1}]}):
                path.write_text(json.dumps(value), encoding="utf-8")
                with self.subTest(value=value), self.assertRaises(ProvisionError):
                    read_indexes(path)


class AccessTests(unittest.TestCase):
    def check(self, google, areas=("documents", "rules", "indexes")):
        return check_access(PROJECT, google, Event(), areas)

    def test_default_admin_key_reports_the_missing_roles(self):
        granted = ["datastore.databases.getMetadata", "datastore.entities.get", "datastore.entities.create", "datastore.entities.update",
                   "firebaserules.releases.get", "firebaserules.releases.update", "firebaserules.rulesets.create", "firebaserules.rulesets.get"]
        report = self.check(Google({("POST", ":testIamPermissions"): [(200, {"permissions": granted})], ("GET", RELEASE): [error(404)]}))
        text = "\n".join(report.problems())
        self.assertIn("Firebase Rules Admin", text)
        self.assertIn("firebaserules.releases.create", text)
        self.assertIn("Cloud Datastore Index Admin", text)
        self.assertNotIn("Cloud Datastore User", text)
        with self.assertRaisesRegex(ProvisionError, "nothing was changed"):
            require_access(report, lambda _: None)

    def test_first_release_permission_is_not_required_once_rules_exist(self):
        granted = [f"firebaserules.{name}" for name in ("releases.get", "releases.update", "rulesets.create", "rulesets.get")]
        report = self.check(Google({("POST", ":testIamPermissions"): [(200, {"permissions": granted})], ("GET", RELEASE): [release("old")]}), ("rules",))
        self.assertEqual(report.problems(), [])
        self.assertIn("not needed", report.note)

    def test_disabled_permission_api_falls_back_to_harmless_reads(self):
        google = Google({("POST", ":testIamPermissions"): [error(403, "SERVICE_DISABLED")], ("GET", RELEASE): [release("old")], ("GET", "/indexes"): [error(403)]})
        report = self.check(google)
        self.assertFalse(report.verified)
        self.assertEqual(report.missing, ("datastore.indexes.list",))
        self.assertEqual([url for url, _ in google.sent("POST") if "testIamPermissions" not in url], [])

    def test_revoked_key_is_reported(self):
        with self.assertRaisesRegex(ProvisionError, "rejected"):
            self.check(Google({("POST", ":testIamPermissions"): [error(401)]}))


class PlanTests(unittest.TestCase):
    def options(self, **changes):
        return Options(**{"mode": "deploy", "project": PROJECT, "kind": "tenant", "deploy_rules": True, **changes})

    def test_deploy_only_writes_no_documents(self):
        plan = prepare_plan(self.options(deploy_indexes=True))
        self.assertEqual((plan.documents, plan.areas), ((), ("rules", "indexes")))
        with patch("edash_provision.runner.authorized_session") as session, patch("edash_provision.runner.check_access") as access, \
                patch("edash_provision.runner.require_access"), patch("edash_provision.runner.deploy", return_value={"rules": "published"}), \
                patch("edash_provision.runner.FirestoreClient") as client:
            self.assertEqual(run_plan(plan, dry_run=False, log=lambda _: None), {"rules": "published"})
        client.assert_not_called()
        self.assertEqual(access.call_args.args[3], ("rules", "indexes"))
        session.return_value.close.assert_called_once()

    def test_wrong_kind_of_rules_is_refused(self):
        for kind, name in (("registry", "firestore.rules"), ("tenant", "school-registry.rules")):
            with self.subTest(kind=kind), self.assertRaisesRegex(ProvisionError, "could block access"):
                prepare_plan(self.options(kind=kind, rules_file=ASSETS / name))
        with self.assertRaisesRegex(ProvisionError, "not a Firestore rules file"):
            prepare_plan(self.options(rules_file=ASSETS / "firebase.index.json"))

    def test_registry_indexes_and_empty_deployments_are_refused(self):
        for changes in ({"kind": "registry", "deploy_indexes": True}, {"deploy_rules": False}, {"kind": ""}):
            with self.subTest(changes=changes), self.assertRaises(ProvisionError):
                prepare_plan(self.options(**changes))

    def test_live_command_line_deploy_needs_confirmation(self):
        with patch("edash_provision.cli.prepare_plan") as prepare, patch("sys.stderr"):
            self.assertEqual(main(["deploy", "--project", PROJECT, "--kind", "tenant", "--deploy-rules", "--apply"]), 1)
        prepare.assert_not_called()


if __name__ == "__main__":
    unittest.main()
