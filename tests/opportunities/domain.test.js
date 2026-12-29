import test from "node:test";
import assert from "node:assert/strict";

import {
  cleanOpportunityText,
  classifyOpportunityType,
  deduplicateOpportunityPostings,
  explainOpportunityMatch,
  getOpportunityCountryCode,
  normalizeOpportunityPosting,
  parseOpportunityBoardUrl,
} from "../../supabase/functions/_shared/opportunity-domain.js";

test("accepts only supported public job-board hosts and extracts a board slug", () => {
  assert.deepEqual(
    parseOpportunityBoardUrl("https://jobs.eu.lever.co/example/"),
    {
      provider: "lever",
      region: "eu",
      slug: "example",
      boardUrl: "https://jobs.eu.lever.co/example",
    },
  );
  assert.throws(() => parseOpportunityBoardUrl("https://jobs.lever.co.attacker.example/board"));
  assert.throws(() => parseOpportunityBoardUrl("http://jobs.lever.co/example"));
  assert.throws(() => parseOpportunityBoardUrl("https://jobs.lever.co/example?redirect=https://attacker.example"));
  assert.throws(() => parseOpportunityBoardUrl("https://jobs.lever.co/example/department"));
});

test("normalizes provider listings without inventing unpublished details", () => {
  const greenhouse = normalizeOpportunityPosting(
    { provider: "greenhouse", board_slug: "example" },
    {
      id: 21,
      title: "Summer Software Internship",
      location: { name: "London, United Kingdom" },
      absolute_url: "https://boards.greenhouse.io/example/jobs/21?gh_src=tracking",
      content: "<p>Paid placement for students.</p>",
      updated_at: "2026-03-04T12:00:00Z",
    },
  );
  assert.equal(greenhouse.opportunity_type, "summer_internship");
  assert.equal(greenhouse.country_code, "GB");
  assert.equal(greenhouse.description, "Paid placement for students.");
  assert.equal(greenhouse.paid, true);
  assert.equal(greenhouse.application_deadline, null);
  assert.equal(greenhouse.eligible_study_years.length, 0);
  assert.equal(greenhouse.official_url, "https://boards.greenhouse.io/example/jobs/21");

  const ashby = normalizeOpportunityPosting(
    { provider: "ashby", board_slug: "example" },
    {
      id: "job-22",
      title: "Remote Research Internship",
      workplaceType: "Remote",
      jobUrl: "https://jobs.ashbyhq.com/example/job-22",
      compensation: {
        compensationTierSummary: "£24,000 per year",
        minValue: 24000,
        maxValue: 25000,
        currencyCode: "GBP",
      },
    },
  );
  assert.equal(ashby.work_arrangement, "remote");
  assert.equal(ashby.salary_min_gbp, 24000);
  assert.equal(ashby.paid, true);
  assert.equal(ashby.country_code, null);
});

test("rejects unsafe application links and removes HTML markup from descriptions", () => {
  const listing = normalizeOpportunityPosting(
    { provider: "lever", board_slug: "example" },
    {
      id: "job-23",
      text: "Graduate scheme",
      hostedUrl: "https://jobs.lever.co.attacker.example/example/job-23",
      description: "<img src=x onerror=alert(1)>",
    },
  );
  assert.equal(listing, null);
  assert.equal(cleanOpportunityText("<b>Good</b> &amp; &#x1F4DA;"), "Good & 📚");
  assert.doesNotThrow(() => cleanOpportunityText("Bad entity: &#99999999;"));
});

test("deduplicates source responses by external ID and official application URL", () => {
  const first = { external_id: "job-1", official_url: "https://jobs.lever.co/example/1" };
  const duplicateId = { external_id: "job-1", official_url: "https://jobs.lever.co/example/1-copy" };
  const duplicateUrl = { external_id: "job-2", official_url: first.official_url };
  assert.deepEqual(deduplicateOpportunityPostings([first, duplicateId, duplicateUrl, null]), [first]);
});

test("classifies only explicitly named opportunity types and requires explicit UK evidence", () => {
  assert.equal(classifyOpportunityType("Degree Apprenticeship - Engineering"), "degree_apprenticeship");
  assert.equal(classifyOpportunityType("Apprenticeship - Engineering"), "apprenticeship");
  assert.equal(classifyOpportunityType("Early Careers - Finance"), "unknown");
  assert.equal(getOpportunityCountryCode("London", null), null);
  assert.equal(getOpportunityCountryCode("London, UK", null), "GB");
});

test("provides match explanations only for explicit profile/listing intersections", () => {
  const matched = explainOpportunityMatch(
    {
      title: "Finance summer internship",
      industry: "Finance",
      location: "Birmingham",
      work_arrangement: "remote",
      eligible_study_years: ["1"],
    },
    {
      career_interests: ["Finance"],
      interests: ["Finance"],
      preferred_locations: ["Birmingham"],
      year_of_study: "1",
      work_arrangements: ["remote"],
    },
  );
  assert.deepEqual(matched.reasons, [
    "Matches your finance interests",
    "Available in Birmingham",
    "Suitable for year 1",
    "Offers remote working",
  ]);
  assert.equal(matched.score, 8);

  const unknownEligibility = explainOpportunityMatch(
    { title: "Opportunity", eligible_study_years: [] },
    { year_of_study: "2" },
  );
  assert.deepEqual(unknownEligibility.reasons, []);
  assert.deepEqual(
    explainOpportunityMatch(
      { title: "Opportunity", work_arrangement: "hybrid" },
      { work_arrangements: ["hybrid"] },
    ).reasons,
    ["Offers hybrid working"],
  );
  assert.deepEqual(
    explainOpportunityMatch(
      { title: "Opportunity", work_arrangement: "on_site" },
      { work_arrangements: ["onsite"] },
    ).reasons,
    ["Offers on-site working"],
  );
});
