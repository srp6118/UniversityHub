// Pure parsing and matching helpers shared by the browser and the Edge Function.
const PROVIDER_HOSTS = Object.freeze({
  greenhouse: new Set(["boards.greenhouse.io", "job-boards.greenhouse.io"]),
  lever: new Set(["jobs.lever.co", "jobs.eu.lever.co"]),
  ashby: new Set(["jobs.ashbyhq.com"]),
});

const OPPORTUNITY_TYPES = [
  "spring_week",
  "summer_internship",
  "industrial_placement",
  "year_in_industry",
  "graduate_scheme",
  "degree_apprenticeship",
  "apprenticeship",
  "insight_programme",
  "work_shadowing",
  "part_time",
  "research_placement",
  "virtual_work_experience",
  "volunteering",
  "career_event",
  "internship",
  "other",
  "unknown",
];

const OPPORTUNITY_TYPE_LABELS = Object.freeze({
  spring_week: "Spring week",
  summer_internship: "Summer internship",
  industrial_placement: "Industrial placement",
  year_in_industry: "Year in industry",
  graduate_scheme: "Graduate scheme",
  degree_apprenticeship: "Degree apprenticeship",
  apprenticeship: "Apprenticeship",
  insight_programme: "Insight programme",
  work_shadowing: "Work shadowing",
  part_time: "Part-time",
  research_placement: "Research placement",
  virtual_work_experience: "Virtual work experience",
  volunteering: "Volunteering",
  career_event: "Career event",
  internship: "Internship",
  other: "Other",
  unknown: "Type not specified",
});

/**
 * Validate and extract a board identifier from a public ATS job-board URL.
 * The returned provider and region determine fixed API hosts; callers must not fetch the input URL.
 * @param {string} input
 */
export function parseOpportunityBoardUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Enter a valid official job-board URL.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  ) {
    throw new Error("Use a public HTTPS job-board URL without credentials or query parameters.");
  }

  const host = url.hostname.toLowerCase();
  const [slug, ...remainingPath] = url.pathname.split("/").filter(Boolean);
  if (!slug || remainingPath.length || !/^[A-Za-z0-9._-]{1,120}$/.test(slug)) {
    throw new Error("The job-board URL must point to a single employer board.");
  }
  if (PROVIDER_HOSTS.greenhouse.has(host)) {
    return { provider: "greenhouse", region: "global", slug, boardUrl: url.href.replace(/\/$/, "") };
  }
  if (PROVIDER_HOSTS.lever.has(host)) {
    return {
      provider: "lever",
      region: host === "jobs.eu.lever.co" ? "eu" : "global",
      slug,
      boardUrl: url.href.replace(/\/$/, ""),
    };
  }
  if (PROVIDER_HOSTS.ashby.has(host)) {
    return { provider: "ashby", region: "global", slug, boardUrl: url.href.replace(/\/$/, "") };
  }
  throw new Error("Only Greenhouse, Lever and Ashby public job boards are supported.");
}

/**
 * Accept application URLs only when they stay on the employer's corresponding official ATS board.
 * @param {string} provider
 * @param {string} slug
 * @param {unknown} input
 */
export function normalizeOfficialOpportunityUrl(provider, slug, input) {
  if (typeof input !== "string" || !PROVIDER_HOSTS[provider]) return null;
  try {
    const url = new URL(input);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !PROVIDER_HOSTS[provider].has(url.hostname.toLowerCase()) ||
      url.pathname.split("/").filter(Boolean)[0]?.toLowerCase() !== slug.toLowerCase()
    ) {
      return null;
    }
    url.search = "";
    url.hash = "";
    url.pathname = url.pathname.replace(/\/+$/, "");
    return url.href;
  } catch {
    return null;
  }
}

/**
 * @param {unknown} value
 * @param {number} [maxLength]
 */
