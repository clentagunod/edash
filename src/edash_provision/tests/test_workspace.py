"""Saved data, the registration inbox, and registry reading. No network."""

import json
import os
from pathlib import Path
import sys
import tempfile
from threading import Event
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from edash_provision import registry as registry_module
from edash_provision.codec import decode_fields, encode_document
from edash_provision.models import ASSETS, ProvisionError
from edash_provision.registrations import Inbox, build_registration, fetch_inbox, parse_firebase_config, school_type, suggest_id, validate_endpoint
from edash_provision.registry import fetch_web_config, list_schools, school_summary
from edash_provision.secret_store import SecretStore, available
from edash_provision.store import Store, data_directory
from edash_provision.validation import validate_registration

ENDPOINT = "https://script.google.com/macros/s/AKfy_test-1/exec"
SECRET = "reader-only-secret-that-is-at-least-32-chars"
CONFIG = {"apiKey": "public", "authDomain": "t.firebaseapp.com", "projectId": "new-tenant", "storageBucket": "t.app", "messagingSenderId": "1", "appId": "1:1:web:a"}


class Folder(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="edash-store-")
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)


class StoreTests(Folder):
    def school(self, **changes):
        return {"schoolId": "sample", "officialId": "001234", "name": "Sample", "nickname": "S", "schoolType": "JHS", "enabled": True, "projectId": "sample-tenant", **changes}

    def test_registry_and_tenants_survive_a_restart(self):
        store = Store(self.folder)
        store.set_registry("central-registry", r"C:\secure\registry.json")
        store.set_tenant("manual-tenant", name="Manual", keyPath=r"C:\secure\key.json")
        store.record("Deploy", "manual-tenant", "ok", "done")
        again = Store(self.folder)
        self.assertEqual(again.registry["projectId"], "central-registry")
        self.assertEqual(again.tenant("manual-tenant")["keyPath"], r"C:\secure\key.json")
        self.assertEqual(again.state["history"][0]["summary"], "done")

    def test_saved_files_contain_no_key_material_or_plain_secret(self):
        store = Store(self.folder)
        secrets = SecretStore(self.folder)
        secrets.set("reader", SECRET)
        store.set_tenant("manual-tenant", keyPath=r"C:\secure\key.json")
        for path in self.folder.rglob("*"):
            if path.is_file():
                text = path.read_text(encoding="utf-8")
                self.assertNotIn(SECRET, text)
                self.assertNotIn("PRIVATE KEY", text)
        if available():
            self.assertEqual(SecretStore(self.folder).get("reader"), SECRET)
        secrets.set("reader", "")
        self.assertEqual(SecretStore(self.folder).get("reader"), "")

    def test_key_material_is_refused(self):
        store = Store(self.folder)
        store.tenants["manual-tenant"] = {"name": "-----BEGIN PRIVATE KEY-----"}
        with self.assertRaises(ProvisionError):
            store.save()
        self.assertFalse(store.path.exists())

    def test_registry_sync_adds_and_refreshes_without_losing_local_settings(self):
        store = Store(self.folder)
        store.set_registry("central-registry", "")
        self.assertEqual(store.merge_registry_schools([self.school(), self.school(projectId="", schoolId="bad"), self.school(projectId="central-registry")]), (1, 0, 2))
        store.set_tenant("sample-tenant", keyPath="C:/key.json", provisionedAt="2026-01-01")
        store.set_tenant("manual-tenant", name="Manual")
        self.assertEqual(store.merge_registry_schools([self.school(name="Renamed", enabled=False)]), (0, 1, 0))
        entry = Store(self.folder).tenant("sample-tenant")
        self.assertEqual((entry["name"], entry["enabled"], entry["keyPath"], entry["provisionedAt"]), ("Renamed", False, "C:/key.json", "2026-01-01"))
        self.assertIn("manual-tenant", store.tenants)

    def test_registry_and_tenant_projects_cannot_be_mixed_up(self):
        store = Store(self.folder)
        store.set_registry("central-registry", "")
        with self.assertRaises(ProvisionError):
            store.set_tenant("central-registry")
        store.set_tenant("sample-tenant")
        with self.assertRaises(ProvisionError):
            store.set_registry("sample-tenant", "")
        self.assertEqual(store.registry["projectId"], "central-registry")

    def test_damaged_data_restores_the_backup_and_keeps_a_copy(self):
        store = Store(self.folder)
        store.set_tenant("sample-tenant")
        store.set_preference("theme", "dark")
        store.path.write_text("{broken", encoding="utf-8")
        again = Store(self.folder)
        self.assertIn("sample-tenant", again.tenants)
        self.assertTrue(again.warning)
        self.assertEqual(len(list(self.folder.glob("state.damaged-*.json"))), 1)
        again.save()
        self.assertEqual(Store(self.folder).warning, "")

    def test_wrong_types_and_invalid_projects_fall_back_to_defaults(self):
        (self.folder / "state.json").write_text(json.dumps({"version": 1, "registry": [], "tenants": {"Bad Project": {}, "good-tenant": "x"}, "history": ["x", {"at": "1"}], "preferences": {"textScale": "big"}}), encoding="utf-8")
        store = Store(self.folder)
        self.assertEqual(store.registry["projectId"], "")
        self.assertEqual(list(store.tenants), ["good-tenant"])
        self.assertEqual(store.preferences["textScale"], 100)
        self.assertEqual(len(store.state["history"]), 1)

    def test_backup_round_trip_and_rejected_import(self):
        store = Store(self.folder)
        store.set_tenant("sample-tenant")
        store.export_state(self.folder / "backup.json")
        store.remove_tenant("sample-tenant")
        store.import_state(self.folder / "backup.json")
        self.assertIn("sample-tenant", Store(self.folder).tenants)
        (self.folder / "bad.json").write_text("{}", encoding="utf-8")
        with self.assertRaises(ProvisionError):
            store.import_state(self.folder / "bad.json")
        self.assertIn("sample-tenant", Store(self.folder).tenants)

    def test_data_folder_order(self):
        with patch.dict(os.environ, {"EDASH_PROVISION_DATA": str(self.folder)}):
            self.assertEqual(data_directory(), self.folder.resolve())
        with patch.dict(os.environ, {"EDASH_PROVISION_DATA": ""}), patch("edash_provision.store.PACKAGE", self.folder):
            self.assertEqual(data_directory().name, "EdashProvision")
            (self.folder / "data").mkdir()
            self.assertEqual(data_directory(), self.folder / "data")


