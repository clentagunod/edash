// @ts-nocheck -- ported from the original site; behavior preserved, not yet fully typed.
import { canManageLearners, isTeacher } from './app-config';
import { fsGetPromotionConfiguration, fsGetSections } from './firestore-api';
import { getSchoolStructureConfig } from './school-structure-store';
import { PROGRESSION_KEPT, PROGRESSION_RESET, progressionResetFields } from './learner-progression';
import { collectDocumentStatusFields, DOCUMENT_STATUS_FIELDS, renderDocumentStatusFields } from './document-status';
import { LPSApi } from './sheets-api';
import { getSelectedSchoolYear, initYearSwitcher } from './school-year';
import { appDateInputValue, escapeHtml, renderShell, showToast } from './shell';
import { Icon } from './icons';
import { paginationPageNumbers } from './app-config';
import { debounce } from './learner-list';
import { compareLearnersBySurname, formatLearnerName, formatLearnerNameSurnameFirst } from './learner-sorting';
import { tableLoadingRows } from "./loading-placeholders";

export let promotionRecords = [];
export let promotionPage = 1;
export const PROMOTION_PAGE_SIZE = 15;
export let promotionTargetYears = [];
export let promotionAccessEnabled = true;
let promotionSections = [];
let promotionRecord = null;
let progressionMode = "promotion";

const PROMOTION_SYSTEM_FIELDS = new Set([
  "learnerId", "name", "gradeLevel", "section", "age", "schoolYear", "dateAdded",
  "enrollmentStatus", "eosyStatus", "transferType", "transferIn", "transferOut",
  "transferSchool", "transferSchoolId", "transferSchoolAddress", "transferSchoolZipCode", "transferDate", "transferReason", "transferNotes",
  "progressionSourceSchoolYear", "progressionType", "__studentImportId", "__attendanceImportId",
  "teacherComments", "attendance", "sf10Email", "anecdotalRecords", "extra", "programTags",
  "is4Ps", "isIP", "isSNED", "isARAL", "isMuslim", "bosyBmi", "mosyBmi", "eosyBmi",
  ...DOCUMENT_STATUS_FIELDS,
]);
// Shown first, in this order, as the learner's identity and contact details.
const PROMOTION_DETAIL_FIELDS = [
  { field: "lastName", label: "Last name" }, { field: "firstName", label: "First name" },
  { field: "middleName", label: "Middle name" }, { field: "suffix", label: "Suffix" },
  { field: "gender", label: "Sex", options: ["Male", "Female"] }, { field: "birthDate", label: "Birthdate", type: "date" },
  { field: "guardian", label: "Parent / guardian" }, { field: "contact", label: "Contact number", type: "tel" },
];
let promotionPrograms = [];
let promotionFieldDefinitions = [];

export async function initPromotion() {
  progressionMode = "promotion";
  await initProgressionPage();
}

export async function initRetention() {
  progressionMode = "retention";
  await initProgressionPage();
}

async function initProgressionPage() {
  const isRetention = progressionMode === "retention";
  const label = isRetention ? "Retention" : "Promotion";
  renderShell(progressionMode, label);
  const notice = document.getElementById("promotionAccessNotice");
  const header = document.querySelector(".page-header h1");
  const description = document.querySelector(".page-header .desc");
  const panelHeader = document.querySelector(".panel-header h3");
  if (header) header.textContent = label;
  if (description) description.textContent = isRetention
    ? "Place retained learners in the same grade in a configured succeeding school year."
    : "Promote learners marked as promoted into a configured succeeding school year.";
  if (panelHeader) panelHeader.textContent = `${isRetention ? "Retained" : "Promoted"} learners`;
  const search = document.getElementById("promotionSearch");
  if (search) search.placeholder = "Search learner or LRN...";
  if (notice) {
    notice.hidden = true;
    notice.classList.remove("is-error");
  }
  promotionRecords = [];
  promotionAccessEnabled = canManageLearners();
  if (!promotionAccessEnabled) {
    notice.hidden = false;
    notice.textContent = `Your account does not have permission to use student ${isRetention ? "retention" : "promotion"}.`;
  }
  if (isTeacher()) {
    try {
      const configuration = await fsGetPromotionConfiguration();
      promotionAccessEnabled = configuration.canPromoteStudents;
      if (!promotionAccessEnabled) {
        notice.hidden = false;
        notice.textContent = `Student ${isRetention ? "retention" : "promotion"} is disabled for teachers. Contact the school administrator to enable it.`;
      }
    } catch (error) {
      promotionAccessEnabled = false;
      notice.hidden = false;
      notice.textContent = `Promotion and retention permission could not be verified: ${error.message || "Unknown error"}`;
      notice.classList.add("is-error");
    }
  }
  try {
    promotionTargetYears = (await LPSApi.getSchoolYears()).filter((year) => /^\d{4}-\d{4}$/.test(year.schoolYear));
  } catch (error) {
    notice.hidden = false;
    notice.textContent = `School-year options could not be loaded: ${error.message || "Unknown error"}`;
    notice.classList.add("is-error");
    promotionTargetYears = [];
  }
  document.getElementById("promotionSearch")?.addEventListener("input", debounce(() => {
    promotionPage = 1;
    renderPromotion();
  }, 200));
  await initYearSwitcher(loadPromotion);
}

