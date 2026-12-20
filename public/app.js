const elements = {};
[
  "runtime-status", "case-select", "case-note", "details-nav", "load-demo", "student-name", "drive-name",
  "documents-json", "document-count", "upload-drop", "upload-files", "choose-files", "upload-status",
  "uploaded-files", "uploaded-preview", "case-layout",
  "run-case", "reset-case", "decision-card", "decision-badge", "decision-id", "decision-title",
  "decision-summary", "citation-list", "download-report", "decision-chart", "follow-up-panel", "follow-up-title",
  "follow-up-intro", "follow-up-list", "proof-count",
  "requirement-list", "record-list", "scenario-before", "scenario-before-evidence", "scenario-after",
  "scenario-after-evidence", "run-counterfactual", "scenario-note", "run-benchmark", "bench-total",
  "bench-progress-bar", "bench-count", "bench-results", "batch-drive", "batch-students", "batch-roster-file",
  "choose-roster-file", "download-roster-template", "batch-files", "batch-upload-drop", "choose-batch-files",
  "batch-uploaded-files", "batch-upload-status", "run-batch", "batch-results-panel", "batch-results-title",
  "batch-results-count", "batch-results-body", "download-batch-csv", "batch-detail", "batch-upload-preview", "toast"
].forEach((id) => { elements[id] = document.getElementById(id); });

let cases = [];
let activeFixture = null;
let activeInput = null;
let activeResult = null;
let toastTimer = null;
let uploadSources = new Map();
let batchRecords = [];
let batchResults = [];
let batchBusy = false;
let uploadOcr = new Map();
let ocrWorkerPromise = null;
const viewNames = ["case", "batch", "evidence", "scenario", "judge"];
let pdfjsPromise = null;

function showView(name, updateAddress = true) {
  const requested = viewNames.includes(name) ? name : "case";
  const view = requested === "evidence" && !activeResult ? "case" : requested;
  document.querySelectorAll("[data-screen]").forEach((screen) => {
    screen.hidden = screen.dataset.screen !== view;
  });
  document.querySelectorAll("[data-view]").forEach((link) => {
    if (link.matches(".topnav [data-view]")) {
      if (link.dataset.view === view) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  });
  if (updateAddress && location.hash !== "#" + view) history.pushState(null, "", "#" + view);
  else if (!updateAddress && location.hash !== "#" + view) history.replaceState(null, "", "#" + view);
}

document.querySelectorAll("[data-view]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    showView(link.dataset.view);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
});

window.addEventListener("popstate", () => showView(location.hash.slice(1), false));
showView(location.hash.slice(1), false);

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  })[character]);
}

function labelDecision(value) {
  return value === "eligible" ? "Eligible"
    : value === "ineligible" ? "Not eligible"
      : value === "insufficient_info" ? "Needs more information" : "Not checked";
}

function formatDecision(value) {
  return value === "insufficient_info" ? "insufficient information" : value;
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => elements.toast.classList.remove("visible"), 2400);
}

function setBusy(button, busy, label) {
  button.dataset.busy = String(busy);
  button.disabled = busy;
  if (!button.dataset.originalLabel) button.dataset.originalLabel = button.innerHTML;
  button.innerHTML = busy ? "<span>" + escapeHtml(label) + "</span><span class=\"button-spinner\"></span>" : button.dataset.originalLabel;
}

function inputFromEditors() {
  const student = elements["student-name"].value.trim();
  const drive = elements["drive-name"].value.trim().replace(/^the\s+/i, "");
  if (!student) throw new Error("Enter the student’s name.");
  if (!drive) throw new Error("Enter the placement drive or role.");
  const documents = JSON.parse(elements["documents-json"].value);
  if (!Array.isArray(documents) || documents.length === 0) throw new Error("Add the placement rules and student documents.");
  return {
    case_id: elements["case-select"].value || "PLACEMENT-REVIEW",
    question: "Does " + student + " qualify for the " + drive + "?",
    documents
  };
}

