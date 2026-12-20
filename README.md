# CONTEXT X — Evidence, in order

An evidence-first eligibility checker for Klymb's Context War problem. It shows how a decision follows from a final policy and the records that prove each requirement.

## What it does

- Accepts a case ID, question, and document packet at POST /api/context-war.
- Returns case_id, one of eligible, ineligible, or insufficient_info, and one to five distinct document IDs.
- Gives a verified disqualifier precedence over incomplete evidence.
- Surfaces missing facts and equal-authority conflicts as insufficient_info.
- Keeps draft policies, replaced records, and unverified messages visible in the explanation trace.
- Selects a minimum evidence set and shows a one-fact counterfactual in the browser.
- Lets placement staff add policy and student records as PDF, TXT, Markdown, or JSON. PDF text is extracted in the browser and converted to the same `documents` packet accepted by the judge API.
- Calculates the published evidence score for the local cases.
- Gives placement staff one focused review form and opens the decision details after a result is ready.

The main API response stays small for the judge. POST /api/context-war/explain is for the product UI and adds the requirement-by-requirement trace.

## Product flow

- **Review** asks for the student, company or role, and placement documents. It creates the eligibility question and shows the result.
- **Decision details** opens from the result and shows what the company asked for and which documents support each check, including records set aside.
- The project also includes a one-fact CGPA comparison and a local score view for reviewing the build.

## Reasoning scope

The engine is deterministic and pattern-based. It recognizes common numeric thresholds, backlog limits, branch and degree lists, graduation year, final-year status, and disciplinary standing. It returns `insufficient_info` when a policy clause or alternative it cannot safely interpret could change the answer. This is a supported rule set, not a general language model; the private hackathon cases are still unknown.

Uploaded PDF text is extracted in the browser with the bundled PDF.js library. The app does not save uploaded files. Scanned image-only PDFs need OCR before their contents can be evaluated.

## Run locally

From this folder, run:

    & ..\..\work\tools\node-v26.15.1-win-x64\node.exe server.js

Open http://localhost:8080.

Run the regression cases:

    & ..\..\work\tools\node-v26.15.1-win-x64\node.exe --test

The project also includes a package.json for standard Node-based hosting.

## API example

    POST /api/context-war
    Content-Type: application/json

    {
      "case_id": "CW-001",
      "question": "Does Asha qualify for the Nexa drive?",
      "documents": [
        { "id": "D1", "text": "Nexa drive policy (final): CGPA of at least 7.0 and zero active backlogs." },
        { "id": "D2", "text": "Nexa drive policy (draft): CGPA of at least 7.5." },
        { "id": "D3", "text": "Official transcript, Asha: CGPA 7.2." },
        { "id": "D4", "text": "Message from a senior: Nexa now needs a CGPA of 8.0." },
        { "id": "D5", "text": "Exam cell record, Asha: no active backlogs." }
      ]
    }

    {
      "case_id": "CW-001",
      "decision": "eligible",
      "evidence": ["D1", "D3", "D5"]
    }

## Cases and scoring

public/cases.json contains the public Klymb example and local regression fixtures for disqualification, missing evidence, equal-authority conflicts, corrections, misleading messages, and irrelevant records. Only CW-001 is the official sample; the remaining cases are our own.

The Node test runner checks expected decisions and citations. Thirty-eight checks cover the public sample, fifteen local benchmark fixtures, varied numeric wording, branch and degree rules, graduation year, authority conflicts, unknown policy clauses, a thirty-record packet, citation validity, the counterfactual, the Vercel handlers, and scoring. The scoring tests reproduce Klymb's sample totals: exact evidence = 100, two of three citations = 88, and two unrelated extra citations = 85.

The private qualifying/live case dataset is not published in advance. The local suite covers the rules that Klymb publishes.

## Submission items

- Public, cloneable repository with the deployed commit identified.
- A live URL with the no-sign-in API.
- This PROMPTS.md file as the AI-use log.

All sample student and campus data is fictional.

## Deploy

The project is structured for Vercel: public files are in public, and the two Node function routes are in api. Import the project folder as the repository root. No environment variables or model credentials are required. After deployment, check that POST /api/context-war accepts requests without sign-in and returns CW-001 as eligible with D1, D3, and D5.

Keep the submitted deployment available and unchanged through the judging window. Record the deployed commit and the live URL in the hackathon entry.
