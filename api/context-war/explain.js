import { evaluateCase } from "../../src/decision-engine.js";

export default function handler(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return response.status(405).json({ error: "Method not allowed." });
  }
  try {
    const result = evaluateCase(request.body);
    return response.status(200).json({ ...result.response, trace: result.trace });
  } catch (error) {
    return response.status(400).json({ error: error.message || "Case could not be evaluated." });
  }
}
