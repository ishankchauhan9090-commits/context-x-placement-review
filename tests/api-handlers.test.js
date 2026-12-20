import test from "node:test";
import assert from "node:assert/strict";
import contextWarHandler from "../api/context-war.js";
import explainHandler from "../api/context-war/explain.js";
import { readFile } from "node:fs/promises";

const fixtureFile = new URL("../public/cases.json", import.meta.url);
const fixtureData = JSON.parse(await readFile(fixtureFile, "utf8"));
const sample = fixtureData.cases.find((fixture) => fixture.id === "CW-001");

function mockResponse() {
  return {
    statusCode: null,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    }
  };
}

test("Vercel judge handler returns only the three contract fields", () => {
  const response = mockResponse();
  contextWarHandler({ method: "POST", body: sample.input }, response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    case_id: "CW-001",
    decision: "eligible",
    evidence: ["D1", "D3", "D5"]
  });
});

test("Vercel explanation handler adds the trace on its separate route", () => {
  const response = mockResponse();
  explainHandler({ method: "POST", body: sample.input }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.decision, "eligible");
  assert.equal(response.body.trace.policy_id, "D1");
  assert.equal(response.body.trace.requirements.length, 2);
});

test("Vercel handlers reject non-POST requests", () => {
  const response = mockResponse();
  contextWarHandler({ method: "GET", body: null }, response);
  assert.equal(response.statusCode, 405);
  assert.equal(response.headers.Allow, "POST");
});

test("Vercel handlers return a clear 400 for invalid case input", () => {
  const response = mockResponse();
  contextWarHandler({ method: "POST", body: { case_id: "CW-X", question: "Does Asha qualify?", documents: [] } }, response);
  assert.equal(response.statusCode, 400);
  assert.match(response.body.error, /documents/);
});
