# Edash Provision: complete setup guide

Follow Parts A–D once. Follow Part E for each new school and Part F whenever rules change.
Everything here works on Firebase's free Spark plan.

| Part | What you do | How often |
| --- | --- | --- |
| A | Install and open the app | Once per computer |
| B | Give the service accounts the right roles | Once per Firebase project |
| C | Connect the central registry and sync schools | Once |
| D | Connect the registration sheet | Once |
| E | Set up a new school | Each school |
| F | Deploy rules and indexes to existing schools | When they change |

## Part A. Install the app

1. Copy the whole `edash_provision` folder anywhere, for example `C:\Tools\Edash Provision`. You may rename it. Do not copy `__pycache__`.
2. Install Python 3.10 or newer (3.12 was tested). Skip this if you have the conda environment `provisionenv`.
3. Open PowerShell and install the components once:

   ```powershell
   conda activate provisionenv
   python -m pip install -r "C:\Tools\Edash Provision\requirements.lock.txt"
   ```

   Without conda, create an environment inside the folder first. `run.bat` finds it automatically. Create it again if you move the folder.

   ```powershell
   python -m venv "C:\Tools\Edash Provision\.venv"
   & "C:\Tools\Edash Provision\.venv\Scripts\python.exe" -m pip install -r "C:\Tools\Edash Provision\requirements.lock.txt"
   ```

4. Double-click **run.bat**. You can also run `python "C:\Tools\Edash Provision"`, or `python main.py` from the website repository.

**Where your data is kept.** `%LOCALAPPDATA%\EdashProvision`, so moving the app does not lose it. To carry the data with the app, for example on a USB drive, create an empty folder named `data` inside the app folder before opening it.

**What is saved:** project IDs, key file *locations*, school names, history, preferences, and registration JSON files you save.
**What is never saved:** service-account keys, and applicants' rows from the sheet. The reader secret is encrypted for your Windows account.

## Part B. Service account roles

This is what makes rules and indexes deployable. You change the account's **roles**. The JSON key file stays the same.

Why it is needed: the default `firebase-adminsdk` account can read and write documents, but it cannot publish a project's first rules or manage indexes.

Do this in **each tenant project** and in the **central registry project**. You must be an Owner of the project.

1. Open `https://console.cloud.google.com/iam-admin/iam`.
2. Choose the project in the bar at the top. Check that it is the right school.
3. Find the account whose address matches `client_email` in your key file. It usually starts with `firebase-adminsdk-`. If it is not listed, select **Grant access** and paste the address.
4. Select the **pencil** beside it, then **Add another role**. Add:

   | Role to search for | Role ID | Tenant | Registry | Needed for |
   | --- | --- | --- | --- | --- |
   | Cloud Datastore User | `roles/datastore.user` | Yes | Yes | Reading and writing documents |
   | Firebase Rules Admin | `roles/firebaserules.admin` | Yes | Yes | Publishing rules |
   | Cloud Datastore Index Admin | `roles/datastore.indexAdmin` | Yes | No | Creating indexes |
   | Firebase Viewer (optional) | `roles/firebase.viewer` | Optional | No | The **Fetch configuration** button. You can paste the configuration instead. |

5. Select **Save**. Wait a few minutes for Google to apply it.
6. In the app, open **Tenants**, choose the school, and select **Check access**. For the registry, use **Registry → Check access**. The app names any role that is still missing.

You do **not** need Owner, Editor, Service Usage Consumer, the Firebase CLI, Node.js, or the Blaze plan for this app.

**If you need a key file:** Firebase Console → gear icon → **Project settings → Service accounts → Generate new private key**. Store it outside any project folder, for example `C:\secure\firebase-admin\school-name.json`. Never put it in the website, GitHub, email, or a chat. If a key was ever shared, delete it in Google Cloud Console → **IAM & Admin → Service accounts → Keys**, then create another.

**If Check access says write access could not be confirmed:** this is only a warning. To get the full check, open `https://console.cloud.google.com/apis/library/cloudresourcemanager.googleapis.com`, choose the project, and select **Enable**. It is free.

## Part C. Central registry

1. Open **Registry**.
2. Enter the central Firebase **project ID** and choose its **service account key**.
3. Select **Save connection**, then **Check access**.
4. Select **Sync schools**. Every school in the registry is added to **Tenants** and remembered.
5. Open **Tenants**. For each school select **Edit** and choose that school's own key. A key from another project is refused.

Syncing again refreshes names, types, and status. It keeps your key locations and never removes a tenant from your list.

## Part D. Registration sheet

The app reads submissions through the same Apps Script the website uses. It uses a **separate** secret that can only list submissions.

1. Create a reader secret and store it in your password manager:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   Without Node.js: `python -c "import secrets; print(secrets.token_hex(32))"`

2. Open the registration spreadsheet → **Extensions → Apps Script**.
3. Replace the script with the current `gscripts/SchoolRegistration.gs` from the website repository. Save.
4. **Project Settings → Script properties → Add script property**:

   | Property | Value |
   | --- | --- |
   | `REGISTRATION_READER_SECRET` | The secret from step 1. It must differ from `REGISTRATION_SHARED_SECRET`. |

   Leave the other properties as they are. Do not add this secret to Vercel.
5. **Deploy → Manage deployments → pencil → Version: New version → Deploy.** Keep the same deployment, so the website's URL does not change. Copy the URL ending in `/exec`.
6. In the app, open **Settings → Registration sheet**. Paste the URL and the reader secret, then select **Save and test**.
7. The **Registrations** page opens with your submissions. The spreadsheet's columns do not change.