export function cleanOpportunityText(value, maxLength = 5000) {
  if (typeof value !== "string") return null;
  const text = value
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;|&(?:nbsp|lt|gt|quot|apos);|&#(\d+);|&#x([0-9a-f]+);/gi, (entity, decimal, hex) => {
      if (decimal || hex) {
        const codePoint = decimal ? Number(decimal) : Number.parseInt(hex, 16);
        return codePoint <= 0x10ffff && !(codePoint >= 0xd800 && codePoint <= 0xdfff)
          ? String.fromCodePoint(codePoint)
          : " ";
      }
      const entities = { "&amp;": "&", "&nbsp;": " ", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };
      return entities[entity.toLowerCase()] ?? entity;
    })
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return text ? text.slice(0, maxLength) : null;
}

/**
 * @param {string} title
 */
export function classifyOpportunityType(title) {
  const value = String(title ?? "").toLowerCase();
  const includes = (pattern) => pattern.test(value);
  if (includes(/\bspring\s+week\b/)) return "spring_week";
  if (includes(/\b(insight|insights)\s+(programme|program|week)\b/)) return "insight_programme";
  if (includes(/\b(degree|graduate)\s+apprenticeship\b/)) return "degree_apprenticeship";
  if (includes(/\b(apprentice|apprenticeship)\b/)) return "apprenticeship";
  if (includes(/\byear\s+in\s+industry\b/)) return "year_in_industry";
  if (includes(/\b(industrial|industry|sandwich)\s+placement\b/)) return "industrial_placement";
  if (includes(/\bsummer\b/) && includes(/\bintern(ship)?\b/)) return "summer_internship";
  if (includes(/\bgraduate\s+(scheme|programme|program)\b/)) return "graduate_scheme";
  if (includes(/\bwork\s+shadow(ing)?\b/)) return "work_shadowing";
  if (includes(/\bpart[\s-]?time\b/)) return "part_time";
  if (includes(/\bresearch\s+(placement|intern(ship)?)\b/)) return "research_placement";
  if (includes(/\bvirtual\s+(work\s+experience|experience|intern(ship)?)\b/)) return "virtual_work_experience";
  if (includes(/\bvolunteer(ing)?\b/)) return "volunteering";
  if (includes(/\bcareer\s+(event|fair|programme|program)\b/)) return "career_event";
  if (includes(/\bintern(ship)?\b/)) return "internship";
  return "unknown";
}

/**
 * @param {unknown} location
 * @param {unknown} explicitCountry
 */
export function getOpportunityCountryCode(location, explicitCountry) {
  const country = typeof explicitCountry === "string" ? explicitCountry.trim().toLowerCase() : "";
  const value = `${country} ${typeof location === "string" ? location : ""}`.toLowerCase();
  if (/\b(united kingdom|great britain|england|scotland|wales|northern ireland|uk|gb)\b/.test(value)) return "GB";
  if (/\b(united states|usa|u\.s\.a\.|us)\b/.test(value)) return "US";
  if (/\b(ireland|republic of ireland)\b/.test(value)) return "IE";
  if (/\b(canada)\b/.test(value)) return "CA";
  if (/\b(australia)\b/.test(value)) return "AU";
  if (/^[A-Za-z]{2}$/.test(country)) return country.toUpperCase();
  return null;
}

/**
 * @param {unknown} value
 */