class InboxTests(unittest.TestCase):
    def reply(self, status=200, body=None, location=""):
        return Mock(status_code=status, content=b"{}", headers={"location": location}, json=Mock(return_value=body) if body is not None else Mock(side_effect=ValueError))

    def fetch(self, *replies):
        session = Mock()
        session.request.side_effect = replies
        return fetch_inbox(ENDPOINT, SECRET, Event(), session), session

    def test_rows_are_received_through_googles_redirect_without_resending_the_secret(self):
        body = {"ok": True, "data": {"requests": [{"schoolName": "A", "phone": "'+639", "invitationTokenHash": "h"}], "registrations": [{"name": "B"}], "truncated": True}}
        inbox, session = self.fetch(self.reply(302, location="https://script.googleusercontent.com/macros/echo?x=1"), self.reply(body=body))
        self.assertEqual(inbox, Inbox([{"schoolName": "A", "phone": "+639"}], [{"name": "B"}], True))
        first, second = session.request.call_args_list
        self.assertEqual(first.kwargs["json"], {"action": "listSchoolRegistrations", "readerSecret": SECRET})
        self.assertEqual(second.args[0], "GET")
        self.assertNotIn(SECRET, repr(second))

    def test_sign_in_redirects_and_bad_replies_are_explained(self):
        for replies in ([self.reply(302, location="https://accounts.google.com/x")], [self.reply(302, location="http://script.googleusercontent.com/x")],
                        [self.reply(500)], [self.reply()], [self.reply(body=[])], [self.reply(body={"ok": True, "data": {"requests": "x"}})]):
            with self.assertRaises(ProvisionError):
                self.fetch(*replies)

    def test_script_errors_become_instructions(self):
        for code, words in (("REGISTRATION_READER_SECRET_MISMATCH", "reader secret does not match"), ("REGISTRATION_SECRET_MISMATCH", "older version"), ("OTHER", "new version")):
            with self.subTest(code=code), self.assertRaisesRegex(ProvisionError, words):
                self.fetch(self.reply(body={"ok": False, "code": code}))

    def test_endpoint_and_secret_are_checked_before_sending(self):
        for value in ("http://script.google.com/macros/s/a/exec", "https://script.google.com/macros/s/a/dev", "https://evil.example/macros/s/a/exec", ENDPOINT + "?x=1"):
            with self.subTest(value=value), self.assertRaises(ProvisionError):
                validate_endpoint(value)
        with self.assertRaises(ProvisionError):
            fetch_inbox(ENDPOINT, "short", Event(), Mock())