export async function loadPromotion(schoolYear) {
  const body = document.getElementById("promotionTableBody");
  if (body) body.innerHTML = tableLoadingRows(6, `Loading ${progressionMode === "retention" ? "retained" : "promoted"} learners…`);
  promotionPage = 1;
  try {
    promotionRecords = await LPSApi.getPromotionCandidates(schoolYear, progressionMode === "retention" ? "Retained" : "Promoted");
    renderPromotion();
  } catch (error) {
    promotionRecords = [];
    if (body) body.innerHTML = `<tr><td colspan="6" class="state-row error">${escapeHtml(error.message || `Unable to load ${progressionMode === "retention" ? "retained" : "promoted"} learners.`)}</td></tr>`;
    renderPromotionSummary([]);
  }
}

export function promotionFilteredRecords(records = promotionRecords) {
  const query = String(document.getElementById("promotionSearch")?.value || "").trim().toLowerCase();
  return records.filter((record) => !query || `${formatLearnerNameSurnameFirst(record)} ${formatLearnerName(record)} ${record.learnerId || ""} ${record.gradeLevel || ""} ${record.section || ""}`.toLowerCase().includes(query))
    .sort(compareLearnersBySurname);
}

export function renderPromotion() {
  const body = document.getElementById("promotionTableBody");
  if (!body) return;
  const records = promotionFilteredRecords();
  renderPromotionSummary(records);
  const resultCount = document.getElementById("promotionResultCount");
  if (resultCount) resultCount.textContent = `${records.length.toLocaleString()} learner${records.length === 1 ? "" : "s"}`;
  if (!records.length) {
    body.innerHTML = `<tr><td colspan="6" class="state-row">No ${progressionMode === "retention" ? "retained" : "promoted"} learners found for this school year.</td></tr>`;
    renderPromotionPagination(0);
    return;
  }
  const pageCount = Math.max(1, Math.ceil(records.length / PROMOTION_PAGE_SIZE));
  promotionPage = Math.min(promotionPage, pageCount);
  const pageRecords = records.slice((promotionPage - 1) * PROMOTION_PAGE_SIZE, promotionPage * PROMOTION_PAGE_SIZE);
  body.innerHTML = pageRecords.map((record) => `
    <tr>
      <td>${escapeHtml(record.learnerId || "—")}</td>
      <td class="cell-name">${escapeHtml(formatLearnerNameSurnameFirst(record, "—"))}</td>
      <td>${escapeHtml([record.gradeLevel, record.section].filter(Boolean).join(" · ") || "—")}</td>
      <td>${escapeHtml(record.age ?? "—")}</td>
      <td><strong>${escapeHtml(record.eosyStatus || (progressionMode === "retention" ? "Retained" : "Promoted"))}</strong></td>
      <td><button class="btn btn-primary promotion-action" type="button" aria-label="${progressionMode === "retention" ? "Retain" : "Promote"} ${escapeHtml(formatLearnerName(record, "learner"))} in the succeeding school year" data-promotion-select="${escapeHtml(record.learnerId)}" ${promotionAccessEnabled ? "" : "disabled"}><span>${progressionMode === "retention" ? "Retain" : "Promote"}</span>${Icon.arrowRight}</button></td>
    </tr>`).join("");
  body.querySelectorAll("[data-promotion-select]").forEach((button) => button.addEventListener("click", () => {
    const record = promotionRecords.find((item) => item.learnerId === button.dataset.promotionSelect);
    if (record) void openPromotionForm(record);
  }));
  renderPromotionPagination(records.length, pageCount);
}

