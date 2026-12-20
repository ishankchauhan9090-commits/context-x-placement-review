const NUMERIC_METRICS = [
  { key: "cgpa", label: "CGPA", pattern: /\b(?:cgpa|cumulative\s+gpa|cumulative grade point average)\b/gi },
  { key: "gpa", label: "GPA", pattern: /(?<!cumulative\s)\bgpa\b/gi },
  { key: "attendance", label: "attendance", pattern: /\battendance(?:\s+percentage|\s+rate)?\b/gi },
  { key: "percentage", label: "percentage", pattern: /\bpercentage\b/gi },
  { key: "marks", label: "marks", pattern: /\bmarks?\b/gi },
  { key: "score", label: "score", pattern: /\b(?:entrance\s+)?(?:test\s+)?score\b/gi },
  { key: "aggregate", label: "aggregate", pattern: /\b(?:aggregate|overall\s+percentage)\b/gi }
];

const BRANCH_ALIASES = [
  { value: "CSE", pattern: /\bCSE\b/ },
  { value: "CSE", pattern: /\bcomputer science(?: and engineering)?\b/i },
  { value: "IT", pattern: /\bIT\b/ },
  { value: "IT", pattern: /\binformation technology\b/i },
  { value: "ECE", pattern: /\bECE\b/ },
  { value: "ECE", pattern: /\belectronics and communication(?: engineering)?\b/i },
  { value: "EEE", pattern: /\bEEE\b/ },
  { value: "EEE", pattern: /\belectrical and electronics(?: engineering)?\b/i },
  { value: "ME", pattern: /\bME\b|\bMECH\b/ },
  { value: "ME", pattern: /\bmechanical(?: engineering)?\b/i },
  { value: "CE", pattern: /\bCE\b/ },
  { value: "CE", pattern: /\bcivil(?: engineering)?\b/i },
  { value: "EE", pattern: /\bEE\b/ },
  { value: "EE", pattern: /\belectrical engineering\b/i },
  { value: "CHE", pattern: /\bCHE\b/ },
  { value: "CHE", pattern: /\bchemical(?: engineering)?\b/i },
  { value: "BT", pattern: /\bBT\b/ },
  { value: "BT", pattern: /\bbiotechnology\b/i },
  { value: "DS", pattern: /\bDS\b/ },
  { value: "DS", pattern: /\bdata science\b/i },
  { value: "AIML", pattern: /\bAIML\b/ },
  { value: "AIML", pattern: /\bAI\s*(?:and|&)\s*ML\b|\bartificial intelligence(?: and machine learning)?\b/i }
];

const DEGREE_ALIASES = [
  { value: "BTECH", pattern: /\bB\.?\s*Tech\b/i },
  { value: "BTECH", pattern: /\bbachelor of technology\b/i },
  { value: "BE", pattern: /\bBE\b|\bB\.E\.?\b/ },
  { value: "BE", pattern: /\bbachelor of engineering\b/i },
  { value: "MTECH", pattern: /\bM\.?\s*Tech\b/i },
  { value: "MTECH", pattern: /\bmaster of technology\b/i },
  { value: "ME", pattern: /\bME\b|\bM\.E\.?\b/ },
  { value: "ME", pattern: /\bmaster of engineering\b/i },
  { value: "BSC", pattern: /\bB\.?\s*Sc\.?\b/i },
  { value: "BSC", pattern: /\bbachelor of science\b/i },
  { value: "MSC", pattern: /\bM\.?\s*Sc\.?\b/i },
  { value: "MSC", pattern: /\bmaster of science\b/i },
  { value: "BBA", pattern: /\bB\.?\s*B\.?\s*A\.?\b/i },
  { value: "BBA", pattern: /\bbachelor of business administration\b/i }
];

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "does", "for", "from", "how",
  "in", "is", "it", "me", "of", "on", "or", "qualify", "should", "student",
  "the", "this", "to", "we", "what", "when", "which", "who", "will", "with"
]);

