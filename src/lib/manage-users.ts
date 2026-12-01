// @ts-nocheck -- ported from the original site; behavior preserved, not yet fully typed.
import { appPageHref, clearButtonLoading, escapeHtml, renderProfileAvatar, renderShell, setButtonLoading, showToast } from './shell';
import { restoreFilterControls, rememberFilterControls } from './preference-runtime';
import { LPSApi } from './sheets-api';
import { APP_CONFIG, confirmDiscardChanges, formSnapshot, isSchoolAdmin, normalizeTeacherAssignmentsForStorage, storedAppProfile } from './app-config';
import { requireAuth } from './auth';
import { DEMO_USERS, isSheetsApiConfigured } from './demo-data';
import { Icon } from './icons';
import { fsGetTrashRetention, fsSetTrashRetention, fsGetUsers, fsSubscribeUsers, isDirectoryUser } from './firestore-api';

export let MU = { users: [], editingId: null, deletingId: null, deletingName: "", selectedIds: new Set() };
export let usersLoadRequest = 0;
export let userFormInitialSnapshot = "";
let teacherAssignmentLoadToken = 0;
let editingTeacherAssignments = [];
/** Live subscription that keeps the user directory current without a manual refresh. */
export let usersLiveUnsubscribe = null;

export function debounce(fn, delay) {
  let timeoutId;
  return (...args) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  };
}

export function initAdminSectionTabs() {
  document.querySelectorAll('[role="tablist"]').forEach((tablist) => {
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    const panels = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')));
    const validPairs = tabs.map((tab, index) => ({ tab, panel: panels[index] })).filter(({ tab, panel }) => tab && panel);
    const activeTabs = validPairs.map(({ tab }) => tab);
    const activePanels = validPairs.map(({ panel }) => panel);
    if (!activeTabs.length) return;

    const activate = (index, moveFocus = false) => {
      activeTabs.forEach((tab, tabIndex) => {
        const isActive = tabIndex === index;
        tab.setAttribute("aria-selected", String(isActive));
        tab.tabIndex = isActive ? 0 : -1;
        activePanels[tabIndex].hidden = !isActive;
      });
      if (moveFocus) activeTabs[index].focus();
    };

    const selected = activeTabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true");
    activate(selected < 0 ? 0 : selected);

    activeTabs.forEach((tab, index) => {
      tab.addEventListener("click", () => activate(index));
      tab.addEventListener("keydown", (event) => {
        let nextIndex;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (index + 1) % activeTabs.length;
        if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (index + activeTabs.length - 1) % activeTabs.length;
        if (event.key === "Home") nextIndex = 0;
        if (event.key === "End") nextIndex = activeTabs.length - 1;
        if (nextIndex === undefined) return;
        event.preventDefault();
        activate(nextIndex, true);
      });
    });
  });
}

export async function initManageUsers() {
  if (!isSchoolAdmin()) {
    window.location.replace(appPageHref("dashboard.html"));
    return;
  }
  renderShell("users", "Admin Console");
  initAdminSectionTabs();
  restoreFilterControls("admin-users", ["searchInput"]);
  void initTrashRetentionControl();
  ensureUserBulkControls();
  document.getElementById("searchInput").addEventListener("input", debounce((e) => { rememberFilterControls("admin-users", ["searchInput"]); renderUsersTable(filterUsers(e.target.value)); }, 250));
  wireUserModal();
  await Promise.all([
    loadUsers(),
    import('./audit-log').then(({ initAuditLog }) => initAuditLog({ renderNavigation: false })),
  ]);
  // Push updates: an admin adding/editing/removing a user on another device
  // shows up here instantly. The search filter is re-applied, and transient
  // listener errors never replace the last known good directory.
  usersLiveUnsubscribe?.();
  usersLiveUnsubscribe = typeof fsSubscribeUsers === "function" ? fsSubscribeUsers((users) => {
    MU.users = users;
    renderUsersTable(filterUsers(document.getElementById("searchInput")?.value || ""));
  }, () => {}) : null;
}