async function requestExplanation(input) {
  const response = await fetch("/api/context-war/explain", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The case could not be evaluated.");
  return data;
}

function renderDecision(result, input) {
  const decision = result.decision;
  elements["decision-card"].className = "decision-card panel state-" + decision;
  elements["decision-card"].hidden = false;
  elements["case-layout"].classList.add("has-result");
  elements["details-nav"].hidden = false;
  elements["decision-badge"].className = "decision-badge badge-" + decision;
  elements["decision-badge"].textContent = labelDecision(decision);
  const student = elements["student-name"].value.trim();
  const drive = elements["drive-name"].value.trim();
  elements["decision-id"].textContent = student + " · " + drive;
  elements["decision-title"].textContent = decision === "eligible" ? student + " is eligible"
    : decision === "ineligible" ? student + " is not eligible"
      : "More information is needed";
  elements["decision-summary"].textContent = decisionSummary(result.trace.requirements, result.evidence.length);
  elements["citation-list"].innerHTML = result.evidence.map((id) => {
    const index = input.documents.findIndex((document) => document.id === id);
    const fallback = id === result.trace.policy_id ? "Placement policy" : "Student document " + (index + 1);
    const label = uploadSources.get(id) || fallback;
    return "<button class=\"citation-chip\" type=\"button\" data-jump=\"" + escapeHtml(id) + "\">" + escapeHtml(label) + "</button>";
  }).join("");
  elements["scenario-before"].textContent = labelDecision(decision);
  elements["scenario-before-evidence"].textContent = result.evidence.length + " record" + (result.evidence.length === 1 ? "" : "s") + " in the proof";
  elements["scenario-after"].textContent = "Ready";
  elements["scenario-after-evidence"].textContent = "No facts changed yet";
  elements["scenario-note"].textContent = "The scenario changes only the case shown above.";
  elements["run-counterfactual"].disabled = false;
  elements["proof-count"].textContent = result.trace.requirements.length + " placement checks";
  renderDecisionChart(result.trace.requirements);
  renderFollowUps(result);
  renderRequirements(result.trace.requirements, input.documents, result.trace.policy_id);
  renderRecords(input.documents, result);
}

function requirementCounts(requirements) {
  return requirements.reduce((counts, requirement) => {
    const key = requirement.status === "met" ? "met"
      : requirement.status === "failed" ? "failed" : "needs";
    counts[key] += 1;
    return counts;
  }, { met: 0, failed: 0, needs: 0 });
}

function decisionSummary(requirements, evidenceCount) {
  const counts = requirementCounts(requirements);
  if (!requirements.length) return "The placement rules need a closer review.";
  const metText = counts.met + " of " + requirements.length + " checks met";
  const attentionText = counts.failed + counts.needs ? " · " + (counts.failed + counts.needs) + " need attention" : "";
  return metText + attentionText + " · " + evidenceCount + " document" + (evidenceCount === 1 ? " used" : "s used");
}

function renderDecisionChart(requirements) {
  if (!requirements.length) {
    elements["decision-chart"].hidden = true;
    elements["decision-chart"].innerHTML = "";
    return;
  }
  const counts = requirementCounts(requirements);
  const total = requirements.length;
  const segments = [
    ["met", "Met", counts.met, "chart-met"],
    ["failed", "Not met", counts.failed, "chart-failed"],
    ["needs", "Needs a check", counts.needs, "chart-needs"]
  ].filter((entry) => entry[2] > 0);
  elements["decision-chart"].hidden = false;
  elements["decision-chart"].innerHTML = "<div class=\"chart-heading\"><strong>Requirement snapshot</strong><span>" + total + " total</span></div>" +
    "<div class=\"chart-track\" role=\"img\" aria-label=\"" + escapeHtml(segments.map((entry) => entry[2] + " " + entry[1].toLowerCase()).join(", ")) + "\">" +
    segments.map((entry) => "<span class=\"" + entry[3] + "\" style=\"width:" + (entry[2] / total * 100) + "%\"></span>").join("") + "</div>" +
    "<div class=\"chart-legend\">" + segments.map((entry) => "<span><i class=\"" + entry[3] + "\"></i>" + entry[1] + " <b>" + entry[2] + "</b></span>").join("") + "</div>";
}

function followUpFor(requirement) {
  if (requirement.status === "failed") return "The documents show this requirement is not met. Check with the placement office if a record may be out of date.";
  if (requirement.status === "conflict") return "The documents disagree. Ask the placement office to confirm which record is current.";
  if (requirement.kind === "unsupported") return "Ask the placement office to review this rule manually.";
  return "Add a current, official document for this requirement.";
}

function renderFollowUps(result) {
  const items = result.trace.requirements.filter((requirement) => requirement.status !== "met");
  if (result.decision === "eligible") {
    elements["follow-up-panel"].hidden = true;
    elements["follow-up-list"].innerHTML = "";
    return;
  }
  elements["follow-up-panel"].hidden = false;
  if (result.decision === "ineligible") {
    elements["follow-up-title"].textContent = "Why this result";
    elements["follow-up-intro"].textContent = "These placement requirements are not currently met:";
  } else {
    elements["follow-up-title"].textContent = "What needs attention";
    elements["follow-up-intro"].textContent = items.length
      ? "Use these steps to complete the review:"
      : "Add the final placement requirements and official student records, then check again.";
  }
  elements["follow-up-list"].innerHTML = items.map((requirement) =>
    "<li><strong>" + escapeHtml(requirement.label) + "</strong><span>" + escapeHtml(followUpFor(requirement)) + "</span></li>"
  ).join("");
}

function renderRequirements(requirements, documents, policyId) {
  if (!requirements.length) {
    elements["requirement-list"].innerHTML = "<div class=\"empty-state\">No readable requirements were found in the selected policy.</div>";
    return;
  }
  elements["requirement-list"].innerHTML = requirements.map((requirement, index) => {
    const status = requirement.status || "missing";
    const statusLabel = status === "met" ? "Met" : status === "failed" ? "Not met" : status === "conflict" ? "Records disagree" : "More information needed";
    const evidence = (requirement.evidence_ids || []).map((id) => {
      const documentIndex = documents.findIndex((document) => document.id === id);
      const label = uploadSources.get(id) || (id === policyId ? "Placement policy" : "Student document " + (documentIndex + 1));
      return "<button class=\"mini-cite\" type=\"button\" data-jump=\"" + escapeHtml(id) + "\">" + escapeHtml(label) + "</button>";
    }).join("");
    return "<article class=\"requirement-row status-" + escapeHtml(status) + "\">" +
      "<span class=\"requirement-index\">" + String(index + 1).padStart(2, "0") + "</span>" +
      "<div class=\"requirement-main\"><div class=\"requirement-title\">" + escapeHtml(requirement.label) + "</div>" +
      "<p>" + escapeHtml(requirement.detail || "") + "</p></div>" +
      "<div class=\"requirement-side\"><span class=\"requirement-status\">" + statusLabel + "</span>" +
      "<div class=\"requirement-cites\">" + (evidence || "<span class=\"no-cite\">No supporting record</span>") + "</div></div></article>";
  }).join("");
}

function documentKind(document, result) {
  const text = document.text || "";
  const lower = text.toLowerCase();
  if (document.id === result.trace.policy_id) return "Selected policy";
  if (/\b(?:draft|preliminary|proposed)\b/i.test(text)) return "Draft policy";
  if (/\b(?:message from|rumou?r|unverified|claim(?:s|ed)?|heard that|senior says|unofficial)\b/i.test(text)) return "Unconfirmed message";
  if (/\b(?:correction|corrected|supersedes|replaces|amended|amends)\b/i.test(text)) return "Official correction";
  if (/\b(?:official|registrar|exam cell|transcript|certified)\b/i.test(text)) return "Official record";
  if (lower.includes("policy")) return "Policy document";
  return "Other document";
}

function renderRecords(documents, result) {
  const cited = new Set(result.evidence);
  const ignored = new Map((result.trace.ignored_documents || []).map((item) => [item.id, item.reason]));
  elements["record-list"].innerHTML = documents.map((document, index) => {
    const used = cited.has(document.id);
    const kind = documentKind(document, result);
    const sourceName = uploadSources.get(document.id);
    const displayedName = sourceName || "Document " + String(index + 1);
    const reason = used ? "This document supports the result." : (ignored.get(document.id) || "Not needed for this result.");
    return "<article class=\"record-row " + (used ? "record-used" : "record-ignored") + "\" id=\"record-" + escapeHtml(document.id) + "\">" +
      "<div class=\"record-id\">" + escapeHtml(displayedName) + "</div>" +
      "<div class=\"record-copy\"><div class=\"record-meta\"><span class=\"record-kind\">" + escapeHtml(kind) + "</span>" +
      "<span class=\"record-disposition\">" + (used ? "USED FOR RESULT" : "NOT NEEDED") + "</span></div>" +
      "<p>" + escapeHtml(document.text) + "</p><small>" + escapeHtml(reason) + "</small></div>" +
      "<span class=\"record-mark\" aria-hidden=\"true\">" + (used ? "✓" : "·") + "</span></article>";
  }).join("");
}

function setFixture(fixture) {
  activeFixture = fixture;
  uploadSources = new Map(fixture.sourceNames || []);
  elements["case-select"].value = fixture.id;
  const parts = fixture.input.question.match(/^Does\s+(.+?)\s+qualify\s+for\s+(?:the\s+)?(.+?)\?$/i);
  elements["student-name"].value = parts ? parts[1].trim() : "";
  elements["drive-name"].value = parts ? parts[2].trim() : "";
  elements["documents-json"].value = JSON.stringify(fixture.input.documents, null, 2);
  elements["document-count"].textContent = fixture.input.documents.length + " documents";
  elements["case-note"].textContent = fixture.uploaded ? "Uploaded placement documents" : "Sample placement review";
  elements["upload-status"].textContent = fixture.uploaded
    ? fixture.input.documents.length + " documents ready. They aren’t saved by the app."
    : "Example documents ready.";
  renderUploadedFiles(fixture.uploaded, fixture.sourceNames || []);
  renderSinglePreview(fixture.uploaded ? fixture.input.documents : [], fixture.sourceNames || []);
  elements["scenario-after"].textContent = "Ready";
  elements["scenario-after-evidence"].textContent = "No facts changed yet";
  elements["scenario-note"].textContent = "This comparison changes only the current review.";
  activeInput = fixture.input;
  updateRunAvailability();
  clearReviewForPacket();
}

function renderUploadedFiles(uploaded, sourceNames) {
  if (!uploaded) {
    elements["uploaded-files"].hidden = true;
    elements["uploaded-files"].innerHTML = "";
    return;
  }
  const grouped = new Map();
  for (const [, name] of sourceNames) grouped.set(name, (grouped.get(name) || 0) + 1);
  elements["uploaded-files"].hidden = false;
  elements["uploaded-files"].innerHTML = "<div class=\"files-heading\"><strong>" + grouped.size + " file" + (grouped.size === 1 ? "" : "s") + " added</strong>" +
    "<button id=\"clear-upload\" class=\"file-remove\" type=\"button\">Remove all</button></div><ul>" +
    [...grouped].map(([name, count]) => "<li><span class=\"file-dot\" aria-hidden=\"true\"></span><span class=\"file-name\">" + escapeHtml(name) + "</span>" +
      (count > 1 ? "<small>" + count + " documents</small>" : "") + "</li>").join("") + "</ul>";
}

function previewMarkup(records, kind) {
  return records.map((record, index) => {
    const ocrNote = record.ocrPages?.length
      ? "Scanned pages read · about " + Math.round(record.ocrConfidence || 0) + "% text confidence. Please check this text."
      : "Check the extracted text before reviewing.";
    return "<details class=\"preview-item\" " + (index === 0 ? "open" : "") + "><summary><span>" +
      escapeHtml(record.sourceName || "Document " + (index + 1)) + "</span><small>Review extracted text</small></summary>" +
      (record.ocrPages?.length ? "<p class=\"preview-note\">" + escapeHtml(ocrNote) + "</p>" : "") +
      "<textarea class=\"preview-text\" data-preview-kind=\"" + kind + "\" data-preview-index=\"" + index + "\" aria-label=\"Extracted text from " + escapeHtml(record.sourceName || "document") + "\">" +
      escapeHtml(record.text || "") + "</textarea></details>";
  }).join("");
}

function renderSinglePreview(documents, sourceNames) {
  const names = new Map(sourceNames);
  const records = documents.map((document) => ({
    id: document.id, text: document.text, sourceName: names.get(document.id) || "Document " + document.id,
    ocrPages: document.ocrPages || [], ocrConfidence: document.ocrConfidence
  }));
  elements["uploaded-preview"].innerHTML = previewMarkup(records, "single");
  elements["uploaded-preview"].hidden = records.length === 0;
}

function renderBatchPreview() {
  elements["batch-upload-preview"].innerHTML = previewMarkup(batchRecords, "batch");
  elements["batch-upload-preview"].hidden = batchRecords.length === 0;
}

async function extractPdfText(file) {
  if (!pdfjsPromise) {
    pdfjsPromise = import("/vendor/pdfjs/pdf.js").then((pdfjsLib) => {
      pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdfjs/pdf.worker.js";
      return pdfjsLib;
    }).catch((error) => {
      pdfjsPromise = null;
      throw error;
    });
  }
  const pdfjsLib = await pdfjsPromise;
  const task = pdfjsLib.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: "/vendor/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/vendor/pdfjs/standard_fonts/",
    wasmUrl: "/vendor/pdfjs/wasm/",
    isEvalSupported: false
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 75) throw new Error(file.name + " has more than 75 pages. Split it into smaller files.");
    const pages = [];
    const ocrPages = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      let text = content.items.map((item) => item.str + (item.hasEOL ? "\n" : " ")).join("").trim();
      if (!text) {
        elements["upload-status"].textContent = "Reading scanned page " + pageNumber + " of " + pdf.numPages + "…";
        const viewport = page.getViewport({ scale: 1.55 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        await page.render({ canvasContext: context, viewport }).promise;
        const worker = await getOcrWorker();
        const recognition = await worker.recognize(canvas);
        text = String(recognition.data.text || "").trim();
        ocrPages.push({ page: pageNumber, confidence: Number(recognition.data.confidence) || 0 });
        canvas.width = 0;
        canvas.height = 0;
      }
      pages.push(text);
      page.cleanup();
    }
    return {
      text: pages.join("\n\n").trim(),
      ocrPages,
      ocrConfidence: ocrPages.length ? ocrPages.reduce((sum, page) => sum + page.confidence, 0) / ocrPages.length : null
    };
  } finally {
    await task.destroy();
  }
}