export function renderPromotionSummary(records = []) {
  const summary = document.getElementById("promotionSummary");
  if (summary) summary.innerHTML = `<div class="stat-pill"><strong>${records.length.toLocaleString()}</strong>${progressionMode === "retention" ? "Retained learners" : "Promoted learners"}</div>`;
}

export function renderPromotionPagination(total, pageCount = Math.max(1, Math.ceil(total / PROMOTION_PAGE_SIZE))) {
  const info = document.getElementById("promotionPageInfo");
  const buttons = document.getElementById("promotionPagerBtns");
  if (!info || !buttons) return;
  info.textContent = total ? `${(promotionPage - 1) * PROMOTION_PAGE_SIZE + 1}-${Math.min(promotionPage * PROMOTION_PAGE_SIZE, total)} of ${total}` : "0 learners";
  const pages = paginationPageNumbers(promotionPage, pageCount);
  buttons.innerHTML = `<button type="button" aria-label="Previous page" ${promotionPage === 1 ? "disabled" : ""}>‹</button>${pages.map((page) => `<button type="button" class="${page === promotionPage ? "is-active" : ""}" data-page="${page}">${page}</button>`).join("")}<button type="button" aria-label="Next page" ${promotionPage === pageCount ? "disabled" : ""}>›</button>`;
  [...buttons.children].forEach((button, index) => {
    if (!button.disabled) button.addEventListener("click", () => {
      promotionPage = button.dataset.page ? Number(button.dataset.page) : index === 0 ? promotionPage - 1 : promotionPage + 1;
      renderPromotion();
    });
  });
}

export async function openPromotionForm(record) {
  const sourceYear = getSelectedSchoolYear();
  const sourceStartYear = Number(sourceYear.slice(0, 4));
  const laterYears = promotionTargetYears
    .map((year) => year.schoolYear)
    .filter((year) => Number(year.slice(0, 4)) > sourceStartYear)
    .sort((a, b) => Number(a.slice(0, 4)) - Number(b.slice(0, 4)));
  if (!laterYears.length) {
    showToast(`Create and configure a succeeding school year before ${progressionMode === "retention" ? "placing retained learners" : "promoting learners"}.`, "error");
    return;
  }

  promotionRecord = record;
  ensurePromotionModal();
  const isRetention = progressionMode === "retention";
  const targetYear = laterYears[0];
  const yearSelect = document.getElementById("promotionTargetYear");
  yearSelect.innerHTML = laterYears.map((year) => `<option value="${escapeHtml(year)}">${escapeHtml(year)}</option>`).join("");
  const name = formatLearnerName(record, "Learner");
  document.getElementById("promotionLearnerName").textContent = name;
  document.getElementById("promotionLearnerId").textContent = record.learnerId ? `LRN ${record.learnerId}` : "";
  document.getElementById("promotionLearnerInitials").textContent = learnerInitials(record, name);
  document.getElementById("promotionRouteFromYear").textContent = sourceYear;
  document.getElementById("promotionRouteFromPlacement").textContent = [record.gradeLevel, record.section].filter(Boolean).join(" · ") || "—";
  document.getElementById("promotionModeBadge").textContent = isRetention ? "Retention" : "Promotion";
  // Without the school's program and field settings, tags and custom fields
  // are kept exactly as they are; a failed load never clears them.
  let configurationError = "";
  try {
    const configuration = await getSchoolStructureConfig();
    promotionPrograms = configuration.programs || [];
    promotionFieldDefinitions = configuration.learnerFields || [];
  } catch (error) {
    promotionPrograms = [];
    promotionFieldDefinitions = [];
    configurationError = error?.message || "Unknown error";
  }
  renderPromotionEditableFields(record);
  renderPromotionPrograms(record, configurationError);
  renderPromotionExtraFields(record);
  renderDocumentStatusFields(document.getElementById('promotionDocumentFields'), {}, 'promotion');
  yearSelect.value = targetYear;
  await loadPromotionTargetStructure(targetYear, record);
  const gradeLabel = document.querySelector('label[for="promotionGradeLevel"]');
  if (gradeLabel) gradeLabel.textContent = isRetention ? "Grade (stays the same)" : "Target grade";
  document.getElementById("promotionModalTitle").textContent = isRetention ? "Retain learner" : "Promote learner";
  document.getElementById("promotionSubmit").textContent = isRetention ? "Retain learner" : "Promote learner";
  updatePromotionRoute();
  document.getElementById("promotionModalBackdrop").classList.add("is-open");
  document.getElementById("promotionTargetYear")?.focus();
}