export async function initTrashRetentionControl() {
  const select = document.getElementById("adminTrashRetentionSelect");
  const state = document.getElementById("adminTrashRetentionState");
  if (!select || !state || typeof fsGetTrashRetention !== "function") return;
  try {
    select.value = await fsGetTrashRetention();
    select.disabled = false;
    select.addEventListener("change", async () => {
      select.disabled = true;
      state.textContent = "Saving Trash retention setting…";
      try {
        await fsSetTrashRetention(select.value);
        state.textContent = select.value === "never" ? "Trash items will be kept until permanently deleted." : `Trash items will be permanently deleted after ${select.value} days.`;
      } catch (error) {
        state.textContent = error.message || "Couldn't save Trash retention setting.";
      } finally { select.disabled = false; }
    });
    state.textContent = select.value === "never" ? "Trash items will be kept until permanently deleted." : `Trash items will be permanently deleted after ${select.value} days.`;
  } catch (error) {
    state.textContent = error.message || "Couldn't load Trash retention setting.";
  }
}

export async function loadUsers() {
  const tbody = document.getElementById("usersTableBody");
  const requestId = ++usersLoadRequest;
  MU.selectedIds.clear();
  updateUserBulkControls();
  tbody.innerHTML = `<tr class="admin-table-loading"><td colspan="5"><span class="admin-spinner" aria-hidden="true"></span><span>Refreshing user directory</span></td></tr>`;
  try {
    if (typeof fsGetUsers === "function") {
      MU.users = await getUsersWithTimeout();
    } else {
      MU.users = DEMO_USERS.slice();
      document.getElementById("demoBanner").style.display = "flex";
    }
    if (requestId === usersLoadRequest) renderUsersTable(filterUsers(document.getElementById("searchInput")?.value || ""));
    const demoBanner = document.getElementById("demoBanner");
    if (demoBanner && isSheetsApiConfigured()) demoBanner.style.display = "none";
  } catch (err) {
    if (requestId !== usersLoadRequest) return;
    tbody.innerHTML = `<tr><td colspan="6" class="state-row error">Couldn't load users: ${escapeHtml(err.message)}<br><small>Check your Firestore connection and School Admin profile.</small><br><button class="btn btn-secondary retry-users" type="button">Try again</button></td></tr>`;
    const retryBtn = tbody.querySelector(".retry-users");
    if (retryBtn) retryBtn.addEventListener("click", loadUsers);
  }
}

export async function getUsersWithTimeout() {
  let timeoutId;
  const timeout = new Promise((resolve, reject) => {
    timeoutId = setTimeout(() => reject(new Error("Manage Users is taking too long to respond.")), 10000);
  });
  try {
    return await Promise.race([LPSApi.getUsers(), timeout]);
  } finally {
    clearTimeout(timeoutId);
  }
}

export function filterUsers(query) {
  const q = query.trim().toLowerCase();
  return MU.users.filter(isDirectoryUser).filter((u) => !q || `${u.userId} ${u.name} ${u.email} ${u.role} ${u.status}`.toLowerCase().includes(q));
}

export function statusBadgeClass(status) {
  if (status === "Active") return "badge-success";
  if (status === "Invited") return "badge-warning";
  return "badge-danger";
}

function currentAdminUid() {
  return storedAppProfile()?.uid || "";
}

