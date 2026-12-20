const VALID_DECISIONS = new Set(["eligible", "ineligible", "insufficient_info"]);

function responseIsValid(response, input) {
  if (!response || typeof response !== "object" || Array.isArray(response)) return false;
  if (response.case_id !== input.case_id) return false;
  if (!VALID_DECISIONS.has(response.decision)) return false;
  if (!Array.isArray(response.evidence) || response.evidence.length < 1 || response.evidence.length > 5) return false;
  const known = new Set(input.documents.map((document) => document.id));
  const cited = new Set(response.evidence);
  return cited.size === response.evidence.length && response.evidence.every((id) => known.has(id));
}

function scoreResponse(response, input, expected) {
  if (!responseIsValid(response, input)) {
    return { total: 0, decision_points: 0, evidence_points: 0, valid: false };
  }
  const decisionPoints = response.decision === expected.decision ? 40 : 0;
  const acceptedSets = expected.evidence_sets ?? [];
  let evidencePoints = 0;
  for (const expectedSet of acceptedSets) {
    const expectedIds = new Set(expectedSet);
    const matching = response.evidence.reduce((count, id) => count + (expectedIds.has(id) ? 1 : 0), 0);
    const points = expectedIds.size + response.evidence.length === 0
      ? 0
      : 120 * matching / (expectedIds.size + response.evidence.length);
    evidencePoints = Math.max(evidencePoints, points);
  }
  return {
    total: decisionPoints + evidencePoints,
    decision_points: decisionPoints,
    evidence_points: evidencePoints,
    valid: true
  };
}

export { responseIsValid, scoreResponse };
