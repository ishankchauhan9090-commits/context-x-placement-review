import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { evaluateCase } from "../src/decision-engine.js";
import { responseIsValid, scoreResponse } from "../src/scoring.js";

const fixturePath = new URL("../public/cases.json", import.meta.url);
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));

function localCase(policy, records, caseId = "LOCAL", question = "Does Asha qualify for the Nexa drive?") {
  return {
    case_id: caseId,
    question,
    documents: [{ id: "P1", text: policy }, ...records]
  };
}

for (const fixture of fixtures.cases) {
  test(fixture.id + " — " + fixture.title, () => {
    const result = evaluateCase(fixture.input);
    assert.equal(result.response.case_id, fixture.id);
    assert.equal(result.response.decision, fixture.expected.decision);
    assert.deepEqual(result.response.evidence, fixture.expected.evidence_sets[0]);
    assert.ok(result.response.evidence.length >= 1 && result.response.evidence.length <= 5);
    assert.equal(new Set(result.response.evidence).size, result.response.evidence.length);
    assert.ok(result.response.evidence.every((id) => fixture.input.documents.some((document) => document.id === id)));
  });
}

test("published evidence formula matches the official 100, 88 and 85 examples", () => {
  const fixture = fixtures.cases.find((entry) => entry.id === "CW-001");
  const exact = { case_id: "CW-001", decision: "eligible", evidence: ["D1", "D3", "D5"] };
  const short = { case_id: "CW-001", decision: "eligible", evidence: ["D1", "D3"] };
  const padded = { case_id: "CW-001", decision: "eligible", evidence: ["D1", "D3", "D5", "D2", "D4"] };
  assert.equal(scoreResponse(exact, fixture.input, fixture.expected).total, 100);
  assert.equal(scoreResponse(short, fixture.input, fixture.expected).total, 88);
  assert.equal(scoreResponse(padded, fixture.input, fixture.expected).total, 85);
});

test("invalid citation IDs or duplicates receive zero", () => {
  const fixture = fixtures.cases.find((entry) => entry.id === "CW-001");
  const unknown = { case_id: "CW-001", decision: "eligible", evidence: ["D1", "UNKNOWN"] };
  const duplicate = { case_id: "CW-001", decision: "eligible", evidence: ["D1", "D1"] };
  assert.equal(responseIsValid(unknown, fixture.input), false);
  assert.equal(scoreResponse(unknown, fixture.input, fixture.expected).total, 0);
  assert.equal(responseIsValid(duplicate, fixture.input), false);
  assert.equal(scoreResponse(duplicate, fixture.input, fixture.expected).total, 0);
});

test("duplicate document IDs are rejected before evaluation", () => {
  const fixture = fixtures.cases[0];
  const input = {
    ...fixture.input,
    documents: [...fixture.input.documents, { id: "D1", text: "duplicate" }]
  };
  assert.throws(() => evaluateCase(input), /unique/);
});

test("the one-fact counterfactual flips eligible to ineligible", () => {
  const eligible = fixtures.cases.find((entry) => entry.id === "CW-001").input;
  const changed = {
    ...eligible,
    case_id: "CW-COUNTERFACTUAL",
    documents: eligible.documents.map((document) =>
      document.id === "D3" ? { ...document, text: "Official transcript, Asha: CGPA 6.8." } : document
    )
  };
  assert.equal(evaluateCase(eligible).response.decision, "eligible");
  assert.equal(evaluateCase(changed).response.decision, "ineligible");
});

test("the noisy packet contains exactly 30 records", () => {
  const fixture = fixtures.cases.find((entry) => entry.id === "CW-008");
  assert.equal(fixture.input.documents.length, 30);
});