export function renderUsersTable(users) {
  users = (users || []).filter(isDirectoryUser);
  const tbody = document.getElementById("usersTableBody");
  if (!users || users.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="state-row">No users found.</td></tr>`;
    updateUserBulkControls();
    return;
  }
  const currentUid = currentAdminUid();
  tbody.innerHTML = users.map((u) => {
    const isCurrentUser = String(u.userId || "") === currentUid;
    return `
    <tr>
      <td><input class="row-select user-select" type="checkbox" value="${escapeHtml(u.userId)}" aria-label="Select ${escapeHtml(u.name)}" ${isCurrentUser ? "disabled title=\"You cannot remove your own account\"" : ""} /></td>
      <td class="cell-name"><div class="directory-user"><span class="directory-user-avatar"></span><span>${escapeHtml(u.name)}</span></div></td>
      <td>${escapeHtml(u.email)}</td>
      <td>${escapeHtml(u.role)}</td>
      <td><span class="badge ${statusBadgeClass(u.status)}">${escapeHtml(u.status)}</span></td>
      <td>
        <div class="row-actions">
          <button class="icon-btn" title="Edit" data-edit="${escapeHtml(u.userId)}">${Icon.edit}</button>
          <button class="icon-btn danger" title="${isCurrentUser ? "You cannot remove your own account" : "Remove"}" aria-label="${isCurrentUser ? "You cannot remove your own account" : `Remove ${escapeHtml(u.name)}`}" data-delete="${escapeHtml(u.userId)}" data-name="${escapeHtml(u.name)}" ${isCurrentUser ? "disabled" : ""}>${Icon.trash}</button>
        </div>
      </td>
    </tr>`;
  }).join("");

  tbody.querySelectorAll(".directory-user-avatar").forEach((element, index) => {
    const user = users[index];
    // Only https photo URLs are rendered; anything else falls back to initials.
    const photoURL = /^https:\/\/[^\s]+$/i.test(user.photoURL || "") ? user.photoURL : "";
    renderProfileAvatar(element, photoURL, user.email || user.name || "");
  });
  tbody.querySelectorAll(".user-select").forEach((checkbox) => checkbox.addEventListener("change", () => {
    if (checkbox.checked) MU.selectedIds.add(checkbox.value);
    else MU.selectedIds.delete(checkbox.value);
    updateUserBulkControls();
  }));
  tbody.querySelectorAll("[data-edit]").forEach((btn) => btn.addEventListener("click", () => openEditUserModal(btn.getAttribute("data-edit"))));
  tbody.querySelectorAll("[data-delete]").forEach((btn) => btn.addEventListener("click", () => openDeleteUserModal(btn.getAttribute("data-delete"), btn.getAttribute("data-name"))));
  updateUserBulkControls();
}

export function ensureUserBulkControls() {
  const table = document.querySelector("#usersTableBody")?.closest("table");
  if (!table || document.getElementById("userBulkToolbar")) return;
  const toolbar = document.createElement("div");
  toolbar.id = "userBulkToolbar";
  toolbar.className = "bulk-toolbar";
  toolbar.innerHTML = `<span class="bulk-selection-count">No users selected</span><button class="btn btn-danger-outline" id="deleteSelectedUsersBtn" type="button" disabled>Remove selected</button>`;
  table.parentElement.parentElement.insertBefore(toolbar, table.parentElement);
  table.querySelector("thead tr").insertAdjacentHTML("afterbegin", `<th class="select-column"><input id="selectAllUsers" class="row-select" type="checkbox" aria-label="Select all visible users" /></th>`);
  document.getElementById("selectAllUsers").addEventListener("change", (event) => {
    table.querySelectorAll(".user-select").forEach((checkbox) => {
      if (checkbox.disabled) return;
      checkbox.checked = event.target.checked;
      if (checkbox.checked) MU.selectedIds.add(checkbox.value);
      else MU.selectedIds.delete(checkbox.value);
    });
    updateUserBulkControls();
  });
  document.getElementById("deleteSelectedUsersBtn").addEventListener("click", () => {
    const selected = [...MU.selectedIds];
    if (selected.length) openDeleteUserModal(selected, `${selected.length} selected users`);
  });
}

export function updateUserBulkControls() {
  const count = MU.selectedIds.size;
  const countEl = document.querySelector("#userBulkToolbar .bulk-selection-count");
  const deleteBtn = document.getElementById("deleteSelectedUsersBtn");
  const selectAll = document.getElementById("selectAllUsers");
  const visible = document.querySelectorAll(".user-select");
  const selectable = [...visible].filter((checkbox) => !checkbox.disabled);
  if (countEl) countEl.textContent = count ? `${count} user${count === 1 ? "" : "s"} selected` : "No users selected";
  if (deleteBtn) deleteBtn.disabled = count === 0;
  if (selectAll) {
    selectAll.disabled = selectable.length === 0;
    selectAll.checked = selectable.length > 0 && selectable.every((checkbox) => checkbox.checked);
    selectAll.indeterminate = count > 0 && !selectAll.checked;
  }
}

export function wireUserModal() {
  const backdrop = document.getElementById("userModalBackdrop");
  document.getElementById("addUserBtn").addEventListener("click", openAddUserModal);
  document.getElementById("userModalClose").addEventListener("click", () => closeUserModal());
  document.getElementById("userModalCancel").addEventListener("click", () => closeUserModal());
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) closeUserModal(); });
  document.getElementById("userForm").addEventListener("submit", handleUserFormSubmit);
  document.getElementById("u_role").addEventListener("change", toggleTeacherAssignmentFields);
  document.getElementById("u_teacher_year").addEventListener("change", () => {
    const selectedYear = document.getElementById("u_teacher_year").value;
    loadTeacherAssignmentSections(editingTeacherAssignments.filter((assignment) => assignment.schoolYear === selectedYear));
  });
  document.getElementById("teacherAssignmentSearch")?.addEventListener("input", filterTeacherAssignmentSections);

  const delBackdrop = document.getElementById("userDeleteModalBackdrop");
  document.getElementById("userDeleteModalCancel").addEventListener("click", closeDeleteUserModal);
  delBackdrop.addEventListener("click", (e) => { if (e.target === delBackdrop) closeDeleteUserModal(); });
  document.getElementById("userDeleteModalConfirm").addEventListener("click", confirmDeleteUser);
}

export function openAddUserModal() {
  MU.editingId = null;
  editingTeacherAssignments = [];
  document.getElementById("userModalTitle").textContent = "Add User";
  document.getElementById("userForm").reset();
  document.getElementById("userPasswordField").hidden = false;
  document.getElementById("u_password").required = true;
  const status = document.getElementById("userFormStatus");
  if (status) { status.hidden = true; status.textContent = ""; }
  toggleTeacherAssignmentFields();
  userFormInitialSnapshot = formSnapshot(document.getElementById("userForm"));
  document.getElementById("userModalBackdrop").classList.add("is-open");
}

export function openEditUserModal(userId) {
  const u = MU.users.find((x) => x.userId === userId);
  if (!u) return;
  MU.editingId = userId;
  document.getElementById("userModalTitle").textContent = "Edit User";
  document.getElementById("u_name").value = u.name;
  document.getElementById("u_email").value = u.email;
  document.getElementById("userPasswordField").hidden = true;
  document.getElementById("u_password").required = false;
  document.getElementById("u_password").value = "";
  const roleSelect = document.getElementById("u_role");
  const hasSupportedRole = [...roleSelect.options].some((option) => option.value === u.role);
  roleSelect.value = hasSupportedRole ? u.role : "";
  document.getElementById("u_status").value = u.status;
  editingTeacherAssignments = normalizeTeacherAssignmentsForStorage(u.teacherAssignments || (u.teacherAssignment ? [u.teacherAssignment] : []));
  const status = document.getElementById("userFormStatus");
  if (status) {
    status.hidden = hasSupportedRole;
    status.textContent = hasSupportedRole
      ? ""
      : `This account uses the retired "${u.role}" role. Choose a replacement role before saving.`;
  }
  toggleTeacherAssignmentFields(editingTeacherAssignments);
  userFormInitialSnapshot = formSnapshot(document.getElementById("userForm"));
  document.getElementById("userModalBackdrop").classList.add("is-open");
}

function normalizeTeacherGrade(value) {
  const text = String(value || "").trim();
  const normalized = text.toLowerCase().replace(/\s+/g, " ");
  if (["kinder", "kindergarten", "kg", "0"].includes(normalized)) return "Kinder";
  const match = normalized.match(/^grade\s*(\d+)$/) || normalized.match(/^(\d+)$/);
  return match ? `Grade ${match[1]}` : text;
}

function updateTeacherAssignmentSummary() {
  const sectionContainer = document.getElementById("u_teacher_section");
  const summary = document.getElementById("teacherAssignmentSummary");
  if (!sectionContainer || !summary) return;
  const boxes = [...sectionContainer.querySelectorAll('input[type="checkbox"]')];
  const selectedCount = boxes.filter((box) => box.checked).length;
  const gradeCount = new Set(boxes.filter((box) => box.checked).map((box) => box.dataset.grade)).size;
  summary.textContent = `${selectedCount} section${selectedCount === 1 ? "" : "s"} selected · ${gradeCount} grade${gradeCount === 1 ? "" : "s"}`;
  summary.classList.toggle("is-active", selectedCount > 0);
  const selectAllBtn = document.getElementById("teacherAssignmentSelectAll");
  if (selectAllBtn) {
    selectAllBtn.textContent = boxes.length && selectedCount === boxes.length ? "Clear all" : "Select all";
    selectAllBtn.disabled = !boxes.length;
  }
}

export function filterTeacherAssignmentSections() {
  const sectionContainer = document.getElementById("u_teacher_section");
  const search = document.getElementById("teacherAssignmentSearch");
  if (!sectionContainer || !search) return;
  const query = search.value.trim().toLowerCase();
  let visibleCount = 0;
  sectionContainer.querySelectorAll(".teacher-assignment-grade-group").forEach((group) => {
    const options = [...group.querySelectorAll(".teacher-assignment-option")];
    let groupVisibleCount = 0;
    options.forEach((option) => {
      const matches = !query || option.dataset.searchText.includes(query);
      option.hidden = !matches;
      if (matches) groupVisibleCount += 1;
    });
    group.hidden = groupVisibleCount === 0;
    visibleCount += groupVisibleCount;
  });
  const empty = sectionContainer.querySelector(".teacher-assignment-search-empty");
  if (empty) empty.hidden = visibleCount > 0;
}

export async function loadTeacherAssignmentSections(selectedSection = "") {
  const year = document.getElementById("u_teacher_year")?.value;
  const sectionContainer = document.getElementById("u_teacher_section");
  if (!sectionContainer || !year) return;
  const requestToken = ++teacherAssignmentLoadToken;
  try {
    const sections = await LPSApi.getSections(year);
    if (requestToken !== teacherAssignmentLoadToken || year !== document.getElementById("u_teacher_year")?.value) return;
    const selectedAssignments = Array.isArray(selectedSection) ? selectedSection : selectedSection ? [selectedSection] : [];
    const selectedValues = new Set(selectedAssignments.map((assignment) => teacherSectionValue(assignment.gradeLevel, assignment.section)));
    const groups = new Map();
    sections.forEach((section) => {
      const gradeLevel = normalizeTeacherGrade(section.gradeLevel);
      if (!groups.has(gradeLevel)) groups.set(gradeLevel, []);
      groups.get(gradeLevel).push(section);
    });
    const gradeOrder = (grade) => /^kinder$/i.test(grade) ? 0 : Number(grade.match(/^Grade\s+(\d+)$/i)?.[1] || Number.MAX_SAFE_INTEGER);
    sectionContainer.innerHTML = groups.size
      ? [...groups.entries()]
        .sort(([first], [second]) => gradeOrder(first) - gradeOrder(second) || first.localeCompare(second, undefined, { numeric: true }))
        .map(([gradeLevel, gradeSections]) => `
          <section class="teacher-assignment-grade-group">
            <div class="teacher-assignment-grade-heading">
              <span>${escapeHtml(gradeLevel)}</span>
              <small>${gradeSections.length} section${gradeSections.length === 1 ? "" : "s"}</small>
            </div>
            <div class="teacher-assignment-section-grid">
              ${gradeSections
                .slice()
                .sort((first, second) => String(first.section).localeCompare(String(second.section), undefined, { numeric: true, sensitivity: "base" }))
                .map((section) => {
                  const value = teacherSectionValue(gradeLevel, section.section);
                  const isChecked = selectedValues.has(value) ? "checked" : "";
                  const sectionName = String(section.section || "Unassigned").trim();
                  return `
                    <label class="teacher-assignment-option" data-search-text="${escapeHtml(`${gradeLevel} ${sectionName}`.toLowerCase())}">
                      <input type="checkbox" value="${value}" data-grade="${escapeHtml(gradeLevel)}" aria-label="${escapeHtml(`${gradeLevel}, Section ${sectionName}`)}" ${isChecked} />
                      <span class="teacher-assignment-check" aria-hidden="true"></span>
                      <span class="teacher-assignment-section-copy"><strong>Section ${escapeHtml(sectionName)}</strong><small>${escapeHtml(gradeLevel)}</small></span>
                    </label>`;
                }).join("")}
            </div>
          </section>`).join("") + `<div class="teacher-assignment-search-empty" hidden>No grade sections match your search.</div>`
      : `<div class="teacher-assignment-empty">No sections found for this school year.</div>`;
    sectionContainer.onchange = (event) => {
      if (event.target.matches('input[type="checkbox"]')) updateTeacherAssignmentSummary();
    };
    filterTeacherAssignmentSections();
    updateTeacherAssignmentSummary();
  } catch (error) {
    sectionContainer.innerHTML = `<div class="teacher-assignment-empty is-error">Unable to load grade sections: ${escapeHtml(error.message || "Unknown error")}</div>`;
  }
}

function teacherSectionValue(gradeLevel, section) {
  return encodeURIComponent(JSON.stringify({
    gradeLevel: normalizeTeacherGrade(gradeLevel),
    section: String(section || "").trim(),
  }));
}

export async function toggleTeacherAssignmentFields(selected) {
  const role = document.getElementById("u_role")?.value || "";
  const wrapper = document.getElementById("teacherAssignmentFields");
  const yearSelect = document.getElementById("u_teacher_year");
  const sectionContainer = document.getElementById("u_teacher_section");
  const selectAllBtn = document.getElementById("teacherAssignmentSelectAll");
  if (!wrapper || !yearSelect || !sectionContainer) return;
  const required = role === "Teacher";
  wrapper.hidden = !required;
  if (!required) return;

  if (selectAllBtn) {
    selectAllBtn.onclick = () => {
      const boxes = sectionContainer.querySelectorAll('input[type="checkbox"]');
      const shouldCheck = [...boxes].some((box) => !box.checked);
      boxes.forEach((box) => { box.checked = shouldCheck; });
      updateTeacherAssignmentSummary();
      selectAllBtn.textContent = shouldCheck ? "Clear all" : "Select all";
    };
  }

  teacherAssignmentLoadToken += 1;
  if (selected !== undefined) {
    editingTeacherAssignments = normalizeTeacherAssignmentsForStorage(Array.isArray(selected) ? selected : selected ? [selected] : []);
  }
  const selectedAssignments = editingTeacherAssignments;
  const years = await LPSApi.getSchoolYears();
  yearSelect.innerHTML = years.map((year) => `<option value="${escapeHtml(year.schoolYear)}">${escapeHtml(year.schoolYear)}</option>`).join("");
  const selectedYear = years.find((year) => year.isCurrent)?.schoolYear
    || selectedAssignments.find((assignment) => assignment.schoolYear)?.schoolYear
    || years[0]?.schoolYear || "";
  yearSelect.value = selectedYear;
  await loadTeacherAssignmentSections(selectedAssignments.filter((assignment) => assignment.schoolYear === selectedYear));
}

export function closeUserModal(force = false) {
  if (!force && !confirmDiscardChanges(document.getElementById("userForm"), userFormInitialSnapshot, "user form")) return;
  document.getElementById("userModalBackdrop").classList.remove("is-open");
  userFormInitialSnapshot = "";
}

export async function handleUserFormSubmit(e) {
  e.preventDefault();
  const saveBtn = document.getElementById("userSaveBtn");
  const status = document.getElementById("userFormStatus");
  setButtonLoading(saveBtn, "Saving user…");
  if (status) { status.hidden = true; status.textContent = ""; }
  const record = {
    name: document.getElementById("u_name").value.trim(),
    email: document.getElementById("u_email").value.trim(),
    role: document.getElementById("u_role").value,
    status: document.getElementById("u_status").value,
    password: document.getElementById("u_password").value,
  };
  try {
    if (!record.role) throw new Error("Choose a supported account role before saving.");
    if (record.role === "Teacher") {
      const selectedOptions = [...document.querySelectorAll('#u_teacher_section input[type="checkbox"]:checked')];
      const schoolYear = document.getElementById("u_teacher_year").value.trim();
      record.teacherAssignmentSchoolYear = schoolYear;
      record.teacherAssignments = normalizeTeacherAssignmentsForStorage(selectedOptions.map((option) => {
        const selected = JSON.parse(decodeURIComponent(option.value));
        const gradeLevel = normalizeTeacherGrade(selected.gradeLevel);
        const section = String(selected.section || "").trim();
        return { schoolYear, gradeLevel, section, teacherName: record.name };
      }));
      record.teacherAssignment = record.teacherAssignments[0] || null;
      if (!record.teacherAssignments.length || !schoolYear) throw new Error("Select at least one teacher grade and section.");
    } else {
      record.teacherAssignment = null;
      record.teacherAssignments = [];
    }
    if (MU.editingId) {
      await LPSApi.updateUser(MU.editingId, record);
      showToast("User updated.", "success");
    } else {
      await LPSApi.addUser(record);
      showToast("User added.", "success");
    }
    userFormInitialSnapshot = formSnapshot(document.getElementById("userForm"));
    closeUserModal(true);
    loadUsers();
  } catch (err) {
    const message = err.message || "The user could not be saved.";
    if (status) { status.hidden = false; status.textContent = message; }
    showToast(message, "error");
  } finally {
    clearButtonLoading(saveBtn);
  }
}

export function openDeleteUserModal(userId, name) {
  const currentUid = currentAdminUid();
  const requestedIds = Array.isArray(userId) ? userId : [userId];
  if (currentUid && requestedIds.includes(currentUid)) {
    showToast("You cannot delete your own account. Ask another School Admin to remove it.", "error");
    return;
  }
  MU.deletingId = userId;
  MU.deletingName = name;
  document.getElementById("deleteUserName").textContent = name;
  document.getElementById("userDeleteModalConfirm").textContent = Array.isArray(userId) ? "Remove users" : "Remove user";
  document.getElementById("userDeleteModalBackdrop").classList.add("is-open");
}
export function closeDeleteUserModal() { document.getElementById("userDeleteModalBackdrop").classList.remove("is-open"); }

export async function confirmDeleteUser() {
  const btn = document.getElementById("userDeleteModalConfirm");
  setButtonLoading(btn, Array.isArray(MU.deletingId) ? "Removing users…" : "Removing user…");
  try {
    if (Array.isArray(MU.deletingId)) {
      await LPSApi.deleteUsers(MU.deletingId);
      showToast(`${MU.deletingId.length} users were removed.`, "success");
    } else {
      await LPSApi.deleteUser(MU.deletingId);
      showToast(`${MU.deletingName} was removed.`, "success");
    }
    MU.selectedIds.clear();
    closeDeleteUserModal();
    loadUsers();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    clearButtonLoading(btn);
  }
}