function learnerInitials(record, name) {
  const letters = [record.firstName, record.lastName].map((part) => String(part || "").trim()[0]).filter(Boolean);
  return (letters.length ? letters.join("") : String(name || "?").trim().slice(0, 2)).toUpperCase();
}

function updatePromotionRoute() {
  const year = document.getElementById("promotionTargetYear")?.value || "—";
  const grade = document.getElementById("promotionGradeLevel")?.value;
  const section = document.getElementById("promotionSection")?.value;
  document.getElementById("promotionRouteToYear").textContent = year;
  document.getElementById("promotionRouteToPlacement").textContent = [grade, section].filter(Boolean).join(" · ") || "Choose grade and section";
}

function ensurePromotionModal() {
  if (document.getElementById("promotionModalBackdrop")) return;
  const listItems = (items) => items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-backdrop" id="promotionModalBackdrop">
      <div class="modal promotion-modal" role="dialog" aria-modal="true" aria-labelledby="promotionModalTitle">
        <div class="modal-header promotion-modal-header">
          <div><span class="promotion-mode-badge" id="promotionModeBadge">Promotion</span><h3 id="promotionModalTitle">Promote learner</h3></div>
          <button class="modal-close" type="button" id="promotionModalClose" aria-label="Close">×</button>
        </div>
        <form id="promotionForm">
          <div class="modal-body promotion-modal-body">
            <section class="promotion-hero" aria-label="Learner and school-year move">
              <div class="promotion-learner">
                <span class="promotion-avatar" id="promotionLearnerInitials" aria-hidden="true"></span>
                <div><strong id="promotionLearnerName"></strong><span id="promotionLearnerId"></span></div>
              </div>
              <ol class="promotion-route">
                <li class="promotion-route-stop"><span>From</span><strong id="promotionRouteFromYear"></strong><small id="promotionRouteFromPlacement"></small></li>
                <li class="promotion-route-arrow" aria-hidden="true">${Icon.arrowRight}</li>
                <li class="promotion-route-stop is-target"><span>To</span><strong id="promotionRouteToYear"></strong><small id="promotionRouteToPlacement"></small></li>
              </ol>
            </section>
            <p id="promotionStructureNotice" class="form-alert" role="status" hidden></p>
            <fieldset class="promotion-section">
              <legend>Placement</legend>
              <div class="field-grid">
                <div class="field"><label for="promotionTargetYear">Succeeding school year</label><select id="promotionTargetYear" required></select></div>
                <div class="field"><label for="promotionGradeLevel">Target grade</label><select id="promotionGradeLevel" required></select></div>
                <div class="field"><label for="promotionSection">Target section</label><select id="promotionSection" required></select></div>
                <div class="field"><label for="promotionAge">Age</label><input id="promotionAge" type="number" min="0" max="120" step="1" inputmode="numeric" required /></div>
              </div>
            </fieldset>
            <fieldset class="promotion-section">
              <legend>Learner details</legend>
              <p class="promotion-section-hint">Updates apply only to the succeeding-year record. The current record stays unchanged.</p>
              <div class="field-grid" id="promotionEditableFields"></div>
            </fieldset>
            <fieldset class="promotion-section">
              <legend>Program tagging</legend>
              <p class="promotion-section-hint">Program tags carry over. Change them here or later in Edit learner.</p>
              <div id="promotionPrograms"></div>
            </fieldset>
            <fieldset class="promotion-section" id="promotionExtraSection" hidden>
              <legend>Additional fields</legend>
              <div class="field-grid" id="promotionExtraFields"></div>
            </fieldset>
            <section class="promotion-carryover" aria-label="What carries over to the succeeding school year">
              <div class="promotion-carryover-col is-kept"><h4>Carries over</h4><ul>${listItems(PROGRESSION_KEPT)}</ul></div>
              <div class="promotion-carryover-col is-reset"><h4>Starts fresh</h4><ul>${listItems(PROGRESSION_RESET)}</ul></div>
            </section>
            <div class="promotion-section promotion-documents" id="promotionDocumentFields"></div>
          </div>
          <div class="modal-footer promotion-modal-footer"><button class="btn btn-secondary" type="button" id="promotionModalCancel">Cancel</button><button class="btn btn-primary" type="submit" id="promotionSubmit">Promote learner</button></div>
        </form>
      </div>
    </div>`);

  const close = () => document.getElementById("promotionModalBackdrop").classList.remove("is-open");
  document.getElementById("promotionModalClose").addEventListener("click", close);
  document.getElementById("promotionModalCancel").addEventListener("click", close);
  document.getElementById("promotionModalBackdrop").addEventListener("click", (event) => {
    if (event.target.id === "promotionModalBackdrop") close();
  });
  document.getElementById("promotionModalBackdrop").addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });
  document.getElementById("promotionTargetYear").addEventListener("change", async (event) => {
    await loadPromotionTargetStructure(event.currentTarget.value, promotionRecord);
    updatePromotionRoute();
  });
  document.getElementById("promotionGradeLevel").addEventListener("change", () => { renderPromotionSectionOptions(); updatePromotionRoute(); });
  document.getElementById("promotionSection").addEventListener("change", updatePromotionRoute);
  document.getElementById("promotionForm").addEventListener("submit", submitPromotion);
}

function promotionInput(field, label, value, { type = "text", options = null, dataset = "data-promotion-field", required = false } = {}) {
  const fieldId = `${dataset === "data-promotion-extra" ? "promotionExtra" : "promotionField"}_${String(field).replace(/[^A-Za-z0-9_-]/g, "_")}`;
  const attributes = `id="${escapeHtml(fieldId)}" ${dataset}="${escapeHtml(field)}"${required ? " required" : ""}`;
  const labelHtml = `<label for="${escapeHtml(fieldId)}">${escapeHtml(label)}</label>`;
  if (type === "boolean") {
    return `<label class="checkbox-tile promotion-check-tile"><input ${attributes} type="checkbox" ${value === true ? "checked" : ""} />${escapeHtml(label)}</label>`;
  }
  if (options) {
    const current = value == null ? "" : String(value);
    const choices = [...new Set([...options, ...(current && !options.includes(current) ? [current] : [])])];
    return `<div class="field">${labelHtml}<select ${attributes}><option value="">Select…</option>${choices.map((option) => `<option value="${escapeHtml(option)}" ${option === current ? "selected" : ""}>${escapeHtml(option)}</option>`).join("")}</select></div>`;
  }
  const inputValue = type === "date" ? appDateInputValue(value) : value ?? "";
  return `<div class="field">${labelHtml}<input ${attributes} type="${type}" value="${escapeHtml(inputValue)}"${type === "number" ? ' step="any"' : ""} /></div>`;
}

const humanizeField = (field) => String(field).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^\w/, (letter) => letter.toUpperCase());

function renderPromotionEditableFields(record) {
  const fieldsContainer = document.getElementById("promotionEditableFields");
  document.getElementById("promotionAge").value = record.age ?? "";
  const skipped = new Set([...PROMOTION_SYSTEM_FIELDS, ...progressionResetFields(record), ...PROMOTION_DETAIL_FIELDS.map(({ field }) => field)]);
  // Older records can carry extra top-level values. Plain values stay editable;
  // structured values are kept as they are instead of being shown as JSON.
  const otherFields = Object.keys(record || {})
    .filter((field) => !skipped.has(field) && !field.startsWith("__") && ["string", "number", "boolean"].includes(typeof record[field]));
  fieldsContainer.innerHTML = [
    ...PROMOTION_DETAIL_FIELDS.map(({ field, label, type, options }) => promotionInput(field, label, record[field], { type, options })),
    ...otherFields.map((field) => promotionInput(field, humanizeField(field), record[field], {
      type: typeof record[field] === "boolean" ? "boolean" : typeof record[field] === "number" ? "number" : field.toLowerCase().includes("date") ? "date" : "text",
    })),
  ].join("");
}

function renderPromotionPrograms(record, configurationError = "") {
  const container = document.getElementById("promotionPrograms");
  if (configurationError) {
    container.innerHTML = `<p class="form-alert" role="status">Program settings could not be loaded (${escapeHtml(configurationError)}). The learner's current program tags will be kept.</p>`;
    return;
  }
  const programs = promotionPrograms.filter((program) => program.active);
  if (!programs.length) {
    container.innerHTML = `<p class="promotion-section-hint">No programs are active for this school.</p>`;
    return;
  }
  const tags = Array.isArray(record.programTags) ? record.programTags : [];
  container.innerHTML = `<div class="checkbox-grid promotion-program-grid">${programs.map((program) => program.legacyField
    ? `<label class="checkbox-tile"><input type="checkbox" data-promotion-legacy-program="${escapeHtml(program.legacyField)}" ${record[program.legacyField] === true ? "checked" : ""} />${escapeHtml(program.label)}</label>`
    : `<label class="checkbox-tile"><input type="checkbox" data-promotion-program-id="${escapeHtml(program.id)}" ${tags.includes(program.id) ? "checked" : ""} />${escapeHtml(program.label)}</label>`).join("")}</div>`;
}