async function getOcrWorker() {
  if (!ocrWorkerPromise) {
    if (!window.Tesseract?.createWorker) throw new Error("The scanned-page reader could not be loaded. Use a PDF with selectable text or a text file.");
    ocrWorkerPromise = window.Tesseract.createWorker("eng", 1, {
      workerPath: "/vendor/tesseract/worker.min.js",
      corePath: "/vendor/tesseract/tesseract-core-lstm.wasm.js",
      langPath: "/vendor/tesseract/lang/4.0.0_best_int",
      gzip: true,
      logger: (message) => {
        if (message.status === "recognizing text" && elements["upload-status"]) {
          elements["upload-status"].textContent = "Reading scanned page… " + Math.round((message.progress || 0) * 100) + "%";
        }
      }
    }).catch((error) => {
      ocrWorkerPromise = null;
      throw new Error("Scanned-page reading could not start: " + error.message);
    });
  }
  return ocrWorkerPromise;
}

async function extractDocxText(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let endRecord = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65558); offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) { endRecord = offset; break; }
  }
  if (endRecord < 0) throw new Error(file.name + " is not a readable Word document.");
  const entryCount = view.getUint16(endRecord + 10, true);
  let cursor = view.getUint32(endRecord + 16, true);
  const decoder = new TextDecoder();
  for (let entry = 0; entry < entryCount; entry += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error(file.name + " has a damaged file list.");
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (name === "word/document.xml") {
      const localNameLength = view.getUint16(localOffset + 26, true);
      const localExtraLength = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
      let xmlBytes = compressed;
      if (method === 8) {
        if (!window.DecompressionStream) throw new Error("This browser cannot open compressed Word files.");
        const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        xmlBytes = new Uint8Array(await new Response(stream).arrayBuffer());
      } else if (method !== 0) {
        throw new Error("This Word file uses a compression method the browser cannot read.");
      }
      const xml = new DOMParser().parseFromString(decoder.decode(xmlBytes), "application/xml");
      const paragraphs = [...xml.getElementsByTagNameNS("http://schemas.openxmlformats.org/wordprocessingml/2006/main", "p")];
      const text = paragraphs.map((paragraph) => [...paragraph.getElementsByTagNameNS("http://schemas.openxmlformats.org/wordprocessingml/2006/main", "t")]
        .map((node) => node.textContent || "").join("")).join("\n").trim();
      if (!text) throw new Error(file.name + " has no readable text.");
      return text;
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(file.name + " does not contain a Word document body.");
}

async function extractFileRecords(file) {
  const extension = file.name.toLowerCase().split(".").pop();
  if (extension === "pdf") {
    const extracted = await extractPdfText(file);
    if (!extracted.text) throw new Error(file.name + " has no readable text. Check the scan or add a clearer copy.");
    return [{ text: extracted.text, sourceName: file.name, ocrPages: extracted.ocrPages, ocrConfidence: extracted.ocrConfidence }];
  }
  if (extension === "docx") {
    const text = await extractDocxText(file);
    return [{ text, sourceName: file.name }];
  }
  if (extension === "txt" || extension === "md") {
    const text = (await file.text()).trim();
    if (!text) throw new Error(file.name + " is empty.");
    return [{ text, sourceName: file.name }];
  }
  if (extension === "json") {
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      throw new Error(file.name + " is not valid JSON.");
    }
    const documents = Array.isArray(parsed) ? parsed
      : Array.isArray(parsed?.documents) ? parsed.documents
        : Array.isArray(parsed?.input?.documents) ? parsed.input.documents : null;
    if (!documents?.length) throw new Error(file.name + " must contain a documents array.");
    return documents.map((document, index) => {
      if (!document || typeof document.text !== "string" || !document.text.trim()) {
        throw new Error(file.name + " record " + (index + 1) + " has no text.");
      }
      return { text: document.text.trim(), sourceName: file.name + (documents.length > 1 ? " · " + (document.id || "record " + (index + 1)) : "") };
    });
  }
  throw new Error(file.name + " is not supported. Choose PDF, Word, or text.");
}

