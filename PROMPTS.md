# AI-use log

This file records the prompts and implementation revisions used for CONTEXT X, as required by the Klymb Vibe Code Hackathon. All example student and campus data is fictional.

## Build direction

- Asked for an implementation plan based on the full Context War statement and judging rubric.
- Asked for differentiating features tied to the problem: authority history, minimal evidence, visible ignored records, one-fact counterfactuals, and a judge score view.
- Asked to explain the architecture and technology in simple language and complete the build before the hackathon deadline.
- Asked to replace the crowded single-page layout with a more distinctive product and separate screens for Case, Evidence, What if, and Judge.
- Asked to make the placement-office interface feel like a finished product: reduce on-screen information, use everyday language, and guide staff through a simple student, company, and documents review.
- Changed the default screen to a focused eligibility form, made the sample optional, and show decision details only after the review is complete.

## Test and revision direction

- Asked to read the official test-case schedule and run available cases.
- The official page publishes the Nexa demo but not the future qualifying/live dataset. Added local regression cases from the published rules: proven disqualifier, pending fact, equal-authority conflict, official correction, misleading message, and irrelevant records.
- Added score checks for the official examples (100, 88, and 85 points) and a one-fact counterfactual.
- Expanded the visible fixture set to 16 cases for numeric criteria, branches, graduation year, policy ambiguity, unknown clauses, and a thirty-record packet.
- Clarified that the product is a placement-office workflow; added PDF, TXT, Markdown, and JSON intake that converts files into the same API document packet. PDF extraction uses a bundled PDF.js library in the browser; files are not saved by the app.
- Ran the local Node suite: 38 tests passed, 0 failed. Both Vercel API handlers, scoring examples, evidence limits, authority conflicts, and unrecognized-rule safety checks are included.
- Ran the local HTTP health, static-page, judge-response, and explanation routes. The public sample returned eligible with D1, D3, and D5.
- Verified the browser navigation across all four screens, ran the expanded sixteen-case judge suite, and checked that changing the cited CGPA from 7.2 to 6.8 flips the sample result to ineligible.
- Prepared the project for Vercel Node functions and static hosting; no secrets or environment variables are needed.

## Runtime choices

- Keep the judge API deterministic and dependency-free so decisions are repeatable and do not depend on a paid model call.
- Keep the API response to the required three fields; expose the detailed trace on a separate route for the product interface.
