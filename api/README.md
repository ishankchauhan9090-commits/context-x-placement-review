The Vercel routes in this folder use the same decision engine as the local server.

- POST /api/context-war returns only the hackathon response contract.
- POST /api/context-war/explain returns the same response plus the explanation trace for the product UI.

Both routes are dependency-free and use no external model or API key.
