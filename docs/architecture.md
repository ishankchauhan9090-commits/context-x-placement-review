# CONTEXT X architecture

## Goal

Answer one placement eligibility question from a packet of records, then cite the smallest valid proof set. The runtime keeps policy decisions deterministic and returns the exact Klymb response shape.

## Components

1. **Case screen** edits a question and packet, then shows the decision and exact judge response.
2. **Evidence screen** shows policy checks and why each record was used or set aside.
3. **What-if screen** changes one cited CGPA fact across its threshold and reruns the same case.
4. **Judge screen** runs the public Nexa example and local rule fixtures with the published score formula.
5. **HTTP/API layer** serves the screens and exposes POST /api/context-war. The Vercel function and local Node server both call the same engine.
6. **Decision engine** identifies the current policy, removes drafts and superseded records, ranks source authority, evaluates requirements, detects missing facts or equal-authority conflicts, and chooses a minimal evidence set.
7. **Case fixtures and runner** contain the public Nexa example and local regression cases derived from the published requirements. Klymb's private judging cases are not included.

## Decision rules

- A final policy takes precedence over a draft.
- An explicit official correction supersedes the earlier record it names.
- Unverified claims and instruction-like messages do not override policy or verified records.
- A verified disqualifier is sufficient for ineligible.
- Missing evidence or an unresolved conflict at the same authority level yields insufficient_info.
- Eligible responses include the policy and the smallest available record set that proves every supported requirement, limited to five IDs.
- Every response ID must exactly match a document ID in the request.

## Contract

Request fields: case_id, question, and documents. Each document has an id and text field.

Response fields: case_id, decision, and evidence. The decision is eligible, ineligible, or insufficient_info. Evidence contains one to five distinct IDs from the request.

The API response contains the three contract fields. The UI trace is available on a separate explain route and is not added to the judging response.

## Runtime and deployment

- Node.js 26 LTS with built-in HTTP and test modules.
- Plain HTML, CSS, and browser JavaScript.
- No runtime dependencies, paid model calls, API keys, or external database.
- A Vercel Node function serves the judging endpoint; server.js provides the same routes locally.
- The endpoint does not persist case packets.
