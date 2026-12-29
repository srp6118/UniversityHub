import {
  OPPORTUNITY_TYPE_LABELS,
  explainOpportunityMatch,
} from "../supabase/functions/_shared/opportunity-domain.js";

const PAGE_SIZE = 24;
const DEFAULT_SORT = "uk_first";
const APPLICATION_STATUSES = [
  ["saved", "Saved"],
  ["planning", "Planning to apply"],
  ["started", "Application started"],
  ["applied", "Applied"],
  ["assessment", "Assessment"],
  ["interview", "Interview"],
  ["offer", "Offer"],
  ["unsuccessful", "Unsuccessful"],
  ["withdrawn", "Withdrawn"],
];
const ALERT_FREQUENCIES = new Set([
  "hourly",
  "daily",
  "every_2_days",
  "every_3_days",
  "weekly",
  "every_2_weeks",
  "monthly",
  "off",
]);
const SAFE_JOB_BOARD_HOSTS = new Set([
  "boards.greenhouse.io",
  "job-boards.greenhouse.io",
  "jobs.lever.co",
  "jobs.eu.lever.co",
  "jobs.ashbyhq.com",
]);

function createText(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  return element;
}

function safeJobBoardUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !SAFE_JOB_BOARD_HOSTS.has(url.hostname.toLowerCase())
    ) return null;
    return url.href;
  } catch {
    return null;
  }
}

function formatDate(value, options = { dateStyle: "medium" }) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, options).format(date);
}

function errorText(error) {
  if (error?.code === "PGRST202" || error?.code === "PGRST205" || error?.code === "42P01") {
    return "Apply the opportunity discovery migration in Supabase before using this feature.";
  }
  if (error?.message) return error.message;
  return "Please try again.";
}

async function responseErrorDetails(error) {
  const response = error?.context;
  if (!response || typeof response.json !== "function") return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function dateUntil(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const deadline = new Date(`${value}T00:00:00`);
  if (Number.isNaN(deadline.getTime())) return null;
  return Math.round((deadline.getTime() - today.getTime()) / 86_400_000);
}

function opportunityStatusLabel(value) {
  return OPPORTUNITY_TYPE_LABELS[value] || "Type not specified";
}

function publishedSalaryLabel(opportunity) {
  if (opportunity.compensation_text) return opportunity.compensation_text;
  const amounts = [opportunity.salary_min_gbp, opportunity.salary_max_gbp]
    .filter((amount) => typeof amount === "number" && Number.isFinite(amount))
    .map((amount) => new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: "GBP",
      maximumFractionDigits: 2,
    }).format(amount));
  if (amounts.length === 2 && amounts[0] !== amounts[1]) {
    return `Published salary: ${amounts[0]}–${amounts[1]}`;
  }
  if (amounts.length) return `Published salary: ${amounts[0]}`;
  if (opportunity.paid === true) return "Paid; amount unknown";
  if (opportunity.paid === false) return "Unpaid / voluntary";
  return "Compensation unknown";
}

function parseLocationList(value) {
  return [...new Set(String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 20))];
}