test("reads several numeric criteria written in different common forms", () => {
  const input = localCase(
    "Nexa eligibility policy (final): CGPA must be no less than 7.0; attendance must be at least 75%; aggregate should be at least 60%.",
    [
      { id: "R1", text: "Official transcript, Asha: CGPA of 7.2." },
      { id: "R2", text: "Attendance record, Asha: attendance is 80%." },
      { id: "R3", text: "Official marksheet, Asha: aggregate 65 percent." }
    ],
    "LOCAL-NUMERIC"
  );
  const result = evaluateCase(input);
  assert.equal(result.response.decision, "eligible");
  assert.deepEqual(result.response.evidence.slice().sort(), ["P1", "R1", "R2", "R3"].sort());
  assert.equal(result.trace.requirements.length, 3);
});

test("reads upper limits and number words for backlogs", () => {
  const input = localCase(
    "Nexa placement policy (final): CGPA of 7.0 or higher and a maximum of one active backlog.",
    [
      { id: "R1", text: "Official transcript, Asha: CGPA 7.3." },
      { id: "R2", text: "Exam cell record, Asha: one active backlog." }
    ],
    "LOCAL-BOUND"
  );
  const result = evaluateCase(input);
  assert.equal(result.response.decision, "eligible");
  assert.deepEqual(result.response.evidence, ["P1", "R1", "R2"]);
});

test("applies strict greater-than limits at the boundary", () => {
  const input = localCase(
    "Nexa placement policy (final): CGPA must be more than 7.0 and backlog count cannot exceed one.",
    [
      { id: "R1", text: "Official transcript, Asha: CGPA 7.0." },
      { id: "R2", text: "Exam cell record, Asha: no active backlogs." }
    ],
    "LOCAL-STRICT-BOUND"
  );
  const result = evaluateCase(input);
  assert.equal(result.response.decision, "ineligible");
  assert.deepEqual(result.response.evidence, ["P1", "R1"]);
});

test("checks an allowed branch and cites the failing branch", () => {
  const policy = "Nexa eligibility policy (final): only CSE and ECE branches are eligible and CGPA must be at least 7.0.";
  const passingRecords = [
    { id: "R1", text: "Official transcript, Asha: CGPA 8.1." },
    { id: "R2", text: "Registrar record, Asha: branch is CSE." }
  ];
  const passing = evaluateCase(localCase(policy, passingRecords, "LOCAL-BRANCH-PASS"));
  assert.equal(passing.response.decision, "eligible");
  assert.ok(passing.response.evidence.includes("R2"));

  const records = [
    { id: "R1", text: "Official transcript, Asha: CGPA 8.1." },
    { id: "R2", text: "Registrar record, Asha: branch is Mechanical Engineering." }
  ];
  const result = evaluateCase(localCase(policy, records, "LOCAL-BRANCH"));
  assert.equal(result.response.decision, "ineligible");
  assert.deepEqual(result.response.evidence, ["P1", "R2"]);
});

test("checks degree eligibility and disciplinary standing", () => {
  const input = localCase(
    "Nexa graduate trainee policy (final): only B.Tech and B.E. degrees are eligible, and applicants must be in good standing.",
    [
      { id: "R1", text: "Registrar record, Asha: degree B.E. in Computer Engineering." },
      { id: "R2", text: "Student affairs office, Asha: good standing." }
    ],
    "LOCAL-DEGREE"
  );
  const result = evaluateCase(input);
  assert.equal(result.response.decision, "eligible");
  assert.deepEqual(result.response.evidence.slice().sort(), ["P1", "R1", "R2"].sort());
});

test("checks a graduation-year requirement alongside GPA", () => {
  const input = localCase(
    "Nexa eligibility policy (final): applicants graduating in 2026 need a GPA of at least 3.0.",
    [
      { id: "R1", text: "Registrar record, Asha: graduation year 2026." },
      { id: "R2", text: "Official transcript, Asha: GPA 3.2." }
    ],
    "LOCAL-YEAR"
  );
  const result = evaluateCase(input);
  assert.equal(result.response.decision, "eligible");
  assert.deepEqual(result.response.evidence, ["P1", "R1", "R2"]);
});