function renderPromotionExtraFields(record) {
  const section = document.getElementById("promotionExtraSection");
  const container = document.getElementById("promotionExtraFields");
  const extra = record.extra && typeof record.extra === "object" && !Array.isArray(record.extra) ? record.extra : {};
  const definitions = promotionFieldDefinitions.filter((definition) => definition.active);
  const inactive = new Set(promotionFieldDefinitions.filter((definition) => !definition.active).map((definition) => definition.id));
  const ids = [...new Set([...definitions.map((definition) => definition.id), ...Object.keys(extra)])]
    .filter((id) => !inactive.has(id) && (definitions.some((definition) => definition.id === id) || ["string", "number", "boolean"].includes(typeof extra[id])));
  section.hidden = !ids.length;
  container.innerHTML = ids.map((id) => {
    const definition = definitions.find((item) => item.id === id);
    const isSelect = definition?.type === "select";
    const type = isSelect ? "text" : definition?.type || (typeof extra[id] === "boolean" ? "boolean" : typeof extra[id] === "number" ? "number" : "text");
    return promotionInput(id, definition?.label || humanizeField(id), extra[id], {
      type, options: isSelect ? definition.options : null, dataset: "data-promotion-extra", required: !!definition?.required && type !== "boolean",
    });
  }).join("");
}

