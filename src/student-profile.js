const SECTOR_SUGGESTIONS = [
  "Accounting and audit",
  "Advertising",
  "Aerospace",
  "Architecture",
  "Artificial intelligence",
  "Asset management",
  "Automotive",
  "Biotechnology",
  "Charities and non-profit",
  "Commercial banking",
  "Construction",
  "Consulting",
  "Cybersecurity",
  "Data science",
  "Education",
  "Energy and renewables",
  "Engineering",
  "Entrepreneurship",
  "Fashion",
  "Government and public policy",
  "Healthcare",
  "Hospitality",
  "Human resources",
  "Investment banking",
  "Journalism and media",
  "Law",
  "Logistics and supply chain",
  "Manufacturing",
  "Marketing",
  "Pharmaceuticals",
  "Politics",
  "Private equity",
  "Public relations",
  "Real estate",
  "Retail",
  "Science and research",
  "Software development",
  "Sports",
  "Sustainability",
  "Technology",
  "Venture capital",
  "Wealth management",
];

const PROFILE_TEXT_FIELDS = [
  "current_location",
  "institution",
  "degree_subject",
  "degree_type",
  "year_of_study",
  "grades",
  "achievements",
  "experience_summary",
  "linkedin_url",
  "right_to_work_note",
  "availability",
];

function createText(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  return element;
}

function parseList(value, maxItems, maxLength) {
  return [...new Set(String(value ?? "")
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => item.slice(0, maxLength)))]
    .slice(0, maxItems);
}

function formatList(value) {
  return Array.isArray(value) ? value.join(", ") : "";
}

function validateLinkedIn(value) {
  if (!value) return "";
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Enter a valid LinkedIn profile URL.");
  }
  const hostname = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    (hostname !== "linkedin.com" && !hostname.endsWith(".linkedin.com")) ||
    url.username ||
    url.password
  ) {
    throw new Error("Use a secure linkedin.com profile URL.");
  }
  return url.toString();
}

function parseSalary(value) {
  if (value === "") return null;
  const salary = Number(value);
  if (!Number.isFinite(salary) || salary < 0 || salary > 10_000_000) {
    throw new Error("Enter a salary between £0 and £10,000,000, or leave it blank.");
  }
  return salary;
}

function parseDatabaseError(error) {
  if (error?.code === "PGRST205" || error?.code === "42P01") {
    return "Apply the student profile foundation migration in Supabase before saving these details.";
  }
  return error?.message || "Please try again.";
}

