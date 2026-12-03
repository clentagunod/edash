// @ts-nocheck -- ported from the original site; behavior preserved, not yet fully typed.
import { LPSApi } from './sheets-api';
import { requireAuth } from './auth';
import { APP_CONFIG, paginationPageNumbers } from './app-config';
import { getSelectedSchoolYear, initYearSwitcher } from './school-year';
import { escapeHtml, renderShell } from './shell';
import { compareProfileLearners, formatLearnerName, formatProfileLearnerName } from './learner-sorting';
import { rememberFilterControls, restoreFilterControls } from './preference-runtime';
import { initProfileSortControls } from './profile-list-sorting';
import { tableLoadingRows } from "./loading-placeholders";
import { displayLearnerStatus, dropoutTerms } from "./dropout-terms";

const DROPOUT = dropoutTerms(APP_CONFIG.schoolType);

export let EOSY_REPORT_DATA = null;
export let EOSY_REPORT_PAGE = 1;
export const EOSY_REPORT_PAGE_SIZE = 25;
const eosyFilterIds = ['eosyStatusFilter', 'eosyGradeFilter', 'eosySearch', 'eosySort', 'eosySortDirection'];

export function renderEosyPagination(total, page, onPageChange) {
  const pageCount = Math.max(1, Math.ceil(total / EOSY_REPORT_PAGE_SIZE));
  const info = document.getElementById("eosyPageInfo");
  const buttons = document.getElementById("eosyPagerBtns");
  if (!info || !buttons) return;
  info.textContent = total ? `${(page - 1) * EOSY_REPORT_PAGE_SIZE + 1}-${Math.min(page * EOSY_REPORT_PAGE_SIZE, total)} of ${total}` : "0 learners";
  const pageNumbers = paginationPageNumbers(page, pageCount);
  buttons.innerHTML = `<button type="button" aria-label="Previous page" ${page === 1 ? "disabled" : ""}>‹</button>${pageNumbers.map((value) => value === "..." ? `<span class="pager-ellipsis">…</span>` : `<button type="button" class="${value === page ? "is-active" : ""}" data-page="${value}">${value}</button>`).join("")}<button type="button" aria-label="Next page" ${page === pageCount ? "disabled" : ""}>›</button>`;
  [...buttons.children].forEach((button, index) => { if (!button.disabled && !button.classList.contains("pager-ellipsis")) button.addEventListener("click", () => onPageChange(button.dataset.page ? Number(button.dataset.page) : index === 0 ? page - 1 : page + 1)); });
}

export async function initEosyReport() {
  renderShell("eosy", "EOSY Status Report");
  ["eosyStatusFilter", "eosyGradeFilter", "eosySearch"].forEach((id) => document.getElementById(id)?.addEventListener("input", () => { EOSY_REPORT_PAGE = 1; renderEosyReport(); }));
  initProfileSortControls('eosy', () => { EOSY_REPORT_PAGE = 1; renderEosyReport(); });
  await initYearSwitcher(loadEosyReport);
}

export async function loadEosyReport(schoolYear) {
  restoreFilterControls(`eosy:${schoolYear}`, eosyFilterIds);
  initProfileSortControls('eosy', () => { EOSY_REPORT_PAGE = 1; renderEosyReport(); });
  EOSY_REPORT_PAGE = 1;
  const body = document.getElementById("eosyStatusTableBody");
  body.innerHTML = tableLoadingRows(5, "Loading EOSY report...");
  try {
    EOSY_REPORT_DATA = await LPSApi.getReportsData(schoolYear);
    document.getElementById("eosyDemoBanner").style.display = "none";
    renderEosyReport();
  } catch (error) {
    body.innerHTML = `<tr><td colspan="5" class="state-row error">${escapeHtml(error.message || "Unable to load EOSY report.")}</td></tr>`;
  }
}

export function renderEosyReport() {
  rememberFilterControls(`eosy:${getSelectedSchoolYear()}`, eosyFilterIds);
  const data = EOSY_REPORT_DATA || { learners: [] };
  const query = document.getElementById("eosySearch")?.value.trim().toLowerCase() || "";
  const status = document.getElementById("eosyStatusFilter")?.value || "";
  const grade = document.getElementById("eosyGradeFilter")?.value || "";
  const sortField = document.getElementById('eosySort')?.value || 'name';
  const sortDirection = document.getElementById('eosySortDirection')?.value || 'asc';
  const rows = data.learners.filter((learner) => {
    const name = formatLearnerName(learner);
    const haystack = `${name} ${formatProfileLearnerName(learner)} ${learner.name || ""} ${learner.learnerId || ""} ${learner.section || ""}`.toLowerCase();
    return learner.eosyStatus && (!status || learner.eosyStatus === status) && (!grade || learner.gradeLevel === grade) && (!query || haystack.includes(query));
  }).sort((a, b) => compareProfileLearners(a, b, sortField, sortDirection));
  const pageCount = Math.max(1, Math.ceil(rows.length / EOSY_REPORT_PAGE_SIZE));
  EOSY_REPORT_PAGE = Math.min(EOSY_REPORT_PAGE, pageCount);
  const visible = rows.slice((EOSY_REPORT_PAGE - 1) * EOSY_REPORT_PAGE_SIZE, EOSY_REPORT_PAGE * EOSY_REPORT_PAGE_SIZE);
  document.getElementById("eosyResultCount").textContent = `${rows.length} learner${rows.length === 1 ? "" : "s"}`;
  document.getElementById("eosyStatusTableBody").innerHTML = visible.length ? visible.map((learner) => `<tr><td>${escapeHtml(learner.learnerId || "—")}</td><td class="cell-name">${escapeHtml(formatProfileLearnerName(learner, "—"))}</td><td>${escapeHtml(learner.gradeLevel || "—")}</td><td>${escapeHtml(learner.section || "—")}</td><td><strong>${escapeHtml(displayLearnerStatus(learner.eosyStatus, DROPOUT))}</strong></td></tr>`).join("") : `<tr><td colspan="5" class="state-row">No EOSY statuses recorded.</td></tr>`;
  renderEosyPagination(rows.length, EOSY_REPORT_PAGE, (page) => { EOSY_REPORT_PAGE = page; renderEosyReport(); });
}