function parsePublishedDate(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * @param {unknown} value
 */
function normalizeWorkArrangement(value) {
  if (typeof value !== "string") return "unknown";
  const text = value.toLowerCase();
  if (text.includes("remote")) return "remote";
  if (text.includes("hybrid")) return "hybrid";
  if (text.includes("on-site") || text.includes("onsite") || text.includes("on site")) return "on_site";
  return "unknown";
}

/**
 * @param {unknown} rawCompensation
 * @param {unknown} salaryMin
 * @param {unknown} salaryMax
 * @param {unknown} currency
 */
function normalizeCompensation(rawCompensation, salaryMin, salaryMax, currency, description) {
  const text = cleanOpportunityText(rawCompensation, 240);
  const min = typeof salaryMin === "number" && Number.isFinite(salaryMin) ? salaryMin : null;
  const max = typeof salaryMax === "number" && Number.isFinite(salaryMax) ? salaryMax : null;
  const isGbp = typeof currency === "string" && currency.toUpperCase() === "GBP";
  const salaryMinGbp = isGbp && min !== null && min >= 0 ? min : null;
  const salaryMaxGbp = isGbp && max !== null && max >= 0 ? max : null;
  let paid = null;
  if (salaryMinGbp !== null || salaryMaxGbp !== null) paid = true;
  else if (/\b(unpaid|voluntary|no salary|no compensation)\b/i.test(`${text ?? ""} ${description ?? ""}`)) paid = false;
  else if (/\bpaid\s+(internship|placement|role|position|opportunity|programme|program|work)\b|£\s?\d/i.test(`${text ?? ""} ${description ?? ""}`)) paid = true;
  return { compensationText: text, salaryMinGbp, salaryMaxGbp, paid };
}

/**
 * @param {object} source
 * @param {unknown} posting
 * @returns {Record<string, unknown> | null}
 */
export function normalizeOpportunityPosting(source, posting) {
  if (!posting || typeof posting !== "object") return null;
  const item = /** @type {Record<string, any>} */ (posting);
  let id;
  let title;
  let location;
  let workplace;
  let url;
  let description;
  let compensation;
  let salaryMin;
  let salaryMax;
  let currency;
  let published;
  let explicitCountry;

  if (source.provider === "greenhouse") {
    id = item.id;
    title = item.title;
    location = item.location?.name;
    url = item.absolute_url;
    description = item.content;
    published = item.updated_at;
    explicitCountry = item.location?.country;
  } else if (source.provider === "lever") {
    id = item.id;
    title = item.text;
    location = item.categories?.location;
    workplace = item.workplaceType;
    url = item.hostedUrl;
    description = item.descriptionPlain || item.description;
    published = item.createdAt;
    explicitCountry = item.categories?.country;
    compensation = item.salaryDescription || item.salaryRange?.text;
    salaryMin = item.salaryRange?.min;
    salaryMax = item.salaryRange?.max;
    currency = item.salaryRange?.currency;
  } else if (source.provider === "ashby") {
    id = item.id || item.jobId;
    title = item.title;
    location = item.location;
    workplace = item.workplaceType || (item.isRemote === true ? "remote" : null);
    url = item.jobUrl || item.applyUrl;
    description = item.descriptionPlain || item.description;
    published = item.publishedAt;
    explicitCountry = item.address?.addressCountry || item.country;
    compensation = item.compensation?.compensationTierSummary || item.compensation?.scrapeableCompensationSalarySummary;
    salaryMin = item.compensation?.minValue;
    salaryMax = item.compensation?.maxValue;
    currency = item.compensation?.currencyCode;
  } else {
    return null;
  }

  const externalId = typeof id === "string" || typeof id === "number" ? String(id).slice(0, 200) : "";
  const safeTitle = cleanOpportunityText(title, 240);
  const officialUrl = normalizeOfficialOpportunityUrl(source.provider, source.board_slug, url);
  if (!externalId || !safeTitle || !officialUrl) return null;

  const safeDescription = cleanOpportunityText(description, 5000);
  const normalizedCompensation = normalizeCompensation(compensation, salaryMin, salaryMax, currency, safeDescription);
  const locationText = cleanOpportunityText(location, 240);
  const arrangement = normalizeWorkArrangement(workplace);

  return {
    external_id: externalId,
    title: safeTitle,
    opportunity_type: classifyOpportunityType(safeTitle),
    location: locationText,
    country_code: getOpportunityCountryCode(locationText, explicitCountry),
    work_arrangement: arrangement,
    application_deadline: null,
    compensation_text: normalizedCompensation.compensationText,
    salary_min_gbp: normalizedCompensation.salaryMinGbp,
    salary_max_gbp: normalizedCompensation.salaryMaxGbp,
    paid: normalizedCompensation.paid,
    duration: null,
    eligible_study_years: [],
    degree_subjects: [],
    degree_requirements: null,
    description: safeDescription,
    official_url: officialUrl,
    published_at: parsePublishedDate(published),
  };
}

/**
 * Keep the first normalized posting for an external ID or canonical application URL.
 * @param {Array<Record<string, unknown> | null>} postings
 */
export function deduplicateOpportunityPostings(postings) {
  const seenIds = new Set();
  const seenUrls = new Set();
  const unique = [];
  for (const posting of postings) {
    if (
      !posting ||
      typeof posting.external_id !== "string" ||
      typeof posting.official_url !== "string" ||
      seenIds.has(posting.external_id) ||
      seenUrls.has(posting.official_url)
    ) continue;
    seenIds.add(posting.external_id);
    seenUrls.add(posting.official_url);
    unique.push(posting);
  }
  return unique;
}

/**
 * Match explicit student preferences without inferring eligibility or protected characteristics.
 * @param {Record<string, any>} opportunity
 * @param {Record<string, any>} profile
 * @returns {{ score: number, reasons: string[] }}
 */
export function explainOpportunityMatch(opportunity, profile = {}) {
  const reasons = [];
  let score = 0;
  const normalized = (value) => String(value ?? "").trim().toLowerCase();
  const profileInterests = profile.career_interests ?? profile.interests;
  const interests = Array.isArray(profileInterests) ? profileInterests.map(normalized) : [];
  const skills = Array.isArray(profile.skills) ? profile.skills.map(normalized) : [];
  const location = normalized(opportunity.location);
  const opportunityText = normalized(`${opportunity.title ?? ""} ${opportunity.industry ?? ""} ${opportunity.description ?? ""}`);
  const profileYear = normalized(profile.year_of_study ?? profile.yearOfStudy);
  const eligibleYears = Array.isArray(opportunity.eligible_study_years)
    ? opportunity.eligible_study_years.map(normalized)
    : [];
  const locations = Array.isArray(profile.preferred_locations)
    ? profile.preferred_locations.map(normalized)
    : Array.isArray(profile.preferredLocations)
      ? profile.preferredLocations.map(normalized)
      : [];

  const matchedInterest = interests.find((interest) => interest && opportunityText.includes(interest));
  if (matchedInterest) {
    score += 3;
    reasons.push(`Matches your ${matchedInterest} interests`);
  }
  const matchedSkill = skills.find((skill) => skill && opportunityText.includes(skill));
  if (matchedSkill) {
    score += 1;
    reasons.push(`Related to your ${matchedSkill} skill`);
  }
  const matchedLocation = locations.find((preferred) => preferred && location.includes(preferred));
  if (matchedLocation) {
    score += 2;
    reasons.push(`Available in ${profile.preferred_locations?.find?.((value) => normalized(value) === matchedLocation) ?? matchedLocation}`);
  }
  if (profileYear && eligibleYears.includes(profileYear)) {
    score += 2;
    reasons.push(`Suitable for year ${profileYear}`);
  }
  const arrangements = Array.isArray(profile.work_arrangements)
    ? profile.work_arrangements.map(normalized)
    : [];
  const opportunityArrangement = opportunity.work_arrangement === "on_site"
    ? "onsite"
    : normalized(opportunity.work_arrangement);
  if (["remote", "hybrid", "onsite"].includes(opportunityArrangement) && arrangements.includes(opportunityArrangement)) {
    score += 1;
    const label = opportunityArrangement === "onsite" ? "on-site" : opportunityArrangement;
    reasons.push(`Offers ${label} working`);
  }
  const subject = normalized(profile.degree_subject);
  const degreeSubjects = Array.isArray(opportunity.degree_subjects)
    ? opportunity.degree_subjects.map(normalized)
    : [];
  if (subject && degreeSubjects.includes(subject)) {
    score += 2;
    reasons.push("Accepts your degree subject");
  }
  return { score, reasons };
}

export { OPPORTUNITY_TYPES, OPPORTUNITY_TYPE_LABELS };