Anyone with the reader secret and URL can read applicants' contact details. If it leaks, change `REGISTRATION_READER_SECRET` in Apps Script and enter the new one in Settings. No redeployment is needed.

## Part E. Set up a new school

### E1. Create the Firebase project (manual)

1. Open `https://console.firebase.google.com` → **Create a project**. Choose the project ID carefully; it cannot be changed. Google Analytics is not required.
2. **Build → Authentication → Get started → Email/Password → Enable → Save.** Enable **Anonymous** too if the school uses the Parent Portal.
3. **Authentication → Settings → Authorized domains → Add domain**: add `www.edash.online` and `edash.online`.
4. **Build → Firestore Database → Create database.** Keep the ID `(default)`, choose a location near your users (permanent; `asia-southeast1` is Singapore), and start in **production mode**.
5. **Project settings → General → Your apps → Web (`</>`)**. Enter a name and register. Keep the `firebaseConfig` text for step E3. You do not need Hosting.
6. Do **Part B** for this project, including the key.
7. Optional: **Authentication → Users → Add user** for the first School Admin, and copy the **User UID**.

### E2. Provision the tenant (app)

1. **Tenants → Add tenant.** Enter the project ID, name, type, and key.
2. Select it → **Check access** → fix any role it names.
3. Select **Provision**. Keep **Default structure**. ES, JHS, JHS+SHS, and SHS share one structure; *NLPA* is only the word high schools see for the same `dropouts` records. Choose **Custom JSON file** only if you need your own.
4. Keep **Deploy tenant rules** and **Deploy indexes** on. To add the first School Admin, turn that on and enter the UID and email from E1.7.
5. Run it once with **Dry run** on.
6. Turn **Dry run** off → **Review and provision** → read the summary → **Apply live changes**.
7. Existing documents are kept, so running it again is safe. Indexes can take several minutes to build.

### E3. Register the school (app)

1. **Registry → Sync schools**, so existing web IDs can be checked.
2. **Registrations → Refresh.** Choose the school's completed row → **Prepare registration**.
3. Check the suggested **School web ID**; it is permanent. Confirm the **School type**.
4. Put the school's approved logo and video in the website's `public/assets` folder or on HTTPS hosting, then enter their paths. A Drive folder link will not play or display.
5. Paste the `firebaseConfig`, or choose the saved tenant and select **Fetch configuration**.
6. Add the audit log and feedback URLs if you have them. You can add them later.
7. **Preview JSON** shows the result. **Save JSON** keeps it in `%LOCALAPPDATA%\EdashProvision\registrations`.
8. With **Dry run** on, select **Check registration**. Then turn it off and select **Review and register**. The school becomes visible on the school selection page at once.
9. Test sign-in on the website. Then set the row's `status` to **Ready** in the spreadsheet and email the school. The app does not change the spreadsheet.
10. Set the registration date and badges in **Developer Console → School Information**.

To register from a file you already have, use **Registry → Register a school from a JSON file**.

## Part F. Deploy rules and indexes

1. Open **Deploy** → **Check published rules**. Each school shows **Up to date**, **Outdated**, or **Not published**. Nothing is changed.
2. If the website repository has newer rules than the app, set **Source** to **My own files** and choose `firestore.rules`, `school-registry.rules`, or `firebase.index.json`. Tenant and registry rules cannot be swapped by mistake.
3. Tick the projects. Keep **Dry run** on and select **Check**.
4. Turn **Dry run** off → **Review and deploy** → **Apply live changes**. If one school fails, the others continue.
5. Confirm in Firebase Console → **Firestore Database → Rules** and **Indexes**.

What deployment does:
- Roles are checked first. If one is missing, nothing is changed.
- Google compiles the rules before they are published. Broken rules are never published.
- Identical rules are not published again. The previous version stays in Firebase Console → **Rules → history** for rollback.
- Missing indexes are created. Existing indexes are never changed or deleted.
- Cloud Functions are not deployed. They need the paid Blaze plan.

## Troubleshooting

| Message | What to do |
| --- | --- |
| This service account is missing permissions | Add the named role (Part B), wait a few minutes, retry. |
| HTTP 401 | The key was deleted or your computer's clock is wrong. Create another key or correct the clock. |
| The service key belongs to a different project | Choose the key of the selected project. |
| The project or (default) Firestore database was not found | Create the database (E1 step 4) and check the project ID. |
| The rules did not compile | The message has the line number. The published rules were not changed. |
| Does not look like tenant / registry rules | You chose the other project's rules file. |
| Permission denied while the roles are correct | Open **Google Cloud Console → APIs & Services** and check that **Cloud Firestore API** and **Firebase Rules API** are enabled. |
| The deployed Apps Script is an older version | Repeat Part D, steps 3–5. Choose **New version**. |
| The reader secret does not match | Compare `REGISTRATION_READER_SECRET` with the value in Settings. Remove spaces. |
| Apps Script has no reader secret yet | Add the property (Part D step 4). It must be 32+ characters and different from the shared secret. |
| Google asked for a sign-in | Set the web app to **Execute as: Me** and **Who has access: Anyone**, and use the `/exec` URL. |
| Edash Provision is already open | Use the open window. Only one window can use a data folder. |
| Saved data was damaged | The previous backup was restored automatically. Check your tenants. |
| The window does not open | Run `python "path\to\folder" doctor` to see which component is missing. |