export function initializeStudentProfile({ supabase, getCurrentUserId }) {
  const form = document.querySelector("#student-profile-form");
  const message = document.querySelector("#student-profile-message");
  const saveButton = document.querySelector("#student-profile-save");
  const sectorInput = document.querySelector("#sector-preference-input");
  const sectorAddButton = document.querySelector("#sector-preference-add");
  const sectorList = document.querySelector("#sector-preference-list");
  const sectorSaveButton = document.querySelector("#sector-preference-save");
  const sectorMessage = document.querySelector("#sector-preference-message");
  const datalist = document.querySelector("#sector-suggestions");
  const profileFields = new Map(
    PROFILE_TEXT_FIELDS.map((field) => [field, form.elements.namedItem(field)]),
  );
  const listFields = {
    preferred_locations: form.elements.namedItem("preferred_locations"),
    modules: form.elements.namedItem("modules"),
    certifications: form.elements.namedItem("certifications"),
    skills: form.elements.namedItem("skills"),
    languages: form.elements.namedItem("languages"),
    career_interests: form.elements.namedItem("career_interests"),
    preferred_employers: form.elements.namedItem("preferred_employers"),
  };
  let userId = null;
  let requestVersion = 0;
  let sectors = [];
  let saving = false;

  for (const sector of SECTOR_SUGGESTIONS) {
    const option = document.createElement("option");
    option.value = sector;
    datalist.append(option);
  }

  function renderSectors() {
    sectorList.replaceChildren();
    if (!sectors.length) {
      sectorList.append(createText("p", "sector-preference-empty", "Add sectors you are interested in. You can rank, exclude, or change them at any time."));
      return;
    }

    sectors.forEach((sector, index) => {
      const row = document.createElement("article");
      row.className = "sector-preference-row";
      const name = createText("strong", "sector-preference-name", sector.name);
      const controls = document.createElement("div");
      controls.className = "sector-preference-controls";
      const preference = document.createElement("select");
      preference.setAttribute("aria-label", `Preference for ${sector.name}`);
      for (const [value, label] of [
        ["preferred", "Priority"],
        ["explore", "Explore"],
        ["excluded", "Exclude"],
      ]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        option.selected = sector.preference === value;
        preference.append(option);
      }
      preference.addEventListener("change", () => {
        sector.preference = preference.value;
      });

      const up = createText("button", "sector-order-button", "↑");
      up.type = "button";
      up.disabled = index === 0;
      up.setAttribute("aria-label", `Move ${sector.name} up in priority`);
      up.addEventListener("click", () => {
        [sectors[index - 1], sectors[index]] = [sectors[index], sectors[index - 1]];
        renderSectors();
      });
      const down = createText("button", "sector-order-button", "↓");
      down.type = "button";
      down.disabled = index === sectors.length - 1;
      down.setAttribute("aria-label", `Move ${sector.name} down in priority`);
      down.addEventListener("click", () => {
        [sectors[index + 1], sectors[index]] = [sectors[index], sectors[index + 1]];
        renderSectors();
      });
      const remove = createText("button", "sector-remove-button", "Remove");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove ${sector.name}`);
      remove.addEventListener("click", () => {
        sectors = sectors.filter((item) => item !== sector);
        renderSectors();
      });
      controls.append(preference, up, down, remove);
      row.append(name, controls);
      sectorList.append(row);
    });
  }

  function addSector() {
    const name = sectorInput.value.trim().replace(/\s+/g, " ");
    const normalized = name.toLowerCase();
    if (!name) {
      sectorMessage.textContent = "Choose or enter a sector first.";
      return;
    }
    if (name.length > 100) {
      sectorMessage.textContent = "Sector names must be 100 characters or fewer.";
      return;
    }
    if (sectors.length >= 50) {
      sectorMessage.textContent = "You can save up to 50 sectors.";
      return;
    }
    if (sectors.some((sector) => sector.name.toLowerCase() === normalized)) {
      sectorMessage.textContent = "That sector is already on your list.";
      return;
    }
    sectors.push({ name, preference: "explore" });
    sectorInput.value = "";
    sectorMessage.textContent = "";
    renderSectors();
    sectorInput.focus();
  }

  function fillProfile(data) {
    for (const field of PROFILE_TEXT_FIELDS) {
      profileFields.get(field).value = data?.[field] ?? "";
    }
    for (const [field, input] of Object.entries(listFields)) {
      input.value = formatList(data?.[field]);
    }
    form.elements.namedItem("expected_graduation").value = data?.expected_graduation ?? "";
    form.elements.namedItem("salary_min_gbp").value = data?.salary_min_gbp ?? "";
    form.elements.namedItem("salary_max_gbp").value = data?.salary_max_gbp ?? "";
    form.elements.namedItem("willing_to_relocate").value =
      data?.willing_to_relocate === true ? "yes" : data?.willing_to_relocate === false ? "no" : "";
    const selectedArrangements = new Set(data?.work_arrangements ?? []);
    form.querySelectorAll('input[name="work_arrangements"]').forEach((input) => {
      input.checked = selectedArrangements.has(input.value);
    });
  }

  async function load(requestUserId = getCurrentUserId()) {
    userId = requestUserId;
    const version = ++requestVersion;
    message.textContent = "Loading your private career profile…";
    sectorMessage.textContent = "";
    try {
      const [profileResult, sectorResult] = await Promise.all([
        supabase.from("student_profiles").select("*").eq("user_id", requestUserId).maybeSingle(),
        supabase.from("student_sector_preferences")
          .select("sector_name, preference, preference_rank")
          .eq("user_id", requestUserId)
          .order("preference_rank", { ascending: true }),
      ]);
      if (requestVersion !== version || userId !== getCurrentUserId()) return;
      if (profileResult.error) throw profileResult.error;
      if (sectorResult.error) throw sectorResult.error;
      fillProfile(profileResult.data);
      sectors = (sectorResult.data ?? []).map((sector) => ({
        name: sector.sector_name,
        preference: sector.preference,
      }));
      renderSectors();
      message.textContent = "These details are optional and visible only to your account.";
    } catch (error) {
      if (requestVersion !== version || userId !== getCurrentUserId()) return;
      message.textContent = `Career profile could not load: ${parseDatabaseError(error)}`;
      sectorMessage.textContent = "Sector preferences are private to your account.";
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    if (!supabase || !userId || saving) return;
    const version = requestVersion;
    const requestUserId = userId;
    saving = true;
    saveButton.disabled = true;
    message.textContent = "Saving your private profile…";
    const rawRelocation = form.elements.namedItem("willing_to_relocate").value;
    const workArrangements = [...form.querySelectorAll('input[name="work_arrangements"]:checked')]
      .map((input) => input.value);
    let payload;
    try {
      const linkedIn = validateLinkedIn(profileFields.get("linkedin_url").value.trim());
      const salaryMin = parseSalary(form.elements.namedItem("salary_min_gbp").value);
      const salaryMax = parseSalary(form.elements.namedItem("salary_max_gbp").value);
      if (salaryMin !== null && salaryMax !== null && salaryMin > salaryMax) {
        throw new Error("Minimum salary must not be higher than maximum salary.");
      }
      payload = {
        user_id: requestUserId,
        current_location: profileFields.get("current_location").value.trim(),
        preferred_locations: parseList(listFields.preferred_locations.value, 30, 160),
        willing_to_relocate: rawRelocation === "yes" ? true : rawRelocation === "no" ? false : null,
        work_arrangements: workArrangements,
        right_to_work_note: profileFields.get("right_to_work_note").value.trim(),
        institution: profileFields.get("institution").value.trim(),
        degree_subject: profileFields.get("degree_subject").value.trim(),
        degree_type: profileFields.get("degree_type").value.trim(),
        year_of_study: profileFields.get("year_of_study").value.trim(),
        expected_graduation: form.elements.namedItem("expected_graduation").value || null,
        grades: profileFields.get("grades").value.trim(),
        modules: parseList(listFields.modules.value, 50, 200),
        achievements: profileFields.get("achievements").value.trim(),
        certifications: parseList(listFields.certifications.value, 50, 200),
        experience_summary: profileFields.get("experience_summary").value.trim(),
        skills: parseList(listFields.skills.value, 100, 100),
        languages: parseList(listFields.languages.value, 30, 100),
        career_interests: parseList(listFields.career_interests.value, 50, 100),
        preferred_employers: parseList(listFields.preferred_employers.value, 100, 100),
        linkedin_url: linkedIn,
        salary_min_gbp: salaryMin,
        salary_max_gbp: salaryMax,
        availability: profileFields.get("availability").value.trim(),
      };
    } catch (error) {
      message.textContent = error.message;
      saving = false;
      saveButton.disabled = false;
      return;
    }

    try {
      const { error } = await supabase.from("student_profiles").upsert(payload, { onConflict: "user_id" });
      if (error) throw error;
      if (requestVersion !== version || userId !== getCurrentUserId()) return;
      message.textContent = "Your private career profile has been saved.";
    } catch (error) {
      if (requestVersion === version && userId === getCurrentUserId()) {
        message.textContent = `Career profile could not be saved: ${parseDatabaseError(error)}`;
      }
    } finally {
      if (requestVersion === version) {
        saving = false;
        saveButton.disabled = false;
      }
    }
  }

  async function saveSectorPreferences() {
    if (!supabase || !userId || saving) return;
    const version = requestVersion;
    saving = true;
    sectorSaveButton.disabled = true;
    sectorMessage.textContent = "Saving your sector preferences…";
    const preferences = sectors.map((sector, index) => ({
      name: sector.name,
      preference: sector.preference,
      rank: index + 1,
    }));
    try {
      const { error } = await supabase.rpc("save_student_sector_preferences", {
        p_preferences: preferences,
      });
      if (error) throw error;
      if (requestVersion !== version || userId !== getCurrentUserId()) return;
      sectorMessage.textContent = "Your ranked sector preferences have been saved.";
    } catch (error) {
      if (requestVersion === version && userId === getCurrentUserId()) {
        sectorMessage.textContent = `Sector preferences could not be saved: ${parseDatabaseError(error)}`;
      }
    } finally {
      if (requestVersion === version) {
        saving = false;
        sectorSaveButton.disabled = false;
      }
    }
  }

  form.addEventListener("submit", (event) => void saveProfile(event));
  sectorAddButton.addEventListener("click", addSector);
  sectorInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addSector();
    }
  });
  sectorSaveButton.addEventListener("click", () => void saveSectorPreferences());

  function reset() {
    requestVersion += 1;
    userId = null;
    saving = false;
    sectors = [];
    form.reset();
    message.textContent = "";
    sectorMessage.textContent = "";
    renderSectors();
    saveButton.disabled = false;
    sectorSaveButton.disabled = false;
  }

  return { load, reset };
}