function clearReviewForPacket() {
  activeResult = null;
  elements["decision-card"].hidden = true;
  elements["case-layout"].classList.remove("has-result");
  elements["details-nav"].hidden = true;
  elements["decision-card"].className = "decision-card";
  elements["decision-badge"].className = "decision-badge badge-idle";
  elements["decision-badge"].textContent = "";
  elements["decision-id"].textContent = "";
  elements["decision-title"].textContent = "";
  elements["decision-summary"].textContent = "";
  elements["citation-list"].innerHTML = "";
  elements["decision-chart"].hidden = true;
  elements["decision-chart"].innerHTML = "";
  elements["follow-up-panel"].hidden = true;
  elements["follow-up-intro"].textContent = "";
  elements["follow-up-list"].innerHTML = "";
  elements["run-counterfactual"].disabled = true;
  elements["scenario-before"].textContent = "—";
  elements["scenario-before-evidence"].textContent = "No decision yet";
  elements["scenario-after"].textContent = "Ready";
  elements["scenario-after-evidence"].textContent = "No facts changed yet";
  elements["proof-count"].textContent = "No checks yet";
  elements["requirement-list"].innerHTML = "<div class=\"empty-state\">No placement requirements checked yet.</div>";
  elements["record-list"].innerHTML = "<div class=\"empty-state\">No documents reviewed yet.</div>";
}

function startNewReview() {
  activeFixture = null;
  activeInput = null;
  activeResult = null;
  uploadSources = new Map();
  elements["case-select"].value = "";
  elements["student-name"].value = "";
  elements["drive-name"].value = "";
  elements["documents-json"].value = "[]";
  elements["document-count"].textContent = "0 documents";
  elements["case-note"].textContent = "New placement review";
  elements["upload-status"].textContent = "Files are sent for this check and aren’t saved by the app.";
  renderUploadedFiles(false, []);
  renderSinglePreview([], []);
  updateRunAvailability();
  clearReviewForPacket();
}

function removeUploadedDocuments() {
  activeFixture = null;
  activeInput = null;
  uploadSources = new Map();
  elements["case-select"].value = "";
  elements["documents-json"].value = "[]";
  elements["document-count"].textContent = "0 documents";
  elements["upload-status"].textContent = "No documents added yet.";
  renderUploadedFiles(false, []);
  renderSinglePreview([], []);
  clearReviewForPacket();
  updateRunAvailability();
}

function updateRunAvailability() {
  let documents = [];
  try { documents = JSON.parse(elements["documents-json"].value); } catch {}
  const ready = Boolean(elements["student-name"].value.trim() && elements["drive-name"].value.trim() &&
    Array.isArray(documents) && documents.length);
  const busy = elements["run-case"].dataset.busy === "true";
  elements["run-case"].disabled = busy || !ready;
  if (!busy) elements["run-case"].querySelector("span").textContent = ready ? "Review eligibility" : "Add details and files";
}

async function loadUploadedFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  if (files.length > 30) {
    showToast("Choose up to 30 files at a time.");
    return;
  }
  if (files.some((file) => file.size > 10 * 1024 * 1024)) {
    showToast("Each file must be 10 MB or smaller.");
    return;
  }
  if (files.reduce((total, file) => total + file.size, 0) > 40 * 1024 * 1024) {
    showToast("The combined files must be 40 MB or smaller.");
    return;
  }

  elements["upload-status"].textContent = "Reading " + files.length + " file" + (files.length === 1 ? "" : "s") + " in this browser…";
  elements["choose-files"].disabled = true;
  try {
    const studentName = elements["student-name"].value;
    const driveName = elements["drive-name"].value;
    const records = [];
    for (const file of files) records.push(...await extractFileRecords(file));
    const previousRecords = activeFixture?.uploaded
      ? JSON.parse(elements["documents-json"].value).map((document, index) => ({
        text: document.text,
        sourceName: uploadSources.get(document.id) || "Document " + (index + 1),
        ocrPages: document.ocrPages || [], ocrConfidence: document.ocrConfidence
      }))
      : [];
    const combinedRecords = previousRecords.concat(records);
    if (!combinedRecords.length || combinedRecords.length > 30) throw new Error("The packet can contain up to 30 readable documents.");
    if (combinedRecords.some((record) => record.text.length > 800000) || combinedRecords.reduce((sum, record) => sum + record.text.length, 0) > 800000) {
      throw new Error("The extracted packet is too large. Split it into smaller files.");
    }

    const sourceNames = combinedRecords.map((record, index) => ["D" + String(index + 1).padStart(2, "0"), record.sourceName]);
    const input = {
      case_id: "UPLOADED",
      question: "",
      documents: combinedRecords.map((record, index) => ({
        id: "D" + String(index + 1).padStart(2, "0"), text: record.text,
        ocrPages: record.ocrPages || [], ocrConfidence: record.ocrConfidence
      }))
    };
    const fixture = { id: "UPLOADED", title: "Placement packet", input, uploaded: true, sourceNames };
    if (!elements["case-select"].querySelector('option[value="UPLOADED"]')) {
      elements["case-select"].add(new Option("UPLOADED · Placement packet", "UPLOADED"));
    }
    setFixture(fixture);
    elements["student-name"].value = studentName;
    elements["drive-name"].value = driveName;
    showView("case");
    updateRunAvailability();
    showToast("Documents added. You can add more or review eligibility.");
  } catch (error) {
    elements["upload-status"].textContent = error.message;
    showToast(error.message);
  } finally {
    elements["choose-files"].disabled = false;
    elements["upload-files"].value = "";
  }
}