class RegistrationTests(unittest.TestCase):
    def record(self, kind="JHS", **changes):
        profile = {"name": "Sample School", "nickname": "Sample NHS", "schoolType": kind, "projectName": "", "projectNameMeaning": "", "tagline": "", "colorGradientTag": "#176b5b",
                   "schoolInfo": {"id": "001234", "region": "XI", "divisionOffice": "Division", "district": "District 1", "schoolAddr": "Street", "email": "s@example.com",
                                  "contactNumber": "+639", "fbPage": "", "motto": ""},
                   "schoolHead": {"name": "Head", "position": "Principal", "email": "h@example.com", "phoneNumber": "+639"}}
        return {"name": "Sample School", "nickname": "Sample NHS", "officialSchoolId": "001234", "schoolType": kind, "contactName": "Private Person", "contactEmail": "private@example.com",
                "driveLink": "https://drive.google.com/drive/folders/private", "schoolProfileJson": json.dumps(profile), **changes}

    def build(self, record, **changes):
        return build_registration(record, **{"school_id": "sample-nhs", "type_code": school_type(record), "firebase_config": CONFIG, "logo_url": "/assets/edash/edash.webp", **changes})

    def test_every_school_type_becomes_a_valid_registration(self):
        for kind in ("ES", "JHS", "JHS_SHS", "SHS"):
            with self.subTest(kind=kind):
                value = self.build(self.record(kind))
                document = validate_registration(value, "central-registry")
                self.assertEqual(document.path, "schools/sample-nhs")
                self.assertEqual(document.data["schoolType"], kind)
                self.assertEqual(document.data["schoolInfo"]["id"], "001234")
                self.assertEqual(document.data["schoolHead"]["phoneNumber"], "+639")

    def test_private_contact_and_drive_link_are_not_published(self):
        text = json.dumps(self.build(self.record()))
        for private in ("Private Person", "private@example.com", "drive.google.com", "registrationId"):
            self.assertNotIn(private, text)

    def test_matches_the_example_registration_fields(self):
        example = json.loads((ASSETS / "school-registration.example.json").read_text(encoding="utf-8"))
        value = self.build(self.record())
        self.assertEqual(set(value), set(example))
        self.assertLessEqual(set(example["schoolInfo"]), set(value["schoolInfo"]))
        self.assertEqual(set(example["firebaseConfig"]), set(value["firebaseConfig"]))

    def test_columns_are_used_when_the_profile_json_is_damaged(self):
        record = self.record(schoolProfileJson="{broken", region="XI", divisionOffice="Division", district="D", headName="Head", headPosition="P", headEmail="h@e.co", headPhoneNumber="'+639", colorGradientTag="blue")
        value = self.build(record)
        self.assertEqual(value["schoolInfo"]["id"], "001234")
        self.assertEqual(value["schoolHead"]["phoneNumber"], "+639")
        self.assertNotIn("colorGradientTag", value)
        validate_registration(value, "central-registry")

    def test_missing_type_must_be_chosen(self):
        record = self.record("", schoolProfileJson="{}")
        self.assertEqual(school_type(record), "")
        with self.assertRaises(ProvisionError):
            self.build(record)

    def test_suggested_ids_are_valid_and_avoid_registered_ones(self):
        self.assertEqual(suggest_id({"nickname": "Peñaranda NHS"}), "penaranda-nhs")
        self.assertEqual(suggest_id({"nickname": "Sample NHS"}, {"sample-nhs", "sample-nhs-2"}), "sample-nhs-3")
        self.assertEqual(suggest_id({"nickname": "★", "name": "School"}), "school")
        self.assertEqual(suggest_id({}), "")
        self.assertLessEqual(len(suggest_id({"nickname": "x" * 200})), 63)

    def test_firebase_configuration_formats(self):
        snippet = "const firebaseConfig = {\n" + "".join(f'  {key}: "{value}",\n' for key, value in CONFIG.items()) + '  measurementId: "G-1"\n};'
        self.assertEqual(parse_firebase_config(snippet), CONFIG)
        self.assertEqual(parse_firebase_config(json.dumps(CONFIG)), CONFIG)
        self.assertEqual(parse_firebase_config(snippet.replace('"', "'")), CONFIG)
        for text in ("", snippet.replace("appId", "other"), '{"type":"service_account","private_key":"x"}', snippet + 'projectId: "different"'):
            with self.subTest(text=text[:30]), self.assertRaises(ProvisionError):
                parse_firebase_config(text)