export function initializeWorkExperience({
  supabase,
  getCurrentUserId,
  getCurrentUserEmail,
  getIsModerator,
  refreshCalendar,
}) {
  const list = document.querySelector("#opportunity-list");
  const empty = document.querySelector("#opportunity-empty");
  const savedList = document.querySelector("#opportunity-saved-list");
  const savedEmpty = document.querySelector("#opportunity-saved-empty");
  const applicationList = document.querySelector("#opportunity-application-list");
  const applicationEmpty = document.querySelector("#opportunity-application-empty");
  const searchesList = document.querySelector("#opportunity-saved-search-list");
  const searchesEmpty = document.querySelector("#opportunity-searches-empty");
  const filterForm = document.querySelector("#opportunity-filter-form");
  const alertForm = document.querySelector("#opportunity-alert-form");
  const alertSearch = document.querySelector("#opportunity-alert-search");
  const feedback = document.querySelector("#opportunity-feedback");
  const updatedLabel = document.querySelector("#opportunities-updated");
  const loadMoreButton = document.querySelector("#opportunity-load-more");
  const adminPanel = document.querySelector("#opportunity-admin-panel");
  const mfaPanel = document.querySelector("#opportunity-mfa-panel");
  const mfaStatus = document.querySelector("#opportunity-mfa-status");
  const mfaEnrollButton = document.querySelector("#opportunity-mfa-enroll");
  const mfaEnrollment = document.querySelector("#opportunity-mfa-enrollment");
  const mfaSecret = document.querySelector("#opportunity-mfa-secret");
  const mfaCode = document.querySelector("#opportunity-mfa-code");
  const mfaVerifyButton = document.querySelector("#opportunity-mfa-verify");
  const mfaCancelButton = document.querySelector("#opportunity-mfa-cancel");
  const mfaMessage = document.querySelector("#opportunity-mfa-message");
  let userId = null;
  let requestVersion = 0;
  let activeTab = "discover";
  let browseSort = DEFAULT_SORT;
  let profile = {};
  let sectorPreferences = [];
  let records = new Map();
  let savedSearches = [];
  let alertPreferences = [];
  let results = [];
  let totalCount = 0;
  let lastVerifiedAt = null;
  let adminData = null;
  let pendingMfaFactorId = null;
  let activeMfaFactorId = null;
  let loading = false;
  let pendingQuery = false;
  let debounceTimer = null;

  function showFeedback(message, kind = "") {
    feedback.textContent = message;
    if (kind) feedback.dataset.kind = kind;
    else delete feedback.dataset.kind;
  }

  function setEmptyState(element, title, description) {
    element.replaceChildren();
    element.append(
      createText("span", "data-empty-icon", "✦"),
      createText("h3", "", title),
      createText("p", "", description),
    );
    element.hidden = false;
  }

  function getFilters() {
    const formData = new FormData(filterForm);
    const typeSelect = filterForm.elements.namedItem("types");
    const selectedTypes = [...typeSelect.selectedOptions].map((option) => option.value);
    const arrangements = [...filterForm.querySelectorAll('input[name="arrangements"]:checked')]
      .map((input) => input.value);
    const filters = {
      types: selectedTypes,
      industries: formData.get("industry") ? [String(formData.get("industry")).trim()] : [],
      locations: parseLocationList(formData.get("locations")),
      arrangements,
      search: String(formData.get("search") ?? "").trim(),
      career_interest: String(formData.get("career_interest") ?? "").trim(),
      study_year: String(formData.get("study_year") ?? "").trim(),
      degree_subject: String(formData.get("degree_subject") ?? "").trim(),
      deadline_days: String(formData.get("deadline_days") ?? ""),
      paid: String(formData.get("paid") ?? ""),
      minimum_salary: String(formData.get("minimum_salary") ?? ""),
      duration: String(formData.get("duration") ?? "").trim(),
      employer: String(formData.get("employer") ?? "").trim(),
      application_status: String(formData.get("application_status") ?? ""),
      sort: String(formData.get("sort") ?? DEFAULT_SORT),
    };
    for (const key of ["search", "career_interest", "study_year", "degree_subject", "deadline_days", "paid", "minimum_salary", "duration", "employer", "application_status"]) {
      if (!filters[key]) delete filters[key];
    }
    return filters;
  }

  function filterIsActive(filters = getFilters()) {
    return Object.entries(filters).some(([key, value]) => {
      if (key === "sort") return false;
      if (Array.isArray(value)) return value.length > 0;
      return Boolean(value);
    });
  }

  function updateStats() {
    const savedCount = [...records.values()].filter((record) => record.saved).length;
    const activeCount = [...records.values()].filter((record) =>
      !["saved", "unsuccessful", "withdrawn"].includes(record.application_status)
    ).length;
    const today = new Date().toISOString().slice(0, 10);
    const upcomingCount = [...records.values()].filter((record) =>
      typeof record.next_action_at === "string" && record.next_action_at >= today
    ).length;
    document.querySelector("#opportunity-saved-count").textContent = String(savedCount);
    document.querySelector("#opportunity-application-count").textContent = String(activeCount);
    document.querySelector("#opportunity-upcoming-count").textContent = String(upcomingCount);
  }

  function showMfaCodeInput(visible) {
    mfaCode.closest(".auth-field").hidden = !visible;
    mfaVerifyButton.hidden = !visible;
  }

  function renderUpdatedAt() {
    updatedLabel.textContent = lastVerifiedAt
      ? `Listings last verified ${formatDate(lastVerifiedAt, { dateStyle: "medium", timeStyle: "short" })}`
      : "No verified listings yet";
  }

  async function loadUserData(requestUserId, version) {
    const [recordResult, searchResult, alertResult, profileResult, sectorResult] = await Promise.all([
      supabase.from("opportunity_user_records")
        .select("user_id, opportunity_id, saved, dismissed, calendar_reminder_enabled, application_status, notes, applied_at, next_action_at, updated_at, created_at")
        .eq("user_id", requestUserId),
      supabase.from("opportunity_saved_searches")
        .select("id, name, filters, created_at, updated_at")
        .eq("user_id", requestUserId)
        .order("updated_at", { ascending: false }),
      supabase.from("opportunity_alert_preferences")
        .select("id, user_id, saved_search_id, enabled, frequency, new_opportunities_only, deadline_reminders, delivery_time, timezone, last_sent_at, next_delivery_at")
        .eq("user_id", requestUserId),
      supabase.from("student_profiles")
        .select("preferred_locations, degree_subject, year_of_study, career_interests, skills, work_arrangements")
        .eq("user_id", requestUserId)
        .maybeSingle(),
      supabase.from("student_sector_preferences")
        .select("sector_name, preference, preference_rank")
        .eq("user_id", requestUserId)
        .order("preference_rank", { ascending: true }),
    ]);
    if (version !== requestVersion || userId !== getCurrentUserId()) return false;
    for (const result of [recordResult, searchResult, alertResult, profileResult, sectorResult]) {
      if (result.error) throw result.error;
    }
    records = new Map((recordResult.data ?? []).map((record) => [record.opportunity_id, record]));
    savedSearches = searchResult.data ?? [];
    alertPreferences = alertResult.data ?? [];
    sectorPreferences = sectorResult.data ?? [];
    profile = {
      ...(profileResult.data ?? {}),
      career_interests: [
        ...(profileResult.data?.career_interests ?? []),
        ...sectorPreferences
          .filter((item) => item.preference !== "excluded")
          .map((item) => item.sector_name),
      ],
    };
    updateStats();
    renderSavedSearches();
    populateAlertSearches();
    renderUpdatedAt();
    return true;
  }

  async function queryOpportunities({ append = false } = {}) {
    if (!supabase || !userId) return;
    if (loading) {
      pendingQuery = true;
      return;
    }
    loading = true;
    loadMoreButton.disabled = true;
    const version = requestVersion;
    if (!append) {
      list.replaceChildren(createText("p", "setup-note", "Loading verified opportunities…"));
      empty.hidden = true;
    }
    try {
      const filters = getFilters();
      const offset = append ? results.length : 0;
      const { data, error } = await supabase.rpc("search_opportunities", {
        p_search: filters.search ?? "",
        p_filters: filters,
        p_limit: PAGE_SIZE,
        p_offset: offset,
      });
      if (error) throw error;
      if (version !== requestVersion || userId !== getCurrentUserId()) return;
      const page = data ?? [];
      results = append ? [...results, ...page] : page;
      totalCount = Number(page[0]?.total_count ?? (append ? totalCount : 0));
      lastVerifiedAt = results
        .map((item) => item.last_verified_at)
        .filter(Boolean)
        .sort((left, right) => new Date(right).getTime() - new Date(left).getTime())[0] ?? null;
      renderUpdatedAt();
      renderFeed();
      document.querySelector("#opportunity-count").textContent = String(totalCount);
      loadMoreButton.hidden = results.length >= totalCount || page.length < PAGE_SIZE;
    } catch (error) {
      if (version === requestVersion && userId === getCurrentUserId()) {
        showFeedback(`Opportunities could not load: ${errorText(error)}`, "error");
        list.replaceChildren();
        setEmptyState(empty, "Verified listings are unavailable", errorText(error));
        loadMoreButton.hidden = true;
      }
    } finally {
      if (version === requestVersion) {
        loading = false;
        loadMoreButton.disabled = false;
        if (pendingQuery && userId === getCurrentUserId()) {
          pendingQuery = false;
          void queryOpportunities();
        }
      }
    }
  }

  function createSourceLink(value, label) {
    const href = safeJobBoardUrl(value);
    if (!href) return null;
    const link = createText("a", "", label);
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  function createOpportunityCard(opportunity, { recommendation = false, application = false } = {}) {
    const card = document.createElement("article");
    card.className = "opportunity-card";
    const record = records.get(opportunity.id);
    const header = document.createElement("div");
    header.className = "opportunity-card-header";
    const badges = document.createElement("div");
    badges.className = "opportunity-card-badges";
    badges.append(createText("span", "opportunity-badge", opportunityStatusLabel(opportunity.opportunity_type)));
    const ageDays = (Date.now() - new Date(opportunity.first_seen_at).getTime()) / 86_400_000;
    if (Number.isFinite(ageDays) && ageDays <= 7) badges.append(createText("span", "opportunity-badge is-new", "New"));
    const deadlineDays = dateUntil(opportunity.application_deadline);
    if (deadlineDays !== null && deadlineDays >= 0 && deadlineDays <= 7) {
      badges.append(createText("span", "opportunity-badge is-deadline", deadlineDays === 0 ? "Closes today" : "Closing soon"));
    }
    if (record && record.application_status !== "saved") {
      const status = APPLICATION_STATUSES.find(([value]) => value === record.application_status)?.[1] ?? "Tracked";
      badges.append(createText("span", "opportunity-badge is-status", status));
    }
    header.append(badges);
    card.append(header);

    card.append(
      createText("p", "opportunity-card-employer", opportunity.employer_name || "Employer not specified"),
      createText("h3", "", opportunity.title || "Opportunity"),
    );
    const details = document.createElement("div");
    details.className = "opportunity-card-details";
    const detailsList = [
      [opportunity.industry, opportunity.industry || "Industry unknown"],
      [opportunity.location, opportunity.location || "Location unknown"],
      [opportunity.work_arrangement !== "unknown", {
        remote: "Remote",
        hybrid: "Hybrid",
        on_site: "On-site",
      }[opportunity.work_arrangement] || "Work arrangement unknown"],
      [opportunity.application_deadline, opportunity.application_deadline
        ? `Deadline ${formatDate(opportunity.application_deadline, { dateStyle: "medium", timeZone: "UTC" })}`
        : "Deadline unknown"],
      [Boolean(opportunity.compensation_text || opportunity.salary_min_gbp !== null || opportunity.salary_max_gbp !== null || opportunity.paid !== null), publishedSalaryLabel(opportunity)],
      [opportunity.duration, opportunity.duration || "Duration unknown"],
    ];
    for (const [known, value] of detailsList) {
      details.append(createText("span", known ? "" : "opportunity-card-unknown", String(value)));
    }
    card.append(details);

    const eligibility = [];
    if (opportunity.eligible_study_years?.length) {
      eligibility.push(`Study years: ${opportunity.eligible_study_years.join(", ")}`);
    } else {
      eligibility.push("Study-year eligibility unknown");
    }
    if (opportunity.degree_requirements) eligibility.push(opportunity.degree_requirements);
    else eligibility.push("Degree requirements unknown");
    card.append(createText("p", "opportunity-card-source", eligibility.join(" · ")));

    if (opportunity.description) {
      card.append(createText("p", "opportunity-card-description is-collapsed", opportunity.description));
    } else {
      card.append(createText("p", "opportunity-card-description opportunity-card-unknown", "Description not provided by the source."));
    }

    if (recommendation) {
      const match = explainOpportunityMatch(opportunity, profile);
      const reasons = document.createElement("div");
      reasons.className = "opportunity-match-reasons";
      if (match.reasons.length) {
        for (const reason of match.reasons) reasons.append(createText("span", "", reason));
      } else {
        reasons.append(createText("span", "", "No profile match information is available for this listing yet."));
      }
      card.append(reasons);
    }

    const sourceRow = document.createElement("p");
    sourceRow.className = "opportunity-card-source";
    sourceRow.append(createText("span", "", `Verified ${formatDate(opportunity.last_verified_at) || "date unknown"}`));
    const sourceLink = createSourceLink(opportunity.source_url, `Source: ${opportunity.source_name || "Employer board"}`);
    if (sourceLink) sourceRow.append(sourceLink);
    card.append(sourceRow);

    const actionRow = document.createElement("div");
    actionRow.className = "opportunity-card-actions";
    const applyLink = createSourceLink(opportunity.official_url, "Apply on employer site");
    if (applyLink) {
      applyLink.className = "button button-dark";
      actionRow.append(applyLink);
    } else {
      actionRow.append(createText("span", "opportunity-card-unknown", "Official application link unavailable"));
    }
    if (!application) {
      const saveButton = createText("button", "button button-outline", record?.saved ? "Saved" : "Save");
      saveButton.type = "button";
      saveButton.setAttribute("aria-pressed", String(Boolean(record?.saved)));
      saveButton.addEventListener("click", () => void saveRecord(opportunity.id, {
        saved: !record?.saved,
        application_status: record?.application_status || "saved",
      }));
      actionRow.append(saveButton);
      const hideButton = createText("button", "text-button", "Hide");
      hideButton.type = "button";
      hideButton.addEventListener("click", () => void saveRecord(opportunity.id, { dismissed: true }));
      actionRow.append(hideButton);
    }
    if (getIsModerator()) {
      const reviewButton = createText("button", "text-button", "Flag for review");
      reviewButton.type = "button";
      reviewButton.addEventListener("click", () => void reviewListing(opportunity.id, "questionable"));
      actionRow.append(reviewButton);
    }
    card.append(actionRow);

    if (application || (record && record.application_status !== "saved")) {
      card.append(createApplicationControls(opportunity, record));
    }
    return card;
  }

  function createApplicationControls(opportunity, record = records.get(opportunity.id)) {
    const controls = document.createElement("div");
    controls.className = "opportunity-application-controls";
    const status = document.createElement("select");
    status.setAttribute("aria-label", `Application status for ${opportunity.title}`);
    for (const [value, label] of APPLICATION_STATUSES) {
      const option = createText("option", "", label);
      option.value = value;
      option.selected = value === (record?.application_status ?? "saved");
      status.append(option);
    }
    status.addEventListener("change", () => void saveRecord(opportunity.id, {
      saved: true,
      application_status: status.value,
      applied_at: status.value === "applied" ? record?.applied_at || new Date().toISOString().slice(0, 10) : record?.applied_at ?? null,
    }));
    const notes = document.createElement("textarea");
    notes.maxLength = 5000;
    notes.placeholder = "Private notes, next steps, or application dates";
    notes.setAttribute("aria-label", `Private application notes for ${opportunity.title}`);
    notes.value = record?.notes ?? "";
    notes.addEventListener("change", () => void saveRecord(opportunity.id, { notes: notes.value }));
    const appliedAt = document.createElement("input");
    appliedAt.type = "date";
    appliedAt.value = record?.applied_at ?? "";
    appliedAt.setAttribute("aria-label", `Application date for ${opportunity.title}`);
    appliedAt.addEventListener("change", () => void saveRecord(opportunity.id, { applied_at: appliedAt.value || null }));
    const nextAction = document.createElement("input");
    nextAction.type = "date";
    nextAction.value = record?.next_action_at ?? "";
    nextAction.setAttribute("aria-label", `Next application action date for ${opportunity.title}`);
    nextAction.addEventListener("change", () => void saveRecord(opportunity.id, { next_action_at: nextAction.value || null }));
    const applicationDate = document.createElement("label");
    applicationDate.append(createText("span", "", "Application date"), appliedAt);
    const actionDate = document.createElement("label");
    actionDate.append(createText("span", "", "Next action"), nextAction);
    controls.append(status, applicationDate, actionDate, notes);
    if (opportunity.application_deadline) {
      const calendarButton = createText(
        "button",
        "text-button",
        record?.calendar_reminder_enabled ? "Remove deadline from calendar" : "Add deadline to calendar",
      );
      calendarButton.type = "button";
      calendarButton.setAttribute("aria-pressed", String(Boolean(record?.calendar_reminder_enabled)));
      calendarButton.addEventListener("click", async () => {
        const saved = await saveRecord(opportunity.id, {
          saved: true,
          calendar_reminder_enabled: !record?.calendar_reminder_enabled,
        });
        if (saved) await refreshCalendar?.();
      });
      controls.append(calendarButton);
    }
    return controls;
  }

  function renderFeed() {
    list.replaceChildren();
    empty.hidden = true;
    let visibleResults = results;
    if (activeTab === "recommendations") {
      visibleResults = [...results].sort((left, right) =>
        explainOpportunityMatch(right, profile).score - explainOpportunityMatch(left, profile).score
      );
    }
    if (!visibleResults.length) {
      if (filterIsActive()) {
        setEmptyState(empty, "No verified opportunities match", "Clear or broaden the filters. Missing eligibility, deadlines, and compensation details are not guessed.");
      } else {
        setEmptyState(empty, "No verified opportunities yet", "A moderator needs to configure an approved public employer job board. This catalogue does not contain sample or invented listings.");
      }
      return;
    }
    for (const opportunity of visibleResults) {
      list.append(createOpportunityCard(opportunity, { recommendation: activeTab === "recommendations" }));
    }
  }

  async function loadPersonalList(target, emptyTarget, predicate, emptyTitle, emptyDescription, application = false) {
    target.replaceChildren();
    emptyTarget.hidden = true;
    const matchingRecords = [...records.values()].filter(predicate);
    if (!matchingRecords.length) {
      setEmptyState(emptyTarget, emptyTitle, emptyDescription);
      return;
    }
    matchingRecords.sort((left, right) =>
      (left.next_action_at || "9999-12-31").localeCompare(right.next_action_at || "9999-12-31")
    );
    const { data, error } = await supabase
      .from("opportunities")
      .select("id, employer_name, title, industry, opportunity_type, location, country_code, work_arrangement, application_deadline, compensation_text, salary_min_gbp, salary_max_gbp, paid, duration, eligible_study_years, degree_subjects, degree_requirements, description, official_url, source_name, source_url, first_seen_at, last_verified_at, status, review_status")
      .in("id", matchingRecords.map((record) => record.opportunity_id));
    if (error) {
      setEmptyState(emptyTarget, "Your list could not load", errorText(error));
      return;
    }
    const byId = new Map((data ?? []).map((item) => [item.id, item]));
    for (const record of matchingRecords) {
      const opportunity = byId.get(record.opportunity_id);
      if (opportunity) target.append(createOpportunityCard(opportunity, { application }));
    }
    if (!target.childElementCount) {
      setEmptyState(emptyTarget, emptyTitle, emptyDescription);
    }
  }

  async function saveRecord(opportunityId, patch) {
    if (!supabase || !userId) return;
    const previous = records.get(opportunityId) ?? {
      user_id: userId,
      opportunity_id: opportunityId,
      saved: false,
      dismissed: false,
      calendar_reminder_enabled: false,
      application_status: "saved",
      notes: null,
      applied_at: null,
      next_action_at: null,
    };
    const payload = {
      ...previous,
      ...patch,
      user_id: userId,
      opportunity_id: opportunityId,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase
      .from("opportunity_user_records")
      .upsert(payload, { onConflict: "user_id,opportunity_id" })
      .select("user_id, opportunity_id, saved, dismissed, calendar_reminder_enabled, application_status, notes, applied_at, next_action_at, updated_at, created_at")
      .single();
    if (error) {
      showFeedback(`Your private opportunity record could not be saved: ${errorText(error)}`, "error");
      return false;
    }
    records.set(opportunityId, data);
    updateStats();
    if (activeTab === "saved") {
      await renderSaved();
    } else if (activeTab === "applications") {
      await renderApplications();
    } else {
      await queryOpportunities();
    }
    return true;
  }

  async function renderSaved() {
    await loadPersonalList(
      savedList,
      savedEmpty,
      (record) => record.saved,
      "Nothing saved yet",
      "Save opportunities from Discover and they will be kept here, even when an employer listing closes.",
    );
  }

  async function renderApplications() {
    await loadPersonalList(
      applicationList,
      applicationEmpty,
      (record) => record.application_status !== "saved",
      "No applications tracked",
      "Change an opportunity’s status to Planning to apply, Application started, or another stage to track it here.",
      true,
    );
  }

  function renderSavedSearches() {
    searchesList.replaceChildren();
    searchesEmpty.hidden = true;
    if (!savedSearches.length) {
      setEmptyState(searchesEmpty, "No saved searches yet", "Apply filters and name a search to reuse it or receive opt-in email alerts.");
      return;
    }
    for (const search of savedSearches) {
      const item = document.createElement("article");
      item.className = "opportunity-saved-search-item";
      const info = document.createElement("div");
      const filterCount = Object.entries(search.filters ?? {})
        .filter(([key, value]) => key !== "sort" && (Array.isArray(value) ? value.length > 0 : Boolean(value)))
        .length;
      info.append(
        createText("h3", "", search.name),
        createText("p", "", `${filterCount} saved filter${filterCount === 1 ? "" : "s"}`),
      );
      const actions = document.createElement("div");
      actions.className = "opportunity-saved-search-actions";
      const use = createText("button", "button button-outline", "Use search");
      use.type = "button";
      use.addEventListener("click", () => {
        applySavedSearch(search);
        void activateTab("discover");
      });
      const remove = createText("button", "text-button is-danger", "Delete");
      remove.type = "button";
      remove.addEventListener("click", () => void deleteSavedSearch(search.id));
      actions.append(use, remove);
      item.append(info, actions);
      searchesList.append(item);
    }
  }

  function applySavedSearch(search) {
    filterForm.reset();
    const filters = search.filters ?? {};
    const setValue = (name, value) => {
      const input = filterForm.elements.namedItem(name);
      if (input && value !== undefined && value !== null) input.value = String(value);
    };
    setValue("search", filters.search);
    setValue("career_interest", filters.career_interest);
    setValue("industry", filters.industries?.[0]);
    setValue("locations", Array.isArray(filters.locations) ? filters.locations.join(", ") : "");
    setValue("study_year", filters.study_year);
    setValue("degree_subject", filters.degree_subject);
    setValue("deadline_days", filters.deadline_days);
    setValue("paid", filters.paid);
    setValue("minimum_salary", filters.minimum_salary);
    setValue("duration", filters.duration);
    setValue("employer", filters.employer);
    setValue("application_status", filters.application_status);
    setValue("sort", filters.sort || DEFAULT_SORT);
    const typeSelect = filterForm.elements.namedItem("types");
    const selectedTypes = new Set(filters.types ?? []);
    for (const option of typeSelect.options) option.selected = selectedTypes.has(option.value);
    const selectedArrangements = new Set(filters.arrangements ?? []);
    for (const input of filterForm.querySelectorAll('input[name="arrangements"]')) {
      input.checked = selectedArrangements.has(input.value);
    }
  }

  async function saveSearch() {
    if (!userId) return;
    const nameInput = document.querySelector("#opportunity-search-name");
    const name = nameInput.value.trim();
    if (!name) {
      showFeedback("Name this search first, for example “Finance spring weeks”.", "info");
      nameInput.focus();
      return;
    }
    const payload = {
      user_id: userId,
      name,
      filters: getFilters(),
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase
      .from("opportunity_saved_searches")
      .upsert(payload, { onConflict: "user_id,name" })
      .select("id, name, filters, created_at, updated_at")
      .single();
    if (error) {
      showFeedback(`Search could not be saved: ${errorText(error)}`, "error");
      return;
    }
    savedSearches = [data, ...savedSearches.filter((item) => item.id !== data.id)];
    nameInput.value = "";
    renderSavedSearches();
    populateAlertSearches();
    showFeedback(`“${data.name}” is saved privately to your account.`);
  }

  async function deleteSavedSearch(searchId) {
    const { error } = await supabase
      .from("opportunity_saved_searches")
      .delete()
      .eq("id", searchId)
      .eq("user_id", userId);
    if (error) {
      showFeedback(`Search could not be deleted: ${errorText(error)}`, "error");
      return;
    }
    savedSearches = savedSearches.filter((search) => search.id !== searchId);
    alertPreferences = alertPreferences.filter((preference) => preference.saved_search_id !== searchId);
    renderSavedSearches();
    populateAlertSearches();
    showFeedback("Saved search and its alert preference were removed.");
  }

  function populateAlertSearches() {
    const previous = alertSearch.value;
    alertSearch.replaceChildren();
    for (const search of savedSearches) {
      const option = createText("option", "", search.name);
      option.value = search.id;
      alertSearch.append(option);
    }
    if (previous && savedSearches.some((search) => search.id === previous)) alertSearch.value = previous;
    const preference = alertPreferences.find((item) => item.saved_search_id === alertSearch.value);
    if (preference) fillAlertForm(preference);
    document.querySelector("#opportunity-alert-form").querySelector("button[type=submit]").disabled =
      !savedSearches.length || !getCurrentUserEmail();
  }

  function fillAlertForm(preference) {
    alertForm.elements.namedItem("frequency").value = preference.frequency ?? "off";
    alertForm.elements.namedItem("delivery_time").value = String(preference.delivery_time ?? "09:00").slice(0, 5);
    const timezoneSelect = alertForm.elements.namedItem("timezone");
    const timezone = preference.timezone || "Europe/London";
    if (![...timezoneSelect.options].some((option) => option.value === timezone)) {
      const option = createText("option", "", timezone);
      option.value = timezone;
      timezoneSelect.append(option);
    }
    timezoneSelect.value = timezone;
    alertForm.elements.namedItem("new_opportunities_only").checked = preference.new_opportunities_only !== false;
    alertForm.elements.namedItem("deadline_reminders").checked = Boolean(preference.deadline_reminders);
    const lastSent = preference.last_sent_at ? formatDate(preference.last_sent_at, { dateStyle: "medium", timeStyle: "short" }) : null;
    document.querySelector("#opportunity-alert-last-sent").textContent =
      lastSent ? `Last email sent ${lastSent}.` : "No opportunity alerts have been sent.";
  }

  async function saveAlertPreferences(event) {
    event.preventDefault();
    const savedSearchId = alertSearch.value;
    const frequency = alertForm.elements.namedItem("frequency").value;
    if (!savedSearchId || !ALERT_FREQUENCIES.has(frequency)) {
      document.querySelector("#opportunity-alert-message").textContent = "Save a search and choose an alert frequency.";
      return;
    }
    if (!getCurrentUserEmail()) {
      document.querySelector("#opportunity-alert-message").textContent = "An email address is required for opportunity alerts.";
      return;
    }
    const timezone = alertForm.elements.namedItem("timezone").value;
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
    } catch {
      document.querySelector("#opportunity-alert-message").textContent = "Choose a valid time zone.";
      return;
    }
    const payload = {
      user_id: userId,
      saved_search_id: savedSearchId,
      enabled: frequency !== "off",
      frequency,
      delivery_time: alertForm.elements.namedItem("delivery_time").value || "09:00",
      timezone,
      new_opportunities_only: alertForm.elements.namedItem("new_opportunities_only").checked,
      deadline_reminders: alertForm.elements.namedItem("deadline_reminders").checked,
    };
    const message = document.querySelector("#opportunity-alert-message");
    message.textContent = "Saving your private email preferences…";
    const { data, error } = await supabase
      .from("opportunity_alert_preferences")
      .upsert(payload, { onConflict: "user_id,saved_search_id" })
      .select("id, user_id, saved_search_id, enabled, frequency, new_opportunities_only, deadline_reminders, delivery_time, timezone, last_sent_at, next_delivery_at")
      .single();
    if (error) {
      message.textContent = `Email preferences could not be saved: ${errorText(error)}`;
      return;
    }
    alertPreferences = [
      data,
      ...alertPreferences.filter((item) => item.saved_search_id !== savedSearchId),
    ];
    fillAlertForm(data);
    message.textContent = data.enabled
      ? "Email alerts are opted in for this saved search."
      : "Email alerts are off for this saved search.";
  }

  async function loadAdmin() {
    if (!getIsModerator()) {
      adminPanel.hidden = true;
      return;
    }
    adminPanel.hidden = false;
    await refreshMfaState();
    const { data, error } = await supabase.functions.invoke("opportunity-manager", {
      body: { action: "list_admin" },
    });
    if (error) {
      const details = await responseErrorDetails(error);
      const code = details?.code;
      if (code === "mfa_required" || code === "mfa_enroll_required") {
        mfaStatus.textContent = code === "mfa_required"
          ? "Verify your authenticator code before sensitive moderator actions."
          : "Moderator MFA is required. Enrol an authenticator before continuing.";
        showMfaCodeInput(code === "mfa_required");
        mfaEnrollButton.hidden = code !== "mfa_enroll_required";
        return;
      }
      document.querySelector("#opportunity-admin-message").textContent =
        details?.error || `Moderator source data could not load: ${error.message}`;
      return;
    }
    adminData = data;
    renderAdmin();
  }

  async function invokeAdmin(body) {
    const { data, error } = await supabase.functions.invoke("opportunity-manager", { body });
    if (error) {
      const details = await responseErrorDetails(error);
      const message = details?.error || error.message || "Moderator action failed.";
      const failure = new Error(message);
      failure.code = details?.code;
      throw failure;
    }
    return data;
  }

  function renderAdmin() {
    if (!adminData) return;
    document.querySelector("#opportunity-admin-source-count").textContent = String(adminData.enabledSources ?? 0);
    document.querySelector("#opportunity-admin-open-count").textContent = String(adminData.activeOpportunities ?? 0);
    document.querySelector("#opportunity-admin-email-sent").textContent = String(adminData.sentEmailsLast30Days ?? 0);
    document.querySelector("#opportunity-admin-email-failed").textContent = String(adminData.failedEmailsLast30Days ?? 0);
    const runBySource = new Map();
    for (const run of adminData.runs ?? []) {
      if (!runBySource.has(run.source_id)) runBySource.set(run.source_id, run);
    }
    const sourceList = document.querySelector("#opportunity-admin-source-list");
    sourceList.replaceChildren();
    if (!(adminData.sources ?? []).length) {
      sourceList.append(createText("p", "opportunity-source-health", "No employer boards are configured. Add a verified public board above; no sample listings will be shown."));
    }
    for (const source of adminData.sources ?? []) {
      const row = document.createElement("article");
      row.className = "opportunity-admin-source-item";
      const info = document.createElement("div");
      const latest = runBySource.get(source.id);
      const health = latest
        ? `${latest.status === "succeeded" ? "Last refresh succeeded" : latest.status === "failed" ? `Last refresh failed (${latest.failure_code || "unknown"})` : "Refresh running"} · ${formatDate(latest.finished_at || latest.started_at, { dateStyle: "medium", timeStyle: "short" }) || "time unknown"}`
        : "No refresh attempts yet";
      info.append(
        createText("h3", "", `${source.employer_name} · ${source.provider}`),
        createText("p", "", `${source.board_url}${source.industry ? ` · ${source.industry}` : ""}`),
        createText("p", "opportunity-source-health", health),
      );
      const actions = document.createElement("div");
      actions.className = "opportunity-admin-source-actions";
      const toggle = createText("button", "button button-outline", source.enabled ? "Disable" : "Enable");
      toggle.type = "button";
      toggle.addEventListener("click", async () => {
        try {
          await invokeAdmin({ action: "set_source", sourceId: source.id, enabled: !source.enabled });
          await loadAdmin();
        } catch (error) {
          document.querySelector("#opportunity-admin-message").textContent = error.message;
        }
      });
      const refresh = createText("button", "button button-outline", "Refresh now");
      refresh.type = "button";
      refresh.addEventListener("click", async () => {
        refresh.disabled = true;
        try {
          const result = await invokeAdmin({ action: "refresh_source", sourceId: source.id });
          document.querySelector("#opportunity-admin-message").textContent =
            result.status === "succeeded"
              ? `Verified ${result.discovered} listings from ${source.employer_name}.`
              : result.status === "failed"
                ? `Refresh failed: ${result.error}. Last known listings were retained.`
                : "This source was refreshed recently.";
          await loadAdmin();
        } catch (error) {
          document.querySelector("#opportunity-admin-message").textContent = error.message;
        } finally {
          refresh.disabled = false;
        }
      });
      actions.append(toggle, refresh);
      row.append(info, actions);
      sourceList.append(row);
    }
    const questionableList = document.querySelector("#opportunity-questionable-list");
    questionableList.replaceChildren();
    for (const listing of adminData.questionable ?? []) {
      const row = document.createElement("article");
      row.className = "opportunity-questionable-item";
      const details = document.createElement("div");
      details.append(
        createText("strong", "", `${listing.employer_name} · ${listing.title}`),
        createText("p", "", `${listing.location || "Location unknown"} · verified ${formatDate(listing.last_verified_at) || "date unknown"}`),
      );
      const actions = document.createElement("div");
      const approve = createText("button", "text-button", "Approve");
      approve.type = "button";
      approve.addEventListener("click", () => void reviewListing(listing.id, "approved"));
      const remove = createText("button", "text-button is-danger", "Remove");
      remove.type = "button";
      remove.addEventListener("click", () => void reviewListing(listing.id, "removed"));
      actions.append(approve, remove);
      row.append(details, actions);
      questionableList.append(row);
    }
    if (!(adminData.questionable ?? []).length) {
      questionableList.append(createText("p", "setup-note", "No listings are awaiting review."));
    }
  }

  async function reviewListing(opportunityId, reviewStatus) {
    try {
      await invokeAdmin({ action: "review_listing", opportunityId, reviewStatus });
      await Promise.all([loadAdmin(), queryOpportunities()]);
      showFeedback(reviewStatus === "approved"
        ? "Listing approved."
        : reviewStatus === "questionable"
          ? "Listing flagged for moderator review."
          : "Listing removed from public discovery.");
    } catch (error) {
      document.querySelector("#opportunity-admin-message").textContent = error.message;
    }
  }

  async function addSource(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const sourceMessage = document.querySelector("#opportunity-source-message");
    sourceMessage.textContent = "Adding and checking the official job board…";
    const formData = new FormData(form);
    try {
      const result = await invokeAdmin({
        action: "add_source",
        employerName: formData.get("employer_name"),
        boardUrl: formData.get("board_url"),
        industry: formData.get("industry"),
      });
      sourceMessage.textContent = result.refresh?.status === "succeeded"
        ? `Source added and ${result.refresh.discovered} verified listings found.`
        : result.refresh?.status === "failed"
          ? `Source saved but could not refresh (${result.refresh.error}). The source will retry with backoff.`
          : "Source was added.";
      form.reset();
      await Promise.all([loadAdmin(), queryOpportunities()]);
    } catch (error) {
      sourceMessage.textContent = error.message;
    }
  }

  async function refreshMfaState() {
    mfaPanel.hidden = false;
    mfaMessage.textContent = "";
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) {
      mfaStatus.textContent = "Authenticator status could not be checked.";
      return;
    }
    const factor = (data.totp ?? []).find((item) => item.status === "verified");
    activeMfaFactorId = factor?.id ?? null;
    const { data: assurance, error: assuranceError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (!assuranceError && assurance.currentLevel === "aal2") {
      mfaStatus.textContent = "Moderator actions are verified with MFA for this session.";
      showMfaCodeInput(false);
      mfaEnrollButton.hidden = true;
      return;
    }
    mfaStatus.textContent = factor
      ? "Authenticator enrolled. Verify a current code before moderator actions."
      : "No authenticator is enrolled. Existing moderator access remains available until MFA is required by site configuration.";
    showMfaCodeInput(Boolean(factor || pendingMfaFactorId));
    mfaEnrollButton.hidden = Boolean(factor || pendingMfaFactorId);
  }

  async function cancelMfaEnrollment() {
    if (!pendingMfaFactorId) return;
    mfaCancelButton.disabled = true;
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: pendingMfaFactorId });
      if (error) throw error;
      pendingMfaFactorId = null;
      mfaSecret.textContent = "";
      mfaEnrollment.hidden = true;
      mfaCode.value = "";
      showMfaCodeInput(false);
      await refreshMfaState();
      mfaMessage.textContent = "Unverified authenticator enrolment was cancelled.";
    } catch (error) {
      mfaMessage.textContent = `Authenticator enrolment could not be cancelled: ${errorText(error)}`;
    } finally {
      mfaCancelButton.disabled = false;
    }
  }

  async function beginMfaEnrollment() {
    mfaEnrollButton.disabled = true;
    mfaMessage.textContent = "Creating a one-time authenticator secret…";
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "University Hub moderator",
      });
      if (error) throw error;
      pendingMfaFactorId = data.id;
      mfaSecret.textContent = data.totp.secret;
      mfaEnrollment.hidden = false;
      showMfaCodeInput(true);
      mfaEnrollButton.hidden = true;
      mfaStatus.textContent = "Add the displayed secret to your authenticator app. It is shown only in this session.";
      mfaMessage.textContent = "Enter the current six-digit code to finish enrolment.";
    } catch (error) {
      mfaMessage.textContent = `Authenticator setup could not start: ${errorText(error)}`;
      mfaEnrollButton.disabled = false;
    }
  }

  async function verifyMfaCode() {
    const code = mfaCode.value.trim();
    if (!/^\d{6}$/.test(code)) {
      mfaMessage.textContent = "Enter the current six-digit authenticator code.";
      return;
    }
    const factorId = pendingMfaFactorId || activeMfaFactorId;
    if (!factorId) {
      mfaMessage.textContent = "Start authenticator enrolment or sign in with a verified factor.";
      return;
    }
    mfaVerifyButton.disabled = true;
    mfaMessage.textContent = "Verifying authenticator code…";
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId });
      if (challengeError) throw challengeError;
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code,
      });
      if (verifyError) throw verifyError;
      pendingMfaFactorId = null;
      mfaCode.value = "";
      mfaEnrollment.hidden = true;
      await refreshMfaState();
      await loadAdmin();
      mfaMessage.textContent = "Authenticator verified for this session.";
    } catch (error) {
      mfaMessage.textContent = `Authenticator code was not verified: ${errorText(error)}`;
    } finally {
      mfaVerifyButton.disabled = false;
    }
  }

  async function activateTab(tab) {
    const sortInput = filterForm.elements.namedItem("sort");
    if (tab === "recommendations") {
      if (sortInput.value !== "for_you") browseSort = sortInput.value || DEFAULT_SORT;
      sortInput.value = "for_you";
    } else if (sortInput.value === "for_you") {
      sortInput.value = browseSort;
    }
    activeTab = tab;
    for (const button of document.querySelectorAll("[data-opportunity-tab]")) {
      const active = button.dataset.opportunityTab === tab;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    const isDiscovery = tab === "discover" || tab === "recommendations";
    document.querySelector("#opportunity-discover-section").hidden = !isDiscovery;
    document.querySelector("#opportunity-saved-section").hidden = tab !== "saved";
    document.querySelector("#opportunity-applications-section").hidden = tab !== "applications";
    document.querySelector("#opportunity-searches-section").hidden = tab !== "searches";
    document.querySelector("#opportunity-alerts-section").hidden = tab !== "alerts";
    if (isDiscovery) {
      await queryOpportunities();
      renderFeed();
    } else if (tab === "saved") {
      await renderSaved();
    } else if (tab === "applications") {
      await renderApplications();
    } else if (tab === "searches") {
      renderSavedSearches();
    } else if (tab === "alerts") {
      populateAlertSearches();
    }
  }

  function clearFilters() {
    filterForm.reset();
    browseSort = DEFAULT_SORT;
    filterForm.elements.namedItem("sort").value =
      activeTab === "recommendations" ? "for_you" : DEFAULT_SORT;
    void queryOpportunities();
  }

  function scheduleSearch() {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => void queryOpportunities(), 300);
  }

  async function load(requestUserId = getCurrentUserId()) {
    if (!requestUserId || !supabase) return;
    userId = requestUserId;
    const version = ++requestVersion;
    loading = false;
    pendingQuery = false;
    results = [];
    totalCount = 0;
    showFeedback("");
    try {
      await loadUserData(requestUserId, version);
      if (version !== requestVersion || userId !== getCurrentUserId()) return;
      await queryOpportunities();
      if (getIsModerator()) await loadAdmin();
      else adminPanel.hidden = true;
    } catch (error) {
      if (version === requestVersion && userId === getCurrentUserId()) {
        showFeedback(`Work Experience could not load: ${errorText(error)}`, "error");
        setEmptyState(empty, "Work Experience setup is incomplete", errorText(error));
      }
    }
  }

  function reset() {
    requestVersion += 1;
    userId = null;
    activeTab = "discover";
    browseSort = DEFAULT_SORT;
    profile = {};
    sectorPreferences = [];
    records = new Map();
    savedSearches = [];
    alertPreferences = [];
    results = [];
    totalCount = 0;
    lastVerifiedAt = null;
    adminData = null;
    pendingMfaFactorId = null;
    activeMfaFactorId = null;
    loading = false;
    pendingQuery = false;
    window.clearTimeout(debounceTimer);
    filterForm.reset();
    filterForm.elements.namedItem("sort").value = DEFAULT_SORT;
    alertForm.reset();
    for (const button of document.querySelectorAll("[data-opportunity-tab]")) {
      const active = button.dataset.opportunityTab === "discover";
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    document.querySelector("#opportunity-discover-section").hidden = false;
    document.querySelector("#opportunity-saved-section").hidden = true;
    document.querySelector("#opportunity-applications-section").hidden = true;
    document.querySelector("#opportunity-searches-section").hidden = true;
    document.querySelector("#opportunity-alerts-section").hidden = true;
    list.replaceChildren();
    savedList.replaceChildren();
    applicationList.replaceChildren();
    searchesList.replaceChildren();
    feedback.textContent = "";
    updatedLabel.textContent = "";
    adminPanel.hidden = true;
    mfaEnrollment.hidden = true;
    showMfaCodeInput(false);
    mfaEnrollButton.hidden = true;
    document.querySelector("#opportunity-count").textContent = "—";
    updateStats();
  }

  filterForm.addEventListener("submit", (event) => {
    event.preventDefault();
    void queryOpportunities();
  });
  filterForm.addEventListener("input", scheduleSearch);
  filterForm.addEventListener("change", scheduleSearch);
  document.querySelector("#opportunity-clear-filters").addEventListener("click", clearFilters);
  document.querySelector("#opportunity-save-search").addEventListener("click", () => void saveSearch());
  document.querySelector("#opportunity-load-more").addEventListener("click", () => void queryOpportunities({ append: true }));
  for (const button of document.querySelectorAll("[data-opportunity-tab]")) {
    button.addEventListener("click", () => void activateTab(button.dataset.opportunityTab));
  }
  alertForm.addEventListener("submit", (event) => void saveAlertPreferences(event));
  alertSearch.addEventListener("change", () => {
    const preference = alertPreferences.find((item) => item.saved_search_id === alertSearch.value);
    if (preference) fillAlertForm(preference);
    else {
      alertForm.elements.namedItem("frequency").value = "off";
      alertForm.elements.namedItem("new_opportunities_only").checked = true;
      alertForm.elements.namedItem("deadline_reminders").checked = false;
      document.querySelector("#opportunity-alert-last-sent").textContent = "No opportunity alerts have been sent.";
    }
  });
  document.querySelector("#opportunity-admin-refresh").addEventListener("click", () => void loadAdmin());
  document.querySelector("#opportunity-source-form").addEventListener("submit", (event) => void addSource(event));
  mfaEnrollButton.addEventListener("click", () => void beginMfaEnrollment());
  mfaVerifyButton.addEventListener("click", () => void verifyMfaCode());
  mfaCancelButton.addEventListener("click", () => void cancelMfaEnrollment());

  return { load, reset, refresh: () => queryOpportunities() };
}