test("reports insufficient information when equally relevant final policies disagree", () => {
  const input = {
    case_id: "LOCAL-POLICY-CONFLICT",
    question: "Does Asha qualify for the Nexa drive?",
    documents: [
      { id: "P1", text: "Nexa drive policy (final): CGPA of at least 7.0." },
      { id: "P2", text: "Nexa drive eligibility policy (final): CGPA of at least 8.0." },
      { id: "R1", text: "Official transcript, Asha: CGPA 7.5." }
    ]
  };
  const result = evaluateCase(input);
  assert.equal(result.response.decision, "insufficient_info");
  assert.deepEqual(result.response.evidence, ["P1", "P2"]);
});

test("a proven failure wins even while a separate policy fact is missing", () => {
  const input = localCase(
    "Nexa eligibility policy (final): CGPA at least 7.0 and attendance at least 75%.",
    [{ id: "R1", text: "Official transcript, Asha: CGPA 6.5." }],
    "LOCAL-DISQUALIFIER"
  );
  const result = evaluateCase(input);
  assert.equal(result.response.decision, "ineligible");
  assert.deepEqual(result.response.evidence, ["P1", "R1"]);
});

test("does not call a case eligible when it cannot parse another policy condition", () => {
  const input = localCase(
    "Nexa drive policy (final): CGPA at least 7.0 and applicants must hold a valid internship certificate.",
    [{ id: "R1", text: "Official transcript, Asha: CGPA 7.5." }],
    "LOCAL-UNKNOWN-RULE"
  );
  const result = evaluateCase(input);
  assert.equal(result.response.decision, "insufficient_info");
  assert.deepEqual(result.response.evidence, ["P1"]);
  assert.match(result.trace.requirements.find((requirement) => requirement.kind === "unsupported").detail, /does not recognize/);
});

test("does not turn an unresolved OR rule into two mandatory conditions", () => {
  const input = localCase(
    "Nexa drive policy (final): CGPA at least 7.0 or attendance at least 75%.",
    [
      { id: "R1", text: "Official transcript, Asha: CGPA 6.5." },
      { id: "R2", text: "Attendance record, Asha: attendance 90%." }
    ],
    "LOCAL-OR-RULE"
  );
  const result = evaluateCase(input);
  assert.equal(result.response.decision, "insufficient_info");
  assert.deepEqual(result.response.evidence, ["P1"]);
});

test("verified records outrank a student's self-reported value", () => {
  const input = localCase(
    "Nexa drive policy (final): CGPA at least 7.0.",
    [
      { id: "R1", text: "Official transcript, Asha: CGPA 7.2." },
      { id: "R2", text: "Asha says her CGPA is 8.5." }
    ],
    "LOCAL-AUTHORITY"
  );
  const result = evaluateCase(input);
  assert.equal(result.response.decision, "eligible");
  assert.deepEqual(result.response.evidence, ["P1", "R1"]);
});

test("filters records by the named student in the question", () => {
  const input = localCase(
    "Nexa drive policy (final): CGPA at least 7.0.",
    [
      { id: "R1", text: "Official transcript, Asha: CGPA 7.2." },
      { id: "R2", text: "Registrar report, Ravi: CGPA 5.4." }
    ],
    "LOCAL-TARGET",
    "Does Ravi qualify for the Nexa drive?"
  );
  const result = evaluateCase(input);
  assert.equal(result.response.decision, "ineligible");
  assert.deepEqual(result.response.evidence, ["P1", "R2"]);
});

test("uses only one pair of records to prove a multi-record conflict", () => {
  const input = localCase(
    "Nexa drive policy (final): CGPA at least 7.0.",
    [
      { id: "R1", text: "Official transcript, Asha: CGPA 7.2." },
      { id: "R2", text: "Registrar report, Asha: CGPA 6.8." },
      { id: "R3", text: "Exam cell report, Asha: CGPA 7.1." },
      { id: "R4", text: "Certified record, Asha: CGPA 7.3." }
    ],
    "LOCAL-MIN-CONFLICT"
  );
  const result = evaluateCase(input);
  assert.equal(result.response.decision, "insufficient_info");
  assert.equal(result.response.evidence.length, 3);
  assert.ok(result.response.evidence.includes("P1"));
  assert.equal(result.response.evidence.filter((id) => id !== "P1").length, 2);
});