function collectPromotionPrograms(record) {
  const result = {};
  document.querySelectorAll("[data-promotion-legacy-program]").forEach((input) => { result[input.dataset.promotionLegacyProgram] = input.checked; });
  const shown = [...document.querySelectorAll("[data-promotion-program-id]")];
  if (shown.length) {
    // Tags of inactive or removed programs are not shown and stay unchanged.
    const shownIds = new Set(shown.map((input) => input.dataset.promotionProgramId));
    const original = Array.isArray(record.programTags) ? record.programTags : [];
    result.programTags = [...new Set([
      ...original.filter((id) => !shownIds.has(id)),
      ...shown.filter((input) => input.checked).map((input) => input.dataset.promotionProgramId),
    ])];
  }
  return result;
}

function collectPromotionExtraFields(record) {
  const inputs = [...document.querySelectorAll("[data-promotion-extra]")];
  if (!inputs.length) return {};
  const extra = { ...(record.extra && typeof record.extra === "object" && !Array.isArray(record.extra) ? record.extra : {}) };
  for (const input of inputs) {
    const field = input.dataset.promotionExtra;
    extra[field] = input.type === "checkbox" ? input.checked : input.type === "number" ? (input.value === "" ? "" : Number(input.value)) : input.value.trim();
  }
  return { extra };
}