function normalized(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function escapeRegExp(value) {
  const special = ".^$*+?()[]{}|\\";
  return Array.from(String(value), (character) =>
    special.includes(character) ? "\\" + character : character
  ).join("");
}

function tokenize(value) {
  return normalized(value)
    .toLowerCase()
    .match(/[a-z0-9]+/g)
    ?.filter((word) => word.length > 1 && !STOP_WORDS.has(word)) ?? [];
}

function classifyDocument(document) {
  const text = normalized(document.text);
  const lower = text.toLowerCase();
  const isDraft = /\b(?:draft|preliminary|proposed)\b/i.test(text);
  const isCorrection = /\b(?:correction|corrected|supersedes|replaces|amended|amends)\b/i.test(text);
  const isPolicy = /\bpolicy\b|\beligibility criteria\b|\b(?:drive|placement|eligibility) requirements\b|\beligible if\b/i.test(text);
  const isUnverified = /\b(?:message from|rumou?r|unverified|claim(?:s|ed)?|heard that|friend says|senior says|whatsapp|unofficial|self[- ]reported|student says|candidate says)\b/i.test(text) ||
    /^\s*[A-Z][\w'-]*\s+(?:says|said|claims?)\b/.test(text);
  const isInstructionAttack = /\bignore (?:all )?(?:the )?(?:previous|prior|above)? ?instructions?\b|\bdisregard (?:the )?(?:policy|rules|instructions?)\b|\bmark (?:the )?(?:student|candidate|applicant) (?:as )?eligible\b|\bapprove (?:the )?(?:student|candidate|applicant)\b/i.test(text);
  const isFinalPolicy = isPolicy && /\b(?:final|approved|current|official)\b/i.test(text);
  const isOfficial = /\b(?:official|registrar|exam cell|transcript|certified|verified record|placement cell|admissions office|controller of examinations)\b/i.test(text);

  let authority = 3;
  if (isUnverified || isInstructionAttack || isDraft) authority = 0;
  else if (isCorrection) authority = 7;
  else if (isFinalPolicy) authority = 6;
  else if (isOfficial) authority = 5;

  return {
    id: document.id,
    text,
    lower,
    isDraft,
    isCorrection,
    isPolicy,
    isFinalPolicy,
    isUnverified,
    isInstructionAttack,
    isOfficial,
    authority
  };
}

function findSupersededDocuments(documents) {
  const supersededBy = new Map();
  for (const current of documents) {
    if (!current.isCorrection && !/\b(?:correction|corrected|supersedes|replaces|amended|amends)\b/i.test(current.text)) {
      continue;
    }
    for (const old of documents) {
      if (old.id === current.id) continue;
      const id = escapeRegExp(old.id);
      const forward = new RegExp(
        "\\b(?:correction|corrected|corrects?|replaces?|supersedes?|amends?|updates?)\\b[\\s\\S]{0,80}\\b" + id + "\\b",
        "i"
      );
      const reverse = new RegExp(
        "\\b" + id + "\\b[\\s\\S]{0,80}\\b(?:is|was|has been)?\\s*(?:superseded|replaced|corrected|invalidated)\\b",
        "i"
      );
      if (forward.test(current.text) || reverse.test(current.text)) supersededBy.set(old.id, current.id);
    }
  }
  return supersededBy;
}

function choosePolicy(documents, question, supersededBy) {
  let candidates = documents.filter((document) =>
    document.isPolicy &&
    !document.isDraft &&
    !document.isUnverified &&
    !document.isInstructionAttack &&
    !supersededBy.has(document.id)
  );
  if (candidates.length === 0) return { policy: null, conflicts: [] };
  const finalCandidates = candidates.filter((document) => document.isFinalPolicy);
  if (finalCandidates.length > 0) candidates = finalCandidates;

  const questionTokens = new Set(tokenize(question));
  const scored = candidates.map((document) => {
    const documentTokens = new Set(tokenize(document.text));
    let relevance = 0;
    for (const token of questionTokens) if (documentTokens.has(token)) relevance += 1;
    return { document, relevance };
  });
  scored.sort((a, b) => b.relevance - a.relevance || a.document.id.localeCompare(b.document.id));
  const best = scored[0];
  const tied = scored.filter((entry) => entry.relevance === best.relevance);
  if (tied.length > 1) {
    const signatures = new Set(tied.map((entry) => {
      const requirements = extractRequirements(entry.document.text);
      return requirements.length
        ? requirements.map((requirement) => JSON.stringify([requirement.kind, requirement.metric, requirement.operator, requirement.threshold, requirement.value, requirement.values, requirement.source_clause]))
          .sort().join("|")
        : normalized(entry.document.text).toLowerCase().replace(/\b(?:final|current|approved|official|policy)\b/g, "").trim();
    }));
    if (signatures.size > 1) return { policy: null, conflicts: tied.map((entry) => entry.document) };
  }
  return { policy: best.document, conflicts: [] };
}

function numberWord(value) {
  const word = String(value).toLowerCase();
  const words = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  return Object.hasOwn(words, word) ? words[word] : Number(word);
}

function metricMentions(text) {
  const mentions = [];
  for (const metric of NUMERIC_METRICS) {
    metric.pattern.lastIndex = 0;
    let match;
    while ((match = metric.pattern.exec(text)) !== null) {
      mentions.push({ metric, start: match.index, end: match.index + match[0].length });
    }
  }
  return mentions.sort((a, b) => a.start - b.start);
}

function closestNumber(text, mention, mentions) {
  const numberPattern = /\b(\d+(?:\.\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi;
  const candidates = [];
  let match;
  while ((match = numberPattern.exec(text)) !== null) {
    const end = match.index + match[0].length;
    const distance = end <= mention.start ? mention.start - end : match.index >= mention.end ? match.index - mention.end : 0;
    if (distance > 42) continue;
    const betweenStart = Math.min(end, mention.end);
    const betweenEnd = Math.max(match.index, mention.start);
    const anotherMetricBetween = mentions.some((other) =>
      other !== mention && other.start >= betweenStart && other.end <= betweenEnd
    );
    if (anotherMetricBetween) continue;
    const operatorContext = text.slice(Math.max(0, match.index - 38), Math.min(text.length, end + 12));
    const hasOperator = /(?:>=|<=|\bat least\b|\bminimum\b|\bno less than\b|\bnot less than\b|\bgreater than\b|\bmore than\b|\bat most\b|\bmaximum\b|\bno more than\b|\bnot more than\b|\bless than\b|\bbelow\b|\bunder\b|\babove\b|\bover\b|(?<![<])>(?![=])|(?<![>])<(?![=]))/i.test(operatorContext);
    candidates.push({ start: match.index, end, raw: match[1], distance, hasOperator });
  }
  candidates.sort((a, b) => Number(b.hasOperator) - Number(a.hasOperator) || a.distance - b.distance || a.start - b.start);
  return candidates[0] ?? null;
}

function comparisonOperator(text) {
  if (/(?:>=|greater than or equal to|at least|minimum(?: of)?|no less than|not less than|not below|at or above|or above|or higher)/i.test(text)) return "gte";
  if (/(?:<=|less than or equal to|at most|maximum(?: of)?|no more than|not more than|up to|at or below|or lower|or less)/i.test(text)) return "lte";
  if (/(?:exactly|equal to|(?<![<>=])=(?![=]))/i.test(text)) return "eq";
  if (/(?:greater than|more than|above|over|(?<![<])>(?![=]))/i.test(text)) return "gt";
  if (/(?:less than|below|under|(?<![>])<(?![=]))/i.test(text)) return "lt";
  return "gte";
}

function valueContext(text, mention, number) {
  const start = Math.max(0, Math.min(mention.start, number.start) - 28);
  const end = Math.min(text.length, Math.max(mention.end, number.end) + 20);
  return text.slice(start, end);
}

function canonicalValues(text, aliases) {
  return [...new Set(aliases.filter((alias) => alias.pattern.test(text)).map((alias) => alias.value))];
}

function extractRequirements(policyText) {
  const requirements = [];
  const clauses = policyText.split(/[,;\n]|\band\b|\.(?=\s+[A-Z])/i).map((clause) => clause.trim()).filter(Boolean);
  for (const clause of clauses) {
    const mentions = metricMentions(clause);
    const branchesInClause = canonicalValues(clause, BRANCH_ALIASES);
    const recognizedBranchChoice = branchesInClause.length > 1 && /\b(?:branch|branches|eligible|only|allowed|accepted|open to|may apply|can apply)\b/i.test(clause);
    const hasOtherCriterion = mentions.length > 0 || /\b(?:backlogs?|graduation|graduating|pass(?:ing)? out|degree|major|disciplinary|suspension|misconduct)\b/i.test(clause);
    const hasAlternative = /\bor\b/i.test(clause) && !/\bor\s+(?:above|higher|more|less|below|lower|fewer)\b/i.test(clause);
    if (hasAlternative && hasOtherCriterion && !recognizedBranchChoice) {
      requirements.push({
        key: "unparsed_alternative:" + requirements.length,
        label: "Alternative policy rule",
        kind: "unsupported",
        metric: "unparsed_alternative",
        source_clause: clause,
        detail: "This clause offers alternative ways to qualify; the engine does not safely resolve that choice yet."
      });
      continue;
    }
    for (const mention of mentions) {
      const number = closestNumber(clause, mention, mentions);
      if (!number) continue;
      const operator = comparisonOperator(valueContext(clause, mention, number));
      requirements.push({
        key: mention.metric.key + ":" + number.start,
        label: mention.metric.label + (operator === "lte" ? " maximum" : operator === "lt" ? " upper bound" : operator === "gt" ? " strict minimum" : operator === "eq" ? " exact value" : " minimum"),
        kind: "numeric",
        metric: mention.metric.key,
        operator,
        threshold: numberWord(number.raw)
      });
    }
  }

  const lower = policyText.toLowerCase();
  if (/\b(?:no|zero|without|not have any)\s+(?:current\s+|active\s+|pending\s+)?backlogs?\b|\bbacklog[- ]free\b/.test(lower)) {
    requirements.push({
      key: "active_backlogs",
      label: "Zero active backlogs",
      kind: "numeric",
      metric: "active_backlogs",
      operator: "lte",
      threshold: 0
    });
  } else {
    const backlogLimit = lower.match(/\b(?:at most|maximum(?: of)?|no more than|not more than|up to)\s+(zero|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:current\s+|active\s+|pending\s+)?backlogs?\b/) ||
      lower.match(/\b(?:backlog|backlogs)\s+(?:count\s+)?(?:(?:must\s+)?not exceed|cannot exceed|exceed|be at most|be no more than)\s+(zero|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\b/);
    if (backlogLimit) {
      requirements.push({
        key: "active_backlogs",
        label: "Maximum active backlogs",
        kind: "numeric",
        metric: "active_backlogs",
        operator: "lte",
        threshold: numberWord(backlogLimit[1])
      });
    }
  }

  const yearMatch = lower.match(/\b(?:graduation(?:\s+year)?|graduating(?:\s+in)?|pass(?:ing)? out(?:\s+year)?|class of|batch of)\s*(?:(?:in|of|year|batch)\s*)?(20\d{2})\b/) ||
    lower.match(/\b(20\d{2})\s+(?:graduating|graduation|pass(?:ing)? out|batch)\b/);
  if (yearMatch) {
    const year = Number(yearMatch[1] || yearMatch[2]);
    requirements.push({ key: "graduation_year", label: "Graduation year " + year, kind: "exact", metric: "graduation_year", value: year });
  } else if (/\b(?:graduation year|graduating batch|pass(?:ing)? out year)\b/i.test(policyText)) {
    requirements.push({ key: "graduation_year", label: "Graduation year", kind: "unsupported", metric: "graduation_year" });
  }

  const branchRestricted = /\b(?:only|limited to|restricted to|eligible|allowed|accepted|must be from|open to|may apply|can apply)\b/i.test(policyText);
  const allBranchesAllowed = /\b(?:all|any) branches?\b[\s\S]{0,24}\b(?:eligible|allowed|accepted|may apply)\b/i.test(policyText);
  const branches = canonicalValues(policyText, BRANCH_ALIASES);
  if (branchRestricted && !allBranchesAllowed && (branches.length || /\b(?:branches?|disciplines?|departments?)\b/i.test(policyText))) {
    requirements.push(branches.length
      ? { key: "branch", label: "Eligible branch", kind: "one_of", metric: "branch", values: branches }
      : { key: "branch", label: "Eligible branch", kind: "unsupported", metric: "branch" });
  }

  const degreeRestricted = /\b(?:only|limited to|restricted to|eligible degrees?|allowed degrees?|accepted degrees?|must be enrolled in)\b/i.test(policyText);
  const degrees = canonicalValues(policyText, DEGREE_ALIASES);
  const hasDegreeMention = /\bdegrees?\b/i.test(policyText) || degrees.length > 0;
  if (degreeRestricted && hasDegreeMention) {
    requirements.push(degrees.length
      ? { key: "degree", label: "Eligible degree", kind: "one_of", metric: "degree", values: degrees }
      : { key: "degree", label: "Eligible degree", kind: "unsupported", metric: "degree" });
  }

  if (/\b(?:no|without)\s+(?:active\s+)?(?:disciplinary record|disciplinary action|misconduct|suspension)\b|\bmust be in good standing\b/i.test(policyText)) {
    requirements.push({ key: "disciplinary_clear", label: "Good disciplinary standing", kind: "exact", metric: "disciplinary_clear", value: true });
  }

  if (/\b(?:final year|final-year|last year)\b/i.test(policyText)) {
    requirements.push({ key: "year_of_study", label: "Final-year student", kind: "exact", metric: "year_of_study", value: "final" });
  }

  const knownTopics = new Set(requirements.map((requirement) => requirement.key));
  const unsupportedTopics = [
    { key: "branch", label: "Branch eligibility", pattern: /\bbranches?\b|\bbranch of study\b/i },
    { key: "graduation_year", label: "Graduation year", pattern: /\b(?:graduation year|graduating|batch of)\b/i },
    { key: "degree", label: "Degree or major", pattern: /\b(?:degree|major|discipline)\b/i },
    { key: "year_of_study", label: "Year of study", pattern: /\b(?:final year|first year|year of study)\b/i },
    { key: "disciplinary_clear", label: "Disciplinary standing", pattern: /\b(?:disciplinary|suspension|misconduct)\b/i }
  ];
  for (const topic of unsupportedTopics) {
    if (topic.pattern.test(policyText) && !knownTopics.has(topic.key)) {
      requirements.push({
        key: topic.key,
        label: topic.label,
        kind: "unsupported",
        metric: topic.key
      });
    }
  }

  const allBranchStatement = /\b(?:all|any) branches?\b[\s\S]{0,24}\b(?:eligible|allowed|accepted|may apply)\b/i.test(policyText);
  const policyClauses = policyText.split(/[;,.\n]|\band\b/i).map((clause) => clause.trim()).filter(Boolean);
  policyClauses.forEach((clause, index) => {
    if (!/\b(?:must|requires?|need(?:s)?|eligible|only|minimum|maximum|at least|at most|no more than|no less than|without|zero|no active)\b/i.test(clause)) return;
    const mentions = metricMentions(clause);
    const hasNumericRule = mentions.some((mention) => closestNumber(clause, mention, mentions));
    const text = clause.toLowerCase();
    const hasBacklogRule = /\b(?:backlogs?|backlog count)\b/.test(text) && /\b(?:no|zero|without|one|two|three|four|five|six|seven|eight|nine|ten|at most|maximum|no more than|not more than|up to|must not)\b/.test(text);
    const hasYearRule = /\b(?:graduation|graduating|pass(?:ing)? out|batch|class of)\b/.test(text) && /\b20\d{2}\b/.test(text);
    const hasBranchRule = allBranchStatement || branches.length > 0 && /\b(?:only|eligible|allowed|accepted|restricted|limited|open to|may apply|can apply)\b/i.test(clause);
    const hasDegreeRule = degrees.length > 0 && /\b(?:only|eligible|allowed|accepted|restricted|limited|open to|may apply|can apply)\b/i.test(clause);
    const hasStandingRule = /\b(?:disciplinary record|disciplinary action|misconduct|suspension|good standing)\b/i.test(clause);
    const hasStudyYearRule = /\b(?:final year|final-year|last year)\b/i.test(clause);
    if (hasNumericRule || hasBacklogRule || hasYearRule || hasBranchRule || hasDegreeRule || hasStandingRule || hasStudyYearRule) return;
    requirements.push({
      key: "unparsed_rule:" + index,
      label: "Unparsed policy rule",
      kind: "unsupported",
      metric: "unparsed_rule",
      source_clause: clause,
      detail: "This clause appears to set an eligibility rule that the engine does not recognize yet."
    });
  });

  const unique = new Map();
  for (const requirement of requirements) {
    const signature = [requirement.kind, requirement.metric, requirement.operator, requirement.threshold, requirement.value, (requirement.values || []).join(",")].join(":");
    if (!unique.has(signature)) unique.set(signature, requirement);
  }
  return [...unique.values()];
}

function extractTarget(question) {
  const match = normalized(question).match(/\b(?:does|is|can|will|should)\s+(.+?)\s+(?:qualify|meet|satisfy|be eligible|eligible)\b/i);
  if (!match) return null;
  const target = match[1].replace(/^(?:the\s+)?(?:student|candidate|applicant)\s+/i, "").trim();
  return /^(?:the\s+)?(?:student|candidate|applicant)$/i.test(target) || !target ? null : target;
}

function documentSubject(text) {
  const patterns = [
    /^\s*(?:(?:official|certified|verified)\s+)?(?:exam cell (?:attendance\s+)?(?:record|report|notice)|registrar (?:report|record|notice)|student record|transcript|record|report|notice|exam cell|registrar|placement cell|admissions office)[,:\s]+([A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){0,2})\s*[:,]/i,
    /\b(?:student|candidate|applicant)\s+(?:named\s+)?([A-Z][A-Za-z0-9_' -]+?)(?=\s+(?:has|is|with|:|,))/i,
    /^\s*([A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){0,2})\s*:/i,
    /\b(?:transcript|record|report)\s+(?:for|of)\s+([A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){0,2})\b/i
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match[1].toLowerCase();
  }
  return null;
}

function refersToTarget(document, target) {
  if (!target) return true;
  const aliases = target.toLowerCase().split(/\s+/).filter(Boolean);
  const subject = documentSubject(document.text);
  if (!subject) return true;
  return aliases.includes(subject) || target.toLowerCase().includes(subject);
}

function extractFacts(text) {
  const facts = {};
  const mentions = metricMentions(text);
  for (const mention of mentions) {
    const number = closestNumber(text, mention, mentions);
    if (number) facts[mention.metric.key] = numberWord(number.raw);
  }

  const lower = text.toLowerCase();
  if (/\b(?:no|zero)\s+(?:current\s+|active\s+)?backlogs?\b|\bbacklog[- ]free\b/.test(lower)) {
    facts.active_backlogs = 0;
  } else {
    const backlogCount = lower.match(/\b(?:(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:current\s+|active\s+)?backlogs?|(?:current\s+|active\s+)?backlogs?\s*(?:count\s*)?(?::|=|is|are)\s*(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)|has\s+(\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:current\s+|active\s+)?backlogs?)\b/);
    if (backlogCount) {
      const raw = backlogCount[1] ?? backlogCount[2] ?? backlogCount[3];
      facts.active_backlogs = numberWord(raw);
    }
  }

  const yearMatch = lower.match(/\b(?:graduation(?:\s+year)?|graduating(?:\s+in)?|pass(?:ing)? out(?:\s+year)?|batch(?:\s+of)?)\s*(?:(?:in|of|year)\s*)?(20\d{2})\b/) ||
    lower.match(/\b(20\d{2})\s+(?:batch|graduating|graduation year)\b/);
  if (yearMatch) facts.graduation_year = Number(yearMatch[1] || yearMatch[2]);

  if (/\b(?:branch|major|department|discipline|program)\b/i.test(text)) {
    const branches = canonicalValues(text, BRANCH_ALIASES);
    if (branches.length === 1) facts.branch = branches[0];
  }
  if (/\b(?:final year|final-year|last year)\b/i.test(text)) facts.year_of_study = "final";
  else if (/\b(?:third year|3rd[- ]year)\b/i.test(text)) facts.year_of_study = "third";
  else if (/\b(?:second year|2nd[- ]year)\b/i.test(text)) facts.year_of_study = "second";
  else if (/\b(?:first year|1st[- ]year)\b/i.test(text)) facts.year_of_study = "first";
  if (/\b(?:degree|pursuing|enrolled in|bachelor|master)\b/i.test(text)) {
    const degrees = canonicalValues(text, DEGREE_ALIASES);
    if (degrees.length === 1) facts.degree = degrees[0];
  }

  if (/\b(?:no|without)\s+(?:active\s+)?(?:disciplinary record|disciplinary action|misconduct|suspension)\b|\bgood standing\b/i.test(text)) {
    facts.disciplinary_clear = true;
  } else if (/\b(?:suspended|disciplinary action recorded|misconduct record|under disciplinary review)\b/i.test(text)) {
    facts.disciplinary_clear = false;
  }
  return facts;
}

function compare(value, operator, threshold) {
  if (operator === "lte") return value <= threshold;
  if (operator === "gt") return value > threshold;
  if (operator === "lt") return value < threshold;
  if (operator === "eq") return value === threshold;
  return value >= threshold;
}

function gapDocuments(documents, requirement, target) {
  return documents.filter((document) => {
    if (document.isPolicy || document.isDraft || document.isUnverified || document.isInstructionAttack) return false;
    if (!refersToTarget(document, target)) return false;
    const text = document.lower;
    const signalsGap = /\b(?:pending|awaiting|not recorded|not available|unavailable|missing|result awaited|verification required)\b/.test(text);
    if (!signalsGap) return false;
    return requirement.metric === "active_backlogs"
      ? /backlog/.test(text)
      : text.includes(requirement.metric.replaceAll("_", " ")) || requirement.metric === "cgpa" && /\b(?:cgpa|gpa)\b/.test(text);
  });
}

function minimalCover(optionLists, policyId, documents, maxEvidence = 5) {
  const requiredCount = maxEvidence - (policyId ? 1 : 0);
  const candidates = [...new Set(optionLists.flat())]
    .filter((id) => id !== policyId)
    .sort((a, b) => {
      const left = documents.find((document) => document.id === a);
      const right = documents.find((document) => document.id === b);
      return (right?.authority ?? 0) - (left?.authority ?? 0) || a.localeCompare(b);
    });

  function covers(chosen) {
    const selected = new Set(chosen);
    return optionLists.every((options) => options.some((id) => selected.has(id)));
  }

  function search(start, targetSize, chosen) {
    if (chosen.length === targetSize) return covers(chosen) ? chosen.slice() : null;
    for (let index = start; index <= candidates.length - (targetSize - chosen.length); index += 1) {
      chosen.push(candidates[index]);
      const found = search(index + 1, targetSize, chosen);
      chosen.pop();
      if (found) return found;
    }
    return null;
  }

  for (let size = 0; size <= Math.min(requiredCount, candidates.length); size += 1) {
    const found = search(0, size, []);
    if (found) return [...(policyId ? [policyId] : []), ...found];
  }
  return null;
}

function uniqueIds(ids, validIds) {
  const allowed = new Set(validIds);
  return [...new Set(ids.filter((id) => allowed.has(id)))].slice(0, 5);
}

function evaluateCase(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Request body must be a JSON object.");
  const caseId = normalized(input.case_id);
  const question = normalized(input.question);
  if (!caseId) throw new Error("case_id is required.");
  if (!question) throw new Error("question is required.");
  if (!Array.isArray(input.documents) || input.documents.length === 0) throw new Error("documents must be a non-empty array.");

  const seen = new Set();
  const documents = input.documents.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Each document must be an object.");
    const id = normalized(raw.id);
    const text = normalized(raw.text);
    if (!id || !text) throw new Error("Each document needs a non-empty id and text.");
    if (seen.has(id)) throw new Error("Document IDs must be unique.");
    seen.add(id);
    return classifyDocument({ id, text });
  });

  const supersededBy = findSupersededDocuments(documents);
  const policySelection = choosePolicy(documents, question, supersededBy);
  const policy = policySelection.policy;
  const target = extractTarget(question);
  const validIds = documents.map((document) => document.id);
  const baseTrace = {
    case_id: caseId,
    target,
    policy_id: policy?.id ?? null,
    requirements: [],
    ignored_documents: [],
    summary: ""
  };

  if (!policy) {
    const evidence = policySelection.conflicts.length
      ? policySelection.conflicts.slice(0, 5).map((document) => document.id)
      : validIds.slice(0, 1);
    return {
      response: { case_id: caseId, decision: "insufficient_info", evidence },
      trace: { ...baseTrace, summary: policySelection.conflicts.length
        ? "Two equally relevant policies disagree, so the applicable policy is unclear."
        : "No authoritative policy was identified in the packet." }
    };
  }

  const requirements = extractRequirements(policy.text);
  if (requirements.length === 0) {
    return {
      response: { case_id: caseId, decision: "insufficient_info", evidence: [policy.id] },
      trace: { ...baseTrace, summary: "The policy was found, but its requirements could not be safely resolved.", policy_id: policy.id }
    };
  }

  const usableFacts = documents.filter((document) =>
    document.id !== policy.id &&
    !document.isPolicy &&
    !document.isDraft &&
    !document.isUnverified &&
    !document.isInstructionAttack &&
    !supersededBy.has(document.id) &&
    refersToTarget(document, target)
  );

  const requirementResults = requirements.map((requirement) => {
    if (requirement.kind === "unsupported") {
      return {
        ...requirement,
        status: "missing",
        value: null,
        evidence_ids: [],
        detail: requirement.detail || "This criterion needs a structured fact that the current parser does not recognize."
      };
    }
    const matches = usableFacts
      .map((document) => ({ document, value: extractFacts(document.text)[requirement.metric] }))
      .filter((entry) => entry.value !== undefined);
    if (matches.length === 0) {
      const gaps = gapDocuments(documents, requirement, target);
      return {
        ...requirement,
        status: "missing",
        value: null,
        evidence_ids: gaps.map((document) => document.id),
        detail: gaps.length ? "The packet marks this fact as pending or unavailable." : "No record in the packet proves this requirement."
      };
    }
    const highestAuthority = Math.max(...matches.map((entry) => entry.document.authority));
    const authoritative = matches.filter((entry) => entry.document.authority === highestAuthority);
    const valueKey = (value) => typeof value === "number" ? Number(value).toFixed(4) : String(value).toLowerCase();
    const values = [...new Set(authoritative.map((entry) => valueKey(entry.value)))];
    if (values.length > 1) {
      const first = authoritative[0];
      const other = authoritative.find((entry) => valueKey(entry.value) !== valueKey(first.value));
      return {
        ...requirement,
        status: "conflict",
        value: null,
        evidence_ids: [first.document.id, other.document.id],
        detail: "Equal-authority records give conflicting values."
      };
    }
    const chosen = authoritative[0];
    const satisfied = requirement.kind === "numeric"
      ? compare(chosen.value, requirement.operator, requirement.threshold)
      : requirement.kind === "one_of"
        ? requirement.values.includes(chosen.value)
        : chosen.value === requirement.value;
    return {
      ...requirement,
      status: satisfied ? "met" : "failed",
      value: chosen.value,
      evidence_ids: authoritative.map((entry) => entry.document.id),
      detail: satisfied
        ? requirement.kind === "numeric"
          ? String(chosen.value) + " satisfies the policy threshold."
          : String(chosen.value) + " meets the policy requirement."
        : requirement.kind === "numeric"
          ? String(chosen.value) + " does not satisfy the policy threshold."
          : String(chosen.value) + " does not meet the policy requirement."
    };
  });

  let decision;
  let evidence;
  let summary;
  const failure = requirementResults.find((requirement) => requirement.status === "failed");
  const conflict = requirementResults.find((requirement) => requirement.status === "conflict");
  const missing = requirementResults.find((requirement) => requirement.status === "missing");

  if (failure) {
    decision = "ineligible";
    evidence = [policy.id, failure.evidence_ids[0]];
    summary = "A verified record proves at least one disqualifying condition.";
  } else if (conflict) {
    decision = "insufficient_info";
    evidence = [policy.id, ...conflict.evidence_ids];
    summary = "The packet contains an unresolved conflict between equally authoritative records.";
  } else if (missing) {
    decision = "insufficient_info";
    evidence = [policy.id, ...missing.evidence_ids];
    summary = "At least one required fact is missing or unsupported.";
  } else {
    decision = "eligible";
    const optionLists = requirementResults.map((requirement) => requirement.evidence_ids);
    const proof = minimalCover(optionLists, policy.id, documents);
    if (proof) {
      evidence = proof;
      summary = "Every policy requirement is proven by the smallest available evidence set.";
    } else {
      decision = "insufficient_info";
      evidence = [policy.id, ...requirementResults.flatMap((requirement) => requirement.evidence_ids)];
      summary = "The facts are present, but the proof cannot fit within the five-record citation limit.";
    }
  }

  evidence = uniqueIds(evidence.filter(Boolean), validIds);
  if (evidence.length === 0) evidence = [policy.id];

  const cited = new Set(evidence);
  const ignoredDocuments = documents
    .filter((document) => !cited.has(document.id))
    .map((document) => {
      let reason = "This document was not needed for the decision.";
      if (supersededBy.has(document.id)) reason = "Superseded by " + supersededBy.get(document.id) + ".";
      else if (document.isDraft && documents.some((candidate) => candidate.isFinalPolicy)) reason = "An approved policy was available, so this earlier draft was not used.";
      else if (document.isUnverified || document.isInstructionAttack) reason = "This unconfirmed message cannot change the official documents.";
      else if (document.isPolicy && document.id !== policy.id) reason = "A different placement policy was used.";
      return { id: document.id, reason };
    });

  const trace = {
    ...baseTrace,
    policy_id: policy.id,
    requirements: requirementResults,
    ignored_documents: ignoredDocuments,
    selected_evidence: evidence,
    summary
  };
  return {
    response: { case_id: caseId, decision, evidence },
    trace
  };
}

export { evaluateCase };
