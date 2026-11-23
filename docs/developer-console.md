# Developer Console

Settings → **Developer Console** is available only to an active **Developer** account. It uses the same workspace navigation and visual design as Admin Console, with separate **School Information** and **User Management** sections.

An active Developer in any server-trusted tenant can manage all registered schools through this console. This is an organization-wide operations permission, not a school administrator permission. School Admin, Registrar, Teacher, Visitor, inactive accounts, and unauthenticated requests cannot use its API.

## Server setup

The browser calls the same-origin Vercel Node function at `/api/developer-console`. Deploy the API with the frontend. A static-only host or plain `vite` development server does not execute this function; use the deployment platform's local function runtime when testing live requests.

Set these **server-only** environment variables:

| Variable | Value |
| --- | --- |
| `EDASH_REGISTRY_PROJECT` | Central school registry Firebase project ID. |
| `DEVELOPER_CONSOLE_TENANT_PROJECT_IDS` | Comma-separated allowlist of tenant Firebase project IDs trusted to authenticate Developer accounts and receive user changes. Include every intended tenant. |
| `DEVELOPER_CONSOLE_SERVICE_ACCOUNT_JSON` | Service-account JSON for the server identity. Alternatively omit this variable and provide Application Default Credentials through the host. |

The server identity needs read/write access to the central registry's Firestore database, read/write access to each allowlisted tenant's Firestore database, and Firebase Authentication user-read permissions in those tenants to verify token revocation. The same identity must be granted access in every relevant project. Keep service-account credentials in the host's secret environment; never use `VITE_` names, save them in registration records, commit them, or send them to the browser.

Only allowlist projects controlled by the E-Dash operator. The server derives the caller's Firebase project from the registered `sourceSchoolId`, requires that project to be allowlisted, verifies the tenant ID token including revocation, and reads `users/{uid}` to require `role: "Developer"` and `status: "Active"` on every request. A browser role flag or an arbitrary project ID cannot authorize a request. Project IDs entered in school configuration must also belong to this server allowlist.

Keep `school-registry.rules` and tenant `firestore.rules` in force. The API uses trusted Admin SDK access; browser clients still cannot write registry entries or assign, demote, or delete Developer profiles. These protections deliberately keep ordinary Admin Console and backup restore flows from assigning this role.

## Bootstrap the first Developer

Create or select the account in a trusted tenant's Firebase Authentication, then set the matching `users/{AUTH_UID}` document to `role: "Developer"`, `status: "Active"`, with its `name` and `email`. Sign out and back in to refresh the profile. Subsequent promotions and revocations can use Developer Console.

Account deletion remains a separate trusted Firebase operator action. The console changes an existing user's role; it does not create Firebase Authentication accounts or copy identities between schools.

## School Information

Select a registered school, including disabled schools. The form edits the public registration fields described by `school-registration.example.json`: availability, identity and branding, school location/contact information, school head, Firebase Web App configuration, and integration endpoints. Firebase Web App configuration is public configuration, not a service-account key. Registry fields, including school head contact details, are public for enabled schools under the existing registry rules.

The stable registry document ID is displayed read-only because changing it would break school URLs and stored selections. Creating or migrating registry IDs remains an operator provisioning task. All other example fields are editable. Unknown registration and nested metadata are preserved. Asset references accept the existing public-folder path or HTTPS conventions; integration URLs require HTTPS. Official school IDs and zip codes retain leading zeros when supplied as text.

Updates use the Firestore document update time as a revision. A concurrent change rejects the save and requires reloading the current school record. Changes to Firebase project configuration must point to a pre-provisioned project already in the trusted tenant allowlist; editing a registration does not provision a project or copy its database.

The API allows authentication from a disabled source school so an existing Developer session can repair or reenable it. The main application's normal school selection/session behavior still applies when a school is disabled or its connection changes.

## User Management

The directory is scoped to the selected school's Firebase project. It includes Developer accounts and managed staff accounts, including inactive accounts; it does not expose account passwords, personal preferences, teacher coverage, or unrelated profile data. It reads the complete school's directory, without a 1,000-user truncation.

Promoting an active School Admin, Registrar, or Teacher stores their previous role as `developerPreviousRole` and sets `role` to `Developer`. Other profile fields and teacher assignments are preserved. Revoking restores the server-stored previous role and removes that marker. For a Developer created manually before this marker existed, choose an explicit staff role to restore. A request cannot override a previously recorded role.

Directory loads and role changes require the selected school's reviewed registry revision. If a registration changes, including its Firebase project connection, the operation fails and requires reloading the school. Each role change also requires the reviewed target role and user document revision, checking both inside a Firestore transaction. Changes to status or to a Developer's stored previous role invalidate a pending confirmation even if the displayed role has returned to its earlier value. Stale changes fail rather than silently replacing another change. An account cannot revoke its own Developer access, including through another registry entry pointing to the same Firebase project and UID. Developer accounts continue to be omitted from the ordinary Admin Console directory. Existing Developer audit-suppression behavior is unchanged.

## Verification

Run `node node_modules/vitest/vitest.mjs run src/lib/developer-console-server.test.ts` for mocked server authorization, project trust, revision conflict, cross-school isolation, role restoration, inactive-account, and self-demotion checks. The suite does not contact live Firebase projects or validate deployment IAM configuration.