class RegistryTests(unittest.TestCase):
    def session(self, *bodies):
        session = Mock()
        session.request.side_effect = [Mock(ok=True, status_code=200, json=Mock(return_value=body)) for body in bodies]
        return session

    def test_schools_are_read_from_every_page(self):
        def document(school_id, data):
            return {"name": f"projects/c/databases/(default)/documents/schools/{school_id}", "fields": encode_document(data)[0]}
        pages = ({"documents": [document("one", {"name": "One", "schoolType": "SHS", "enabled": True, "schoolInfo": {"id": "001"}, "firebaseConfig": {"projectId": "one-tenant"}})], "nextPageToken": "n+/="},
                 {"documents": [document("two", {"name": "Two"})]})
        session = self.session(*pages)
        with patch.object(registry_module, "authorized_session", return_value=session):
            schools = list_schools("central-registry", None, Event())
        self.assertTrue(session.request.call_args.args[1].endswith("&pageToken=n%2B%2F%3D"))
        self.assertEqual(schools[0], {"schoolId": "one", "name": "One", "nickname": "", "schoolType": "SHS", "enabled": True, "projectId": "one-tenant", "officialId": "001"})
        self.assertEqual((schools[1]["schoolType"], schools[1]["projectId"]), ("ES", ""))
        self.assertEqual(school_summary("x", {"firebaseConfig": "bad", "name": 4})["name"], "")

    def test_values_round_trip(self):
        data = {"text": "a", "number": 2, "flag": True, "none": None, "list": [1, "b"], "map": {"x": 1.5}, "empty": {}}
        self.assertEqual(decode_fields(encode_document(data)[0]), data)

    def test_web_configuration_needs_exactly_one_web_app(self):
        with patch.object(registry_module, "authorized_session", return_value=self.session({"apps": [{"name": "projects/p/webApps/1"}]}, {**CONFIG, "measurementId": "G"})):
            self.assertEqual(fetch_web_config("new-tenant", None, Event()), CONFIG)
        for body in ({}, {"apps": [{"name": "a"}, {"name": "b"}]}):
            with patch.object(registry_module, "authorized_session", return_value=self.session(body)), self.assertRaises(ProvisionError):
                fetch_web_config("new-tenant", None, Event())


if __name__ == "__main__":
    unittest.main()