function updateDocumentCount() {
  try {
    const list = JSON.parse(elements["documents-json"].value);
    elements["document-count"].textContent = Array.isArray(list) ? list.length + " documents" : "Document list needs attention";
  } catch {
    elements["document-count"].textContent = "Document list needs attention";
  }
}

async function runCase() {
  let input;
  try {
    input = inputFromEditors();
  } catch (error) {
    showToast(error.message);
    return null;
  }
  setBusy(elements["run-case"], true, "Evaluating records");
  elements["runtime-status"].textContent = "Checking eligibility";
  try {
    const result = await requestExplanation(input);
    activeInput = input;
    activeResult = result;
    renderDecision(result, input);
    elements["runtime-status"].textContent = "Ready";
    return result;
  } catch (error) {
    elements["runtime-status"].textContent = "Check failed";
    showToast(error.message);
    return null;
  } finally {
    setBusy(elements["run-case"], false);
  }
}

function responseScore(response, input, expected) {
  const known = new Set(input.documents.map((document) => document.id));
  const unique = new Set(response.evidence || []);
  const valid = response.case_id === input.case_id &&
    ["eligible", "ineligible", "insufficient_info"].includes(response.decision) &&
    Array.isArray(response.evidence) && response.evidence.length >= 1 && response.evidence.length <= 5 &&
    unique.size === response.evidence.length && response.evidence.every((id) => known.has(id));
  if (!valid) return 0;
  let evidence = 0;
  for (const accepted of expected.evidence_sets || []) {
    const set = new Set(accepted);
    const matching = response.evidence.filter((id) => set.has(id)).length;
    evidence = Math.max(evidence, 120 * matching / (set.size + response.evidence.length));
  }
  return (response.decision === expected.decision ? 40 : 0) + evidence;
}

function csvRows(text) {
  const rows = [];
  let row = [], value = "", quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted && char === '"' && text[index + 1] === '"') { value += '"'; index += 1; }
    else if (char === '"') quoted = !quoted;
    else if (!quoted && char === ",") { row.push(value.trim()); value = ""; }
    else if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(value.trim());
      if (row.some(Boolean)) rows.push(row);
      row = []; value = "";
    } else value += char;
  }
  row.push(value.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function namesFromRoster(text) {
  const rows = csvRows(text);
  if (!rows.length) return [];
  const first = rows[0][0]?.replace(/^\uFEFF/, "").toLowerCase();
  const dataRows = ["name", "student", "student name"].includes(first) ? rows.slice(1) : rows;
  return [...new Set(dataRows.map((row) => row[0]?.trim()).filter(Boolean))];
}

function currentBatchNames() {
  const text = elements["batch-students"].value.trim();
  if (!text) return [];
  return text.includes(",") || text.includes("\"")
    ? namesFromRoster(text)
    : [...new Set(text.split(/\r?\n/).map((name) => name.trim()).filter(Boolean))];
}

function updateBatchAvailability() {
  let names = [];
  try { names = currentBatchNames(); } catch {}
  const ready = Boolean(elements["batch-drive"].value.trim() && names.length && batchRecords.length);
  elements["run-batch"].disabled = batchBusy || !ready;
  if (!batchBusy) elements["run-batch"].querySelector("span").textContent = ready ? "Review students" : "Add drive, names, and documents";
}

async function loadBatchFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  if (files.length > 30 || files.some((file) => file.size > 10 * 1024 * 1024) || files.reduce((sum, file) => sum + file.size, 0) > 40 * 1024 * 1024) {
    showToast("Choose up to 30 files, 10 MB each, and 40 MB total.");
    return;
  }
  elements["batch-upload-status"].textContent = "Reading files in this browser…";
  elements["choose-batch-files"].disabled = true;
  try {
    const extracted = [];
    for (const file of files) extracted.push(...await extractFileRecords(file));
    const combined = batchRecords.concat(extracted);
    if (combined.length > 30) throw new Error("The shared packet can contain up to 30 documents.");
    if (combined.reduce((sum, record) => sum + record.text.length, 0) > 800000) throw new Error("The extracted packet is too large. Split it into smaller files.");
    batchRecords = combined.map((record, index) => ({ ...record, id: "D" + String(index + 1).padStart(2, "0") }));
    elements["batch-uploaded-files"].hidden = false;
    elements["batch-uploaded-files"].innerHTML = "<div class=\"files-heading\"><strong>" + batchRecords.length + " document" + (batchRecords.length === 1 ? "" : "s") + " added</strong>" +
      "<button id=\"clear-batch-upload\" class=\"file-remove\" type=\"button\">Remove all</button></div><ul>" +
      batchRecords.map((record) => "<li><span class=\"file-dot\" aria-hidden=\"true\"></span><span class=\"file-name\">" + escapeHtml(record.sourceName) + "</span></li>").join("") + "</ul>";
    renderBatchPreview();
    elements["batch-upload-status"].textContent = "Files stay in this browser until a check is run. Scanned text can be corrected below.";
    updateBatchAvailability();
    showToast("Shared documents added.");
  } catch (error) {
    elements["batch-upload-status"].textContent = error.message;
    showToast(error.message);
  } finally {
    elements["choose-batch-files"].disabled = false;
    elements["batch-files"].value = "";
  }
}

function csvCell(value) {
  return '"' + String(value ?? "").replaceAll('"', '""') + '"';
}