async function loadPromotionTargetStructure(schoolYear, record) {
  const notice = document.getElementById("promotionStructureNotice");
  const gradeSelect = document.getElementById("promotionGradeLevel");
  const sectionSelect = document.getElementById("promotionSection");
  notice.hidden = true;
  gradeSelect.disabled = true;
  sectionSelect.disabled = true;
  try {
    promotionSections = await fsGetSections(schoolYear);
    const gradeLevels = [...new Set(promotionSections.map((section) => String(section.gradeLevel || "").trim()).filter(Boolean))];
    if (!gradeLevels.length) {
      notice.hidden = false;
      notice.textContent = `${schoolYear} has no configured grade and section structure. Ask an administrator to configure the school year first.`;
      gradeSelect.innerHTML = `<option value="">No configured grades</option>`;
      sectionSelect.innerHTML = `<option value="">No configured sections</option>`;
      return;
    }
    const suggestedGrade = suggestedPromotionGrade(record.gradeLevel);
    const retainedGrade = gradeLevels.find((grade) => normalizeGrade(grade) === normalizeGrade(record.gradeLevel));
    const selectedGrade = progressionMode === "retention"
      ? retainedGrade || ""
      : gradeLevels.includes(record.gradeLevel) ? record.gradeLevel
        : gradeLevels.includes(suggestedGrade) ? suggestedGrade : gradeLevels[0];
    gradeSelect.innerHTML = gradeLevels.map((grade) => `<option value="${escapeHtml(grade)}">${escapeHtml(grade)}</option>`).join("");
    if (selectedGrade) gradeSelect.value = selectedGrade;
    if (progressionMode === "retention" && !retainedGrade) {
      notice.hidden = false;
      notice.textContent = `The learner's current grade (${record.gradeLevel || "unknown"}) is not configured in ${schoolYear}. Configure that grade before assigning a section.`;
      gradeSelect.innerHTML = `<option value="">Current grade is not configured</option>`;
    }
    gradeSelect.disabled = progressionMode === "retention" || !selectedGrade;
    renderPromotionSectionOptions(record.section);
  } catch (error) {
    notice.hidden = false;
    notice.textContent = `Unable to load target-year structure: ${error.message || "Unknown error"}`;
    notice.classList.add("is-error");
  }
}

function normalizeGrade(value) {
  const grade = String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
  if (["kinder", "kindergarten", "kg", "0"].includes(grade)) return "kinder";
  const match = grade.match(/^grade\s*(\d+)$/) || grade.match(/^(\d+)$/);
  return match ? `grade ${Number(match[1])}` : grade;
}

function suggestedPromotionGrade(value) {
  const grade = String(value || "").trim();
  if (/^kinder$/i.test(grade)) return "Grade 1";
  const match = grade.match(/^Grade\s+(\d+)$/i);
  return match ? `Grade ${Number(match[1]) + 1}` : "";
}

function renderPromotionSectionOptions(suggestedSection = "") {
  const grade = document.getElementById("promotionGradeLevel").value;
  const select = document.getElementById("promotionSection");
  const sections = promotionSections.filter((section) => normalizeGrade(section.gradeLevel) === normalizeGrade(grade));
  select.innerHTML = sections.length
    ? sections.map((section) => `<option value="${escapeHtml(section.section)}">${escapeHtml(section.section)}</option>`).join("")
    : `<option value="">No configured sections</option>`;
  if (sections.length && sections.some((section) => section.section === suggestedSection)) select.value = suggestedSection;
  select.disabled = !sections.length;
}

async function submitPromotion(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!promotionRecord || !form.reportValidity()) return;
  const button = document.getElementById("promotionSubmit");
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = progressionMode === "retention" ? "Retaining…" : "Promoting…";
  try {
    const updatedLearner = { ...promotionRecord, age: Number(document.getElementById("promotionAge").value) };
    document.querySelectorAll("[data-promotion-field]").forEach((input) => {
      const field = input.dataset.promotionField;
      if (input.type === "checkbox") updatedLearner[field] = input.checked;
      else if (input.type === "number") updatedLearner[field] = input.value === "" ? "" : Number(input.value);
      else updatedLearner[field] = input.value.trim();
    });
    Object.assign(updatedLearner, collectPromotionPrograms(promotionRecord));
    Object.assign(updatedLearner, collectPromotionExtraFields(promotionRecord));
    Object.assign(updatedLearner, collectDocumentStatusFields(document.getElementById('promotionDocumentFields')));
    updatedLearner.gradeLevel = progressionMode === "retention"
      ? promotionRecord.gradeLevel
      : document.getElementById("promotionGradeLevel").value;
    updatedLearner.section = document.getElementById("promotionSection").value;
    await LPSApi.promoteLearner(getSelectedSchoolYear(), document.getElementById("promotionTargetYear").value, promotionRecord.learnerId, updatedLearner, progressionMode);
    document.getElementById("promotionModalBackdrop").classList.remove("is-open");
    showToast(`${formatLearnerName(promotionRecord)} was ${progressionMode === "retention" ? "retained in" : "promoted to"} ${updatedLearner.gradeLevel} · ${updatedLearner.section}.`, "success");
    await loadPromotion(getSelectedSchoolYear());
  } catch (error) {
    showToast(error.message || `Learner ${progressionMode} failed.`, "error");
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}
