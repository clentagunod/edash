"""Offline correctness and safety checks. No Firebase project is contacted."""

from copy import deepcopy
from dataclasses import replace
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from threading import Event
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from edash_provision.cli import command_for, main
from edash_provision.asset_reference import normalize_asset_reference
from edash_provision.codec import SERVER_TIMESTAMP, encode_document, encode_value, make_write
from edash_provision.deployment import AccessReport, OutputRedactor, redact_output
from edash_provision.firestore import FirestoreClient, provision_documents
from edash_provision.models import ASSETS, Cancelled, Options, ProvisionError
from edash_provision.runner import run_plan
from edash_provision.validation import prepare_plan, read_json, validate_registration, validate_service_account


class ProvisionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="edash-provision-test-")
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name)
        self.options = Options("tenant", "sample-tenant", ASSETS / "tenant-structure.json")

    def write(self, value, name="input.json"):
        path = self.folder / name
        path.write_text(json.dumps(value), encoding="utf-8")
        return path

    def registration(self):
        data, _ = read_json(ASSETS / "school-registration.example.json")
        data["firebaseConfig"].update(apiKey="public-web-key", messagingSenderId="123456789", appId="1:123456789:web:abc")
        return data

    def response(self, value, status=200):
        return Mock(ok=status < 400, status_code=status, json=Mock(return_value=value))

    def client(self, responses):
        session = Mock()
        session.request.side_effect = responses
        return FirestoreClient(self.options.project, session, Event()), session

    def test_default_manifest_covers_current_tenant_settings(self):
        plan = prepare_plan(self.options)
        docs = {doc.path: doc.data for doc in plan.documents}
        self.assertEqual(len(docs), 10)
        self.assertIn("schoolYears/2026-2027", docs)
        self.assertEqual(docs["settings/toggles"]["trashConfg"], "30")
        self.assertFalse(docs["settings/toggles"]["canTeacherImport"])
        self.assertFalse(docs["settings/toggles"]["canTeacherImportAttendance"])
        self.assertTrue(docs["settings/toggles"]["canTeacherEditProfiles"])
        self.assertEqual(docs["settings/cardPrintingPreferences"]["activeTemplate"], "sf9")
        self.assertEqual(docs["settings/cardPrintingPreferences"]["attendanceRows"][0], {"id": "classDays", "label": "Total Classes"})
        self.assertEqual(docs["settings/printableSignatures"]["slots"], {})
        self.assertEqual(docs["settings/printableSignatures"]["assignments"]["student-card"], [])
        self.assertEqual(docs["settings/gradeTerms/years/2026-2027"]["termCount"], 3)
        self.assertEqual(docs["settings/eduai"]["roleDefaults"]["Teacher"]["learnerNameLimit"], 0)
        self.assertFalse(any("learners/" in path or "teachers/" in path for path in docs))
        self.assertTrue(plan.collection_paths)

    def test_optional_admin_has_complete_workspace_preferences(self):
        plan = prepare_plan(replace(self.options, admin_uid="existing-admin", admin_email="admin@example.test"))
        profile = next(doc.data for doc in plan.documents if doc.path == "users/existing-admin")
        defaults, _ = read_json(ASSETS / "user-preferences.json")
        self.assertEqual(profile["teacherPrefs"], defaults)
        self.assertEqual(defaults["landingPage"], "dashboard.html")
        self.assertEqual(defaults["hiddenLearnerColumns"], [])
        self.assertTrue(defaults["photoCacheEnabled"])
        self.assertFalse(defaults["privacyMode"])
        self.assertEqual(profile["role"], "School Admin")

    def test_learner_card_schema_documents_year_scoped_defaults_without_sample_learners(self):
        structure, _ = read_json(ASSETS / "tenant-structure.json")
        learner = structure["recordSchemas"]["schoolYears/{schoolYear}/learners/{LRN}"]
        self.assertEqual(learner["teacherComments"]["default"], ["", "", ""])
        self.assertEqual(learner["attendance"]["default"], {"classDays": {}, "daysPresent": {}, "daysAbsent": {}})
        self.assertEqual(learner["documentStatus"]["default"], "")
        self.assertEqual(learner["documentStatusCustom"]["default"], "")
        self.assertEqual(learner["documentStatusDates"]["default"], {})
        self.assertEqual(learner["enrollmentStatus"]["default"], "ACTIVE")
        self.assertFalse(any("/learners/" in doc.path for doc in prepare_plan(self.options).documents))

    def test_custom_user_structure_fills_preference_defaults_without_losing_choices(self):
        source = self.write({"format": "edash-tenant-provision", "version": 1, "documents": [
            {"path": "users/teacher-1", "data": {"role": "Teacher", "teacherPrefs": {"theme": "Forest", "inspectLearner": False}}}
        ]})
        profile = prepare_plan(replace(self.options, source=source)).documents[0].data
        defaults, _ = read_json(ASSETS / "user-preferences.json")
        self.assertEqual(profile["teacherPrefs"], {**defaults, "theme": "Forest", "inspectLearner": False})

    def test_dry_run_never_authenticates(self):
        plan = prepare_plan(replace(self.options, deploy_rules=True, deploy_indexes=True))
        log = []
        with patch("edash_provision.runner.authorized_session") as auth:
            run_plan(plan, dry_run=True, log=log.append)
        auth.assert_not_called()
        self.assertIn("DRY RUN COMPLETE", log[-1])
        self.assertIsNotNone(plan.rules)

    def test_custom_structure_substitutes_year_and_retains_json_types(self):
        source = self.write({"format": "edash-tenant-provision", "version": 1, "documents": [{"path": "schoolYears/${schoolYear}/grades/grade-1", "data": {"schoolYear": "${schoolYear}", "subjects": ["english"], "enabled": True, "score": None}}]})
        plan = prepare_plan(replace(self.options, source=source, school_year="2027-2028"))
        self.assertEqual(plan.documents[0].path, "schoolYears/2027-2028/grades/grade-1")
        self.assertEqual(plan.documents[0].data["schoolYear"], "2027-2028")
        self.assertIs(plan.documents[0].data["enabled"], True)

    def test_invalid_project_and_year_fail_locally(self):
        for project in ("abc", "Wrong-project", "sample-tenant;calc", "sample/tenant", "-sample-tenant"):
            with self.subTest(project=project), self.assertRaises(ProvisionError):
                prepare_plan(replace(self.options, project=project))
        for year in ("2026-2028", "2026/2027", "year"):
            with self.subTest(year=year), self.assertRaises(ProvisionError):
                prepare_plan(replace(self.options, school_year=year))

    def test_rejects_duplicate_json_keys_and_nonfinite_numbers(self):
        path = self.folder / "bad.json"
        for raw in ('{"x":1,"x":2}', '{"x":NaN}', '{"x":Infinity}'):
            path.write_text(raw, encoding="utf-8")
            with self.subTest(raw=raw), self.assertRaises(ProvisionError):
                read_json(path)

    def test_changed_source_is_rejected_before_authentication(self):
        plan = prepare_plan(self.options)
        with self.assertRaisesRegex(ProvisionError, "changed after review"):
            prepare_plan(self.options, "0" * 64)
        self.assertEqual(len(plan.source_hash), 64)

    def test_invalid_custom_structures_and_paths_do_not_build_writes(self):
        base = {"format": "edash-tenant-provision", "version": 1, "documents": [{"path": "settings/custom", "data": {"x": 1}}]}
        mutations = [
            {**base, "version": True}, {**base, "documents": []},
            {**base, "documents": base["documents"] * 2},
            {**base, "documents": [{"path": "settings/custom", "data": {}, "delete": True}]},
            {**base, "documents": [{"path": "../bad", "data": {}}]},
            {**base, "documents": [{"path": "settings", "data": {}}]},
            {**base, "documents": [{"path": "settings//nested/doc", "data": {}}]},
            {**base, "documents": [{"path": "settings/${unknown}", "data": {}}]},
            {**base, "documents": [{"path": "settings/custom", "data": {"nested": {"private_key": "hidden"}}}]},
        ]
        for index, data in enumerate(mutations):
            with self.subTest(index=index), self.assertRaises(ProvisionError):
                prepare_plan(replace(self.options, source=self.write(data)))

    def test_registration_forces_enabled_and_uses_field_masks_for_nested_merge(self):
        data = self.registration()
        data.update(enabled=False, custom={"keep": [1, 2], "empty": {}})
        doc = validate_registration(data, "central-registry")
        self.assertEqual(doc.path, "schools/sample-elementary")
        self.assertIs(doc.data["enabled"], True)
        self.assertNotIn("id", doc.data)
        write = make_write("central-registry", doc.path, doc.data, merge=True)
        mask = write["updateMask"]["fieldPaths"]
        self.assertIn("firebaseConfig.projectId", mask)
        self.assertNotIn("firebaseConfig", mask)
        self.assertNotIn("custom.empty", mask)
        self.assertIn("custom.keep", mask)
        self.assertNotIn("currentDocument", write)
        self.assertIn({"fieldPath": "schoolHead.updatedAt", "setToServerValue": "REQUEST_TIME"}, write["updateTransforms"])

    def test_registration_school_types_and_legacy_updates(self):
        data = self.registration()
        for value, expected in (("ES", "ES"), ("JHS", "JHS"), ("JHS+SHS", "JHS_SHS"),
                                ("SHS", "SHS"), ("HS", "JHS")):
            with self.subTest(value=value):
                doc = validate_registration({**data, "schoolType": value}, "central-registry")
                self.assertEqual(doc.data["schoolType"], expected)
        for value in ("unknown", "IS", "ES_JHS", "ES+JHS+SHS", 7, {}, True):
            with self.subTest(value=value), self.assertRaises(ProvisionError):
                validate_registration({**data, "schoolType": value}, "central-registry")
        data.pop("schoolType")
        self.assertNotIn("schoolType", validate_registration(data, "central-registry").data)

    def test_registration_meaning_date_and_badges(self):
        data = self.registration()
        doc = validate_registration({**data, "projectNameMeaning": "  Electronic Data and Analytics Dashboard ",
                                     "registeredAt": "2024-06-03", "badges": ["newcomer", "verified"]}, "central-registry")
        self.assertEqual(doc.data["projectNameMeaning"], "Electronic Data and Analytics Dashboard")
        self.assertEqual(doc.data["registeredAt"], "2024-06-03")
        self.assertEqual(doc.data["badges"], ["newcomer", "verified"])
        for override in ({"projectNameMeaning": "x" * 161}, {"registeredAt": "2024-02-30"}, {"registeredAt": "06/03/2024"},
                         {"badges": "newcomer"}, {"badges": ["newcomer", "newcomer"]}, {"badges": ["Bad ID"]}):
            with self.subTest(override=override), self.assertRaises(ProvisionError):
                validate_registration({**data, **override}, "central-registry")

    def test_registration_never_defaults_the_date_on_a_merge_write(self):
        # A blind merge must not re-date an existing school as newly registered.
        self.assertNotIn("registeredAt", validate_registration(self.registration(), "central-registry").data)

    def test_registration_rejects_private_keys_placeholders_and_wrong_target(self):
        data = self.registration()
        with self.assertRaises(ProvisionError):
            validate_registration({**data, "private_key": "must-not-be-written"}, "central-registry")
        with self.assertRaises(ProvisionError):
            validate_registration(read_json(ASSETS / "school-registration.example.json")[0], "central-registry")
        with self.assertRaises(ProvisionError):
            validate_registration(data, "sample-school")
        for url in ("http://insecure.example/image.png", "//remote.example/image.png", "javascript:alert(1)"):
            with self.subTest(url=url), self.assertRaises(ProvisionError):
                validate_registration({**data, "logoUrl": url}, "central-registry")

    def test_logo_paths_and_hosted_urls_match_website_contract(self):
        fixture = Path(__file__).resolve().parents[3] / "shared/asset-reference-cases.json"
        if not fixture.is_file():
            self.skipTest("The website's shared cases are only available inside its repository.")
        cases = json.loads(fixture.read_text(encoding="utf-8"))
        data = self.registration()
        for case in cases["accepted"]:
            with self.subTest(value=case["input"]):
                self.assertEqual(normalize_asset_reference(case["input"]), case["expected"])
                doc = validate_registration({**data, "logoUrl": case["input"]}, "central-registry")
                self.assertEqual(doc.data["logoUrl"], case["expected"])
                video_doc = validate_registration({**data, "videoUrl": case["input"]}, "central-registry")
                self.assertEqual(video_doc.data["videoUrl"], case["expected"])
        for value in [*cases["rejected"], None, 7, {}, []]:
            with self.subTest(rejected=value):
                self.assertIsNone(normalize_asset_reference(value))
                with self.assertRaises(ProvisionError):
                    validate_registration({**data, "logoUrl": value}, "central-registry")
                if not isinstance(value, str) or value.strip():
                    with self.assertRaises(ProvisionError):
                        validate_registration({**data, "videoUrl": value}, "central-registry")
        for value in ("", "   "):
            self.assertEqual(validate_registration({**data, "videoUrl": value}, "central-registry").data["videoUrl"], "")

    def test_registration_plan_normalizes_logo_without_modifying_source(self):
        data = {**self.registration(), "logoUrl": "public/assets/inopawan/logo.png"}
        path = self.write(data)
        plan = prepare_plan(Options("register", "central-registry", path))
        self.assertEqual(plan.documents[0].data["logoUrl"], "/assets/inopawan/logo.png")
        self.assertIn("Logo (website path): /assets/inopawan/logo.png", plan.summary())
        self.assertEqual(json.loads(path.read_text())["logoUrl"], data["logoUrl"])

    def test_service_key_project_and_token_endpoint_are_checked_offline(self):
        key = {"type": "service_account", "project_id": "sample-tenant", "client_email": "operator@sample-tenant.iam.gserviceaccount.com", "private_key": "-----BEGIN PRIVATE KEY-----\nnot-real\n-----END PRIVATE KEY-----", "token_uri": "https://oauth2.googleapis.com/token"}
        self.assertEqual(validate_service_account(self.write(key), "sample-tenant")["project_id"], "sample-tenant")
        with self.assertRaises(ProvisionError):
            validate_service_account(self.write(key), "central-registry")
        with self.assertRaises(ProvisionError):
            validate_service_account(self.write({**key, "token_uri": "https://untrusted.example/token"}), "sample-tenant")

    def test_codec_types_timestamp_masks_and_quoted_field_names(self):
        fields, mask, transforms = encode_document({"flag": False, "count": 1, "score": 2.5, "nothing": None, "a.b": {"quoted`key": "value"}, "updatedAt": SERVER_TIMESTAMP})
        self.assertEqual(fields["flag"], {"booleanValue": False})
        self.assertEqual(fields["count"], {"integerValue": "1"})
        self.assertIn("`a.b`.`quoted\\`key`", mask)
        self.assertEqual(transforms, [{"fieldPath": "updatedAt", "setToServerValue": "REQUEST_TIME"}])
        for value in (2**64, float("inf"), [[1]], [SERVER_TIMESTAMP]):
            with self.subTest(value=value), self.assertRaises(ProvisionError):
                encode_value(value)
        for marker in ({"$serverTimestamp": 1}, {"$serverTimestamp": False}, {"$serverTimestamp": True, "extra": "value"}):
            with self.subTest(marker=marker), self.assertRaises(ProvisionError):
                encode_document({"createdAt": marker})

    def test_bundled_asset_integrity(self):
        provenance, _ = read_json(ASSETS / "provenance.json")
        for name, expected in provenance["sha256"].items():
            with self.subTest(asset=name):
                self.assertEqual(hashlib.sha256((ASSETS / name).read_bytes()).hexdigest(), expected)

    def test_google_commit_conflicts_are_not_retried_or_overwritten(self):
        client, session = self.client([self.response({}, 409)])
        with self.assertRaisesRegex(ProvisionError, "atomic document commit was rejected"):
            client.commit([make_write("sample-tenant", "settings/custom", {"enabled": True})])
        self.assertEqual(session.request.call_count, 1)

    def test_batch_reads_must_account_for_every_requested_document(self):
        prefix = "projects/sample-tenant/databases/(default)/documents/"
        client, session = self.client([self.response([{"found": {"name": prefix + "settings/custom", "fields": {}}}, {"missing": prefix + "settings/new"}])])
        result = client.existing(["settings/custom", "settings/new"])
        self.assertIsNotNone(result["settings/custom"])
        self.assertIsNone(result["settings/new"])
        self.assertEqual(session.request.call_args.kwargs["timeout"], (10, 45))
        client, _ = self.client([self.response([])])
        with self.assertRaises(ProvisionError):
            client.existing(["settings/new"])

    def test_tenant_creates_missing_only_and_preserves_existing_current_year(self):
        plan = prepare_plan(self.options)
        snapshots = {doc.path: None for doc in plan.documents}
        snapshots["settings/currentSchoolYear"] = {"fields": {"value": {"stringValue": "2025-2026"}}}
        snapshots["settings/toggles"] = {"fields": {"canParentAccess": {"booleanValue": False}}}
        client = Mock(cancel=Event())
        client.existing.return_value = snapshots
        original = deepcopy(plan.documents[0].data)
        created, skipped = provision_documents(plan, client, lambda _: None)
        self.assertEqual((created, skipped), (8, 2))
        writes = client.commit.call_args.args[0]
        names = [write["update"]["name"] for write in writes]
        self.assertFalse(any(name.endswith("settings/toggles") for name in names))
        self.assertTrue(all(write["currentDocument"] == {"exists": False} for write in writes))
        year = next(write for write in writes if write["update"]["name"].endswith("schoolYears/2026-2027"))
        self.assertEqual(year["update"]["fields"]["isCurrent"], {"booleanValue": False})
        stats = next(write for write in writes if write["update"]["name"].endswith("publicStats/summary"))
        self.assertEqual(stats["update"]["fields"]["schoolYear"], {"stringValue": "2025-2026"})
        self.assertEqual(plan.documents[0].data, original)

    def test_rerun_with_all_existing_documents_makes_no_remote_writes(self):
        plan = prepare_plan(self.options)
        client, session = self.client([])
        client.existing = Mock(return_value={doc.path: {"fields": {}} for doc in plan.documents})
        self.assertEqual(provision_documents(plan, client, lambda _: None), (0, 10))
        session.request.assert_not_called()

    def test_permission_error_does_not_commit_or_expose_response_content(self):
        response = self.response({"error": "private_key: hidden-secret"}, 403)
        client, session = self.client([response])
        with self.assertRaisesRegex(ProvisionError, "Permission denied") as error:
            client.preflight()
        self.assertNotIn("hidden-secret", str(error.exception))
        self.assertEqual(session.request.call_count, 1)

    def test_cancellation_stops_before_commit(self):
        plan = prepare_plan(self.options)
        client = Mock(cancel=Event())
        client.cancel.set()
        client.existing.return_value = {doc.path: None for doc in plan.documents}
        with self.assertRaises(Cancelled):
            provision_documents(plan, client, lambda _: None)
        client.commit.assert_not_called()

    def test_missing_permissions_stop_before_any_database_write(self):
        plan = prepare_plan(replace(self.options, deploy_rules=True))
        with patch("edash_provision.runner.authorized_session"), patch("edash_provision.runner.check_access", return_value=AccessReport(True, ("firebaserules.releases.create",))), \
                patch("edash_provision.runner.provision_documents") as provision, patch("edash_provision.runner.deploy") as deploy:
            with self.assertRaisesRegex(ProvisionError, r"nothing was changed[\s\S]*Firebase Rules Admin.*roles/firebaserules.admin.*firebaserules.releases.create"):
                run_plan(plan, dry_run=False, log=lambda _: None)
        provision.assert_not_called()
        deploy.assert_not_called()

    def test_deployment_failure_reports_database_step_was_completed(self):
        plan = prepare_plan(replace(self.options, deploy_rules=True))
        with patch("edash_provision.runner.authorized_session"), patch("edash_provision.runner.check_access", return_value=AccessReport(True, ())), \
                patch("edash_provision.runner.FirestoreClient"), patch("edash_provision.runner.provision_documents", return_value=(9, 0)), \
                patch("edash_provision.runner.deploy", side_effect=ProvisionError("deployment refused")):
            with self.assertRaisesRegex(ProvisionError, "Database step completed.*Database changes are retained"):
                run_plan(plan, dry_run=False, log=lambda _: None)

    def test_default_structure_is_used_unless_a_file_is_chosen(self):
        default = prepare_plan(replace(self.options, source=None))
        self.assertEqual([doc.path for doc in default.documents], [doc.path for doc in prepare_plan(self.options).documents])
        custom = self.write({"format": "edash-tenant-provision", "version": 1, "documents": [{"path": "settings/only", "data": {"x": 1}}]})
        self.assertEqual([doc.path for doc in prepare_plan(replace(self.options, source=custom)).documents], ["settings/only"])
        with self.assertRaises(ProvisionError):
            prepare_plan(Options("register", "central-registry"))

    def test_default_structure_has_no_school_type_differences(self):
        # High schools show NLPA, but every school keeps the dropouts collection.
        text = (ASSETS / "tenant-structure.json").read_text(encoding="utf-8")
        self.assertNotIn("nlpa", text.lower())
        self.assertIn("schoolYears/{schoolYear}/dropouts/{LRN}", text)

    def test_optional_admin_profile_does_not_create_fake_auth_accounts(self):
        plan = prepare_plan(replace(self.options, admin_uid="existing-auth-uid", admin_email="admin@example.edu"))
        doc = plan.documents[-1]
        self.assertEqual(doc.path, "users/existing-auth-uid")
        self.assertEqual(doc.data["role"], "School Admin")
        self.assertNotIn("password", doc.data)
        with self.assertRaises(ProvisionError):
            prepare_plan(replace(self.options, admin_uid="existing-auth-uid"))

    def test_commands_keep_arguments_separate_and_live_requires_confirmation(self):
        options = replace(self.options, source=self.folder / "input & file.json", service_account=self.folder / "key.json")
        command = command_for(options, dry_run=False, entry=Path("main.py"))
        self.assertIn(str(options.source), command)
        self.assertIn("--apply", command)
        self.assertIn("--confirm-project", command)
        with patch("edash_provision.cli.prepare_plan") as prepare, patch("sys.stderr", new=io.StringIO()):
            self.assertEqual(main(["tenant", "--project", "sample-tenant", "--apply"]), 1)
            prepare.assert_not_called()

    def test_redaction_removes_tokens_and_key_material(self):
        self.assertNotIn("secret-value", redact_output("Bearer secret-value"))
        self.assertEqual(redact_output('"private_key": "secret-value"'), "[Credential-related output hidden]")
        self.assertEqual(redact_output("\x1b[31mDeploying rules\x1b[0m"), "Deploying rules")

    def test_multiline_private_key_output_is_hidden_until_end_marker(self):
        redactor = OutputRedactor()
        self.assertIn("hidden", redactor.line("-----BEGIN PRIVATE KEY-----"))
        self.assertIn("hidden", redactor.line("secret-base64-body"))
        self.assertIn("hidden", redactor.line("-----END PRIVATE KEY-----"))
        self.assertEqual(redactor.line("Deployment complete"), "Deployment complete")

    def test_folder_runs_alone_after_being_moved_and_renamed(self):
        package = Path(__file__).resolve().parents[1]
        moved = self.folder / "My Provision App"
        shutil.copytree(package, moved, ignore=shutil.ignore_patterns("__pycache__", "tests", "data"))
        environment = {key: value for key, value in os.environ.items() if key not in {"PYTHONPATH", "GOOGLE_APPLICATION_CREDENTIALS"}}
        commands = [[sys.executable, str(moved)]]
        if os.name == "nt":
            commands.append([os.environ.get("COMSPEC", "cmd.exe"), "/d", "/c", str(moved / "run.bat")])
        for command in commands:
            with self.subTest(command=command[-1]):
                result = subprocess.run([*command, "tenant", "--project", "sample-tenant", "--deploy-rules", "--deploy-indexes", "--dry-run"], cwd=self.folder,
                                        env=environment, text=True, encoding="utf-8", capture_output=True, timeout=60)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertIn("Document candidates: 10", result.stdout)
                self.assertIn("DRY RUN COMPLETE", result.stdout)


if __name__ == "__main__":
    unittest.main()