function downloadBlob(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function reportDocument(student, drive, result, input) {
  const requirements = result.trace?.requirements || [];
  const nextSteps = requirements.filter((requirement) => requirement.status !== "met");
  const sources = new Map(input.documents.map((document, index) => [document.id, uploadSources.get(document.id) || "Document " + (index + 1)]));
  const sourceNames = (result.evidence || []).map((id) => sources.get(id) || id);
  const statusLabel = (status) => status === "met" ? "Met" : status === "failed" ? "Not met" : status === "conflict" ? "Records disagree" : "Needs checking";
  const checkRows = requirements.map((requirement) => "<tr><td>" + escapeHtml(requirement.label) + "</td><td><strong>" + statusLabel(requirement.status) + "</strong></td><td>" + escapeHtml(requirement.detail || "") + "</td></tr>").join("");
  const nextHtml = nextSteps.length ? "<ol>" + nextSteps.map((requirement) => "<li><strong>" + escapeHtml(requirement.label) + ":</strong> " + escapeHtml(followUpFor(requirement)) + "</li>").join("") + "</ol>" : "<p>All checked requirements are met. Confirm this result with the placement office if your records have changed.</p>";
  const counts = requirementCounts(requirements);
  const decision = labelDecision(result.decision);
  return "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Placement review for " + escapeHtml(student) + "</title>" +
    "<style>body{font:16px/1.55 Arial,sans-serif;color:#23352c;background:#f4f2ec;margin:0;padding:32px}.sheet{max-width:760px;margin:auto;background:#fff;padding:36px;border-radius:16px}header{border-bottom:1px solid #dfe3dc;padding-bottom:20px}.brand{color:#315541;font-weight:bold;letter-spacing:.12em;font-size:13px}h1{font-size:34px;line-height:1.1;margin:24px 0 4px}h2{font-size:20px;margin-top:32px}.muted{color:#68756b}.result{display:inline-block;padding:8px 13px;border-radius:99px;background:" + (result.decision === "eligible" ? "#dff0df;color:#235b35" : result.decision === "ineligible" ? "#f6e3dc;color:#8b3828" : "#f3ecd6;color:#705b18") + ";font-weight:bold}table{width:100%;border-collapse:collapse}td,th{text-align:left;vertical-align:top;padding:11px 8px;border-bottom:1px solid #e5e8e2;font-size:13px}th{color:#68756b;font-size:10px;letter-spacing:.08em}li{margin:9px 0}.bar{height:12px;display:flex;overflow:hidden;border-radius:8px;background:#e9ece6;margin:12px 0}.bar span:nth-child(1){background:#7da878}.bar span:nth-child(2){background:#ce7968}.bar span:nth-child(3){background:#d4bb69}.small{font-size:12px}.print{margin-top:28px;padding:10px 14px;border:0;border-radius:6px;background:#1e3d31;color:white;font-weight:bold}@media print{body{padding:0;background:white}.sheet{padding:16px;box-shadow:none}.print{display:none}}</style>" +
    "<body><main class=\"sheet\"><header><div class=\"brand\">CONTEXT X · PLACEMENT REVIEW</div><h1>" + escapeHtml(student) + "</h1><p class=\"muted\">" + escapeHtml(drive) + " · " + new Date().toLocaleDateString() + "</p><span class=\"result\">" + decision + "</span></header>" +
    "<h2>What the checks show</h2><p>" + counts.met + " of " + requirements.length + " placement checks are met; " + (counts.failed + counts.needs) + " need attention.</p><div class=\"bar\" role=\"img\" aria-label=\"" + counts.met + " met, " + counts.failed + " not met, " + counts.needs + " need a check\"><span style=\"width:" + (requirements.length ? counts.met / requirements.length * 100 : 0) + "%\"></span><span style=\"width:" + (requirements.length ? counts.failed / requirements.length * 100 : 0) + "%\"></span><span style=\"width:" + (requirements.length ? counts.needs / requirements.length * 100 : 0) + "%\"></span></div><p class=\"small muted\">Green: met · Red: not met · Gold: needs checking</p>" +
    "<table><thead><tr><th>PLACEMENT CHECK</th><th>RESULT</th><th>DETAIL</th></tr></thead><tbody>" + checkRows + "</tbody></table><h2>What to do next</h2>" + nextHtml +
    "<h2>Documents used</h2><p>" + escapeHtml(sourceNames.join(", ") || "No supporting documents selected") + "</p><p class=\"small muted\">This report explains the documents available at the time of review. Contact the placement office if a record is missing or has changed.</p><button class=\"print\" onclick=\"window.print()\">Print or save as PDF</button></main></body></html>";
}

function downloadStudentReport(student = elements["student-name"].value.trim(), drive = elements["drive-name"].value.trim(), result = activeResult, input = activeInput) {
  if (!result || !input) { showToast("Run a review before downloading a report."); return; }
  const slug = (student || "student").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "student";
  downloadBlob("placement-review-" + slug + ".html", reportDocument(student, drive, result, input), "text/html;charset=utf-8");
}

function batchSummary(item) {
  if (!item.result) return "Could not review";
  const counts = requirementCounts(item.result.trace.requirements || []);
  return counts.met + "/" + (item.result.trace.requirements || []).length + " met";
}

function renderBatchResults() {
  elements["batch-results-panel"].hidden = false;
  const total = batchResults.length;
  const counts = { eligible: 0, ineligible: 0, insufficient_info: 0, failed: 0 };
  for (const item of batchResults) counts[item.result?.decision || "failed"] += 1;
  elements["batch-results-title"].textContent = elements["batch-drive"].value.trim();
  elements["batch-results-count"].textContent = total + " students · " + counts.eligible + " eligible · " + counts.ineligible + " not eligible · " + counts.insufficient_info + " need more information" + (counts.failed ? " · " + counts.failed + " could not be checked" : "");
  elements["batch-results-body"].innerHTML = batchResults.map((item, index) => {
    const decision = item.result?.decision || "failed";
    const display = decision === "failed" ? "Check failed" : labelDecision(decision);
    return "<tr><td><strong>" + escapeHtml(item.student) + "</strong></td><td><span class=\"batch-pill batch-" + decision + "\">" + display + "</span></td><td>" + escapeHtml(batchSummary(item)) + "</td><td><button type=\"button\" class=\"batch-view\" data-batch-index=\"" + index + "\">View</button></td></tr>";
  }).join("");
}

function showBatchDetail(index) {
  const item = batchResults[index];
  if (!item) return;
  const detail = elements["batch-detail"];
  detail.hidden = false;
  if (!item.result) {
    detail.innerHTML = "<h3>" + escapeHtml(item.student) + "</h3><p>" + escapeHtml(item.error || "This student could not be reviewed.") + "</p>";
    detail.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return;
  }
  const result = item.result;
  const requirements = result.trace.requirements || [];
  const counts = requirementCounts(requirements);
  const bars = "<div class=\"chart-track\" role=\"img\" aria-label=\"" + counts.met + " met, " + counts.failed + " not met, " + counts.needs + " need a check\"><span class=\"chart-met\" style=\"width:" + (counts.met / Math.max(1, requirements.length) * 100) + "%\"></span><span class=\"chart-failed\" style=\"width:" + (counts.failed / Math.max(1, requirements.length) * 100) + "%\"></span><span class=\"chart-needs\" style=\"width:" + (counts.needs / Math.max(1, requirements.length) * 100) + "%\"></span></div>";
  const next = requirements.filter((requirement) => requirement.status !== "met");
  detail.innerHTML = "<div class=\"batch-detail-head\"><div><span class=\"small-label\">STUDENT REVIEW</span><h3>" + escapeHtml(item.student) + "</h3><p>" + escapeHtml(labelDecision(result.decision)) + " · " + counts.met + " of " + requirements.length + " checks met</p></div><button class=\"report-button\" type=\"button\" data-batch-report=\"" + index + "\">Download student report ↓</button></div>" + bars +
    "<div class=\"chart-legend\"><span><i class=\"chart-met\"></i>Met <b>" + counts.met + "</b></span><span><i class=\"chart-failed\"></i>Not met <b>" + counts.failed + "</b></span><span><i class=\"chart-needs\"></i>Needs a check <b>" + counts.needs + "</b></span></div>" +
    (next.length ? "<h4>What needs attention</h4><ul>" + next.map((requirement) => "<li><strong>" + escapeHtml(requirement.label) + "</strong><span>" + escapeHtml(followUpFor(requirement)) + "</span></li>").join("") + "</ul>" : "<p>All checked requirements are met.</p>") +
    "<details><summary>Show placement checks</summary><ul class=\"batch-check-list\">" + requirements.map((requirement) => "<li><strong>" + escapeHtml(requirement.label) + " · " + (requirement.status === "met" ? "Met" : requirement.status === "failed" ? "Not met" : "Needs checking") + "</strong><span>" + escapeHtml(requirement.detail || "") + "</span></li>").join("") + "</ul></details>";
  detail.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function runBatch() {
  const names = currentBatchNames();
  const drive = elements["batch-drive"].value.trim();
  if (!drive || !names.length || !batchRecords.length) { showToast("Add the drive, student names, and documents first."); return; }
  if (names.length > 30) { showToast("Review up to 30 students at a time."); return; }
  batchBusy = true;
  updateBatchAvailability();
  elements["batch-upload-status"].textContent = "Reviewing students one at a time…";
  batchResults = [];
  elements["batch-results-panel"].hidden = true;
  for (const student of names) {
    try {
      const input = {
        case_id: "BATCH-" + String(batchResults.length + 1).padStart(2, "0"),
        question: "Does " + student + " qualify for the " + drive + "?",
        documents: batchRecords.map(({ id, text }) => ({ id, text }))
      };
      const result = await requestExplanation(input);
      batchResults.push({ student, drive, input, result });
    } catch (error) { batchResults.push({ student, drive, error: error.message }); }
    elements["batch-upload-status"].textContent = "Reviewed " + batchResults.length + " of " + names.length + " students…";
    renderBatchResults();
  }
  batchBusy = false;
  updateBatchAvailability();
  elements["batch-upload-status"].textContent = "Review complete. Download individual student reports or the summary.";
  showToast("Student list reviewed.");
  document.getElementById("batch-results-panel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function downloadBatchCsv() {
  if (!batchResults.length) { showToast("Review the student list first."); return; }
  const rows = [["Student", "Company or role", "Result", "Checks met", "Total checks", "Documents used"]];
  for (const item of batchResults) {
    const requirements = item.result?.trace.requirements || [];
    const counts = item.result ? requirementCounts(requirements) : { met: 0 };
    const names = item.result?.evidence.map((id) => batchRecords.find((record) => record.id === id)?.sourceName || id).join("; ") || "";
    rows.push([item.student, item.drive, item.result ? labelDecision(item.result.decision) : "Could not review", counts.met, requirements.length, names]);
  }
  downloadBlob("placement-review-results.csv", "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
}

async function runBenchmark() {
  if (!cases.length) return;
  setBusy(elements["run-benchmark"], true, "Running local cases");
  elements["bench-results"].innerHTML = "";
  const rows = [];
  let total = 0;
  for (const fixture of cases) {
    try {
      const response = await fetch("/api/context-war", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(fixture.input)
      });
      const data = await response.json();
      const score = response.ok ? responseScore(data, fixture.input, fixture.expected) : 0;
      const exact = data.decision === fixture.expected.decision &&
        (fixture.expected.evidence_sets || []).some((set) => JSON.stringify(set) === JSON.stringify(data.evidence));
      total += score;
      rows.push("<tr><td><strong>" + escapeHtml(fixture.id) + "</strong><span class=\"table-case-title\">" + escapeHtml(fixture.title) + "</span></td>" +
        "<td>" + escapeHtml(formatDecision(fixture.expected.decision)) + "</td>" +
        "<td>" + escapeHtml(formatDecision(data.decision || "error")) + "</td>" +
        "<td><span class=\"table-proof\">" + escapeHtml((data.evidence || []).join(" · ")) + "</span></td>" +
        "<td><span class=\"table-score " + (exact ? "score-perfect" : "") + "\">" + Math.round(score) + "</span></td></tr>");
    } catch {
      rows.push("<tr><td><strong>" + escapeHtml(fixture.id) + "</strong><span class=\"table-case-title\">" + escapeHtml(fixture.title) + "</span></td><td>" +
        escapeHtml(formatDecision(fixture.expected.decision)) + "</td><td>Request error</td><td>—</td><td><span class=\"table-score\">0</span></td></tr>");
    }
  }
  const average = total / cases.length;
  elements["bench-results"].innerHTML = rows.join("");
  elements["bench-total"].textContent = Math.round(average) + "%";
  elements["bench-progress-bar"].style.width = Math.max(0, Math.min(100, average)) + "%";
  elements["bench-count"].textContent = cases.length + " cases · " + Math.round(total) + " / " + (cases.length * 100) + " points";
  setBusy(elements["run-benchmark"], false);
}

async function runCounterfactual() {
  if (!activeInput || !activeResult) return;
  const cgpaRequirement = activeResult.trace.requirements.find((requirement) => requirement.metric === "cgpa" && requirement.threshold !== undefined);
  if (!cgpaRequirement) {
    showToast("This case has no supported CGPA threshold to change.");
    return;
  }
  const citedDocuments = activeResult.evidence
    .map((id) => activeInput.documents.find((document) => document.id === id))
    .filter(Boolean);
  const hasStudentValue = (document) => /\bcgpa\s*(?:(?:is|:|=|of)\s*)?\d+(?:\.\d+)?/i.test(document.text);
  const citedFact = citedDocuments.find((document) => hasStudentValue(document) && !/\bpolicy\b/i.test(document.text))
    || citedDocuments.find(hasStudentValue);
  if (!citedFact) {
    showToast("No cited CGPA fact is available for this scenario.");
    return;
  }
  const match = citedFact.text.match(/\b(CGPA)\s*(?:(?:is|:|=|of)\s*)?(\d+(?:\.\d+)?)/i);
  if (!match) {
    showToast("The cited CGPA value could not be edited safely.");
    return;
  }
  const currentValue = Number(match[2]);
  const threshold = Number(cgpaRequirement.threshold);
  const nextValue = currentValue >= threshold ? threshold - 0.2 : threshold + 0.2;
  const modified = {
    ...activeInput,
    case_id: activeInput.case_id + "-WHATIF",
    documents: activeInput.documents.map((document) => document.id === citedFact.id
      ? { ...document, text: document.text.replace(match[0], match[1] + " " + nextValue.toFixed(1)) }
      : document)
  };
  elements["run-counterfactual"].disabled = true;
  elements["scenario-note"].textContent = "Changing " + citedFact.id + " from " + currentValue + " to " + nextValue.toFixed(1) + " and rerunning the case…";
  try {
    const result = await requestExplanation(modified);
    elements["scenario-after"].textContent = labelDecision(result.decision);
    elements["scenario-after-evidence"].textContent = result.evidence.join(" · ");
    const flipped = result.decision !== activeResult.decision;
    elements["scenario-note"].textContent = flipped
      ? "Decision flipped when " + citedFact.id + " crossed the policy line."
      : "The decision stayed the same after this one-fact change.";
    elements["scenario-after"].classList.toggle("scenario-flipped", flipped);
  } catch (error) {
    showToast(error.message);
  } finally {
    elements["run-counterfactual"].disabled = false;
  }
}

async function loadCases() {
  try {
    const response = await fetch("/cases.json");
    if (!response.ok) throw new Error("Case fixtures are unavailable.");
    const data = await response.json();
    cases = data.cases || [];
    if (!cases.length) throw new Error("No cases were found.");
    elements["case-select"].innerHTML = "<option value=\"\">New placement review</option>" + cases.map((fixture) =>
      "<option value=\"" + escapeHtml(fixture.id) + "\">" + escapeHtml(fixture.id + " · " + fixture.title) + "</option>"
    ).join("") + "<option value=\"UPLOADED\">UPLOADED · Placement packet</option>";
    startNewReview();
    elements["runtime-status"].textContent = "Ready";
  } catch (error) {
    elements["runtime-status"].textContent = "Cases unavailable";
    showToast(error.message);
  }
}

elements["case-select"].addEventListener("change", () => {
  if (!elements["case-select"].value) {
    startNewReview();
    return;
  }
  const fixture = cases.find((entry) => entry.id === elements["case-select"].value);
  if (fixture) {
    setFixture(fixture);
    runCase();
  }
});
elements["load-demo"].addEventListener("click", () => {
  const fixture = cases.find((entry) => entry.official_sample) || cases[0];
  if (!fixture) {
    showToast("The sample review is unavailable right now.");
    return;
  }
  setFixture(fixture);
  showView("case");
  runCase();
});
elements["choose-files"].addEventListener("click", () => elements["upload-files"].click());
elements["upload-files"].addEventListener("change", () => loadUploadedFiles(elements["upload-files"].files));
elements["upload-drop"].addEventListener("click", (event) => {
  if (!event.target.closest("button")) elements["upload-files"].click();
});
for (const eventName of ["dragenter", "dragover"]) {
  elements["upload-drop"].addEventListener(eventName, (event) => {
    event.preventDefault();
    elements["upload-drop"].classList.add("upload-hover");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  elements["upload-drop"].addEventListener(eventName, (event) => {
    event.preventDefault();
    elements["upload-drop"].classList.remove("upload-hover");
    if (eventName === "drop") loadUploadedFiles(event.dataTransfer.files);
  });
}
elements["documents-json"].addEventListener("input", updateDocumentCount);
elements["documents-json"].addEventListener("input", () => {
  updateRunAvailability();
});
elements["student-name"].addEventListener("input", updateRunAvailability);
elements["drive-name"].addEventListener("input", updateRunAvailability);
elements["uploaded-preview"].addEventListener("input", (event) => {
  const textarea = event.target.closest("[data-preview-kind='single']");
  if (!textarea) return;
  try {
    const documents = JSON.parse(elements["documents-json"].value);
    const document = documents[Number(textarea.dataset.previewIndex)];
    if (!document) return;
    document.text = textarea.value;
    elements["documents-json"].value = JSON.stringify(documents, null, 2);
    activeInput = null;
    clearReviewForPacket();
    updateRunAvailability();
  } catch { showToast("The document packet could not be updated."); }
});
elements["uploaded-files"].addEventListener("click", (event) => {
  if (event.target.closest("#clear-upload")) {
    removeUploadedDocuments();
    showToast("Documents removed.");
  }
});
elements["download-report"].addEventListener("click", () => downloadStudentReport());
elements["run-case"].addEventListener("click", runCase);
elements["reset-case"].addEventListener("click", () => {
  startNewReview();
  showView("case");
  showToast("Ready for a new placement review.");
});
elements["run-benchmark"].addEventListener("click", runBenchmark);
elements["run-counterfactual"].addEventListener("click", runCounterfactual);
elements["batch-drive"].addEventListener("input", updateBatchAvailability);
elements["batch-students"].addEventListener("input", updateBatchAvailability);
elements["choose-roster-file"].addEventListener("click", () => elements["batch-roster-file"].click());
elements["batch-roster-file"].addEventListener("change", async () => {
  const file = elements["batch-roster-file"].files[0];
  if (!file) return;
  try {
    const names = namesFromRoster(await file.text());
    if (!names.length) throw new Error("The CSV does not contain any student names.");
    elements["batch-students"].value = names.join("\n");
    updateBatchAvailability();
    showToast(names.length + " student names added.");
  } catch (error) { showToast(error.message); }
  finally { elements["batch-roster-file"].value = ""; }
});
elements["download-roster-template"].addEventListener("click", () => downloadBlob("student-list-template.csv", "Student Name\r\nAsha Rao\r\nRavi Kumar\r\n", "text/csv;charset=utf-8"));
elements["choose-batch-files"].addEventListener("click", () => elements["batch-files"].click());
elements["batch-files"].addEventListener("change", () => loadBatchFiles(elements["batch-files"].files));
elements["batch-upload-drop"].addEventListener("click", (event) => { if (!event.target.closest("button")) elements["batch-files"].click(); });
for (const eventName of ["dragenter", "dragover"]) elements["batch-upload-drop"].addEventListener(eventName, (event) => { event.preventDefault(); elements["batch-upload-drop"].classList.add("upload-hover"); });
for (const eventName of ["dragleave", "drop"]) elements["batch-upload-drop"].addEventListener(eventName, (event) => {
  event.preventDefault();
  elements["batch-upload-drop"].classList.remove("upload-hover");
  if (eventName === "drop") loadBatchFiles(event.dataTransfer.files);
});
elements["batch-upload-preview"].addEventListener("input", (event) => {
  const textarea = event.target.closest("[data-preview-kind='batch']");
  if (!textarea) return;
  const record = batchRecords[Number(textarea.dataset.previewIndex)];
  if (!record) return;
  record.text = textarea.value;
  batchResults = [];
  elements["batch-results-panel"].hidden = true;
  updateBatchAvailability();
});
elements["batch-uploaded-files"].addEventListener("click", (event) => {
  if (!event.target.closest("#clear-batch-upload")) return;
  batchRecords = [];
  batchResults = [];
  elements["batch-uploaded-files"].hidden = true;
  elements["batch-uploaded-files"].innerHTML = "";
  elements["batch-upload-status"].textContent = "Add the company requirements and student records for this drive.";
  renderBatchPreview();
  elements["batch-results-panel"].hidden = true;
  updateBatchAvailability();
});
elements["run-batch"].addEventListener("click", runBatch);
elements["download-batch-csv"].addEventListener("click", downloadBatchCsv);
elements["batch-results-body"].addEventListener("click", (event) => {
  const button = event.target.closest("[data-batch-index]");
  if (button) showBatchDetail(Number(button.dataset.batchIndex));
});
elements["batch-detail"].addEventListener("click", (event) => {
  const button = event.target.closest("[data-batch-report]");
  if (!button) return;
  const item = batchResults[Number(button.dataset.batchReport)];
  if (item?.result) downloadStudentReport(item.student, item.drive, item.result, item.input);
});
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-jump]");
  if (!button) return;
  showView("evidence");
  requestAnimationFrame(() => {
    const target = document.getElementById("record-" + button.dataset.jump);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("record-highlight");
    setTimeout(() => target.classList.remove("record-highlight"), 1500);
  });
});

loadCases();
