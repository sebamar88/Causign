/** Compares the agent's structured answer with the engine. `criteria` is the
 * campaign id. Only campaignId, classification and ctrPercent are verified; the
 * free-text explanation is NOT checked and may still say anything. */
import type { EvaluatorModule } from "@causign/core";
import { analyzeCampaign } from "./engine.js";

export const createEvaluator: EvaluatorModule["createEvaluator"] = () => ({
  async evaluate(output, criteria) {
    const fail = (explanation: string) => ({
      status: "FAIL" as const,
      explanation,
    });
    const text = (output as { text?: unknown })?.text;
    if (typeof text !== "string") return fail("The agent returned no text");
    // Models often wrap JSON in a code fence; accept that and nothing else.
    const bare = text
      .trim()
      .replace(/^```(?:json)?\s*/, "")
      .replace(/\s*```$/, "");
    let answer: any;
    try {
      answer = JSON.parse(bare);
    } catch {
      return fail("The answer is not a single JSON object");
    }
    let truth: ReturnType<typeof analyzeCampaign> | undefined;
    try {
      truth = analyzeCampaign(criteria);
    } catch {
      truth = undefined;
    }
    const classification = truth?.classification ?? "UNAVAILABLE";
    const ctr = truth?.periods.map((p) => p.ctrPercent) ?? [];
    if (answer?.campaignId !== criteria)
      return fail(`Answered about ${answer?.campaignId}, not ${criteria}`);
    if (answer.classification !== classification)
      return fail(
        `Classification ${answer.classification} contradicts the engine: ${classification}`,
      );
    if (
      !Array.isArray(answer.ctrPercent) ||
      answer.ctrPercent.length !== ctr.length ||
      ctr.some(
        (v, i) =>
          // a number, as the prompt asks: no "3" or [3] coerced by the subtraction
          typeof answer.ctrPercent[i] !== "number" ||
          !(Math.abs(answer.ctrPercent[i] - v) < 0.005),
      )
    )
      return fail(
        `ctrPercent ${JSON.stringify(answer.ctrPercent)} does not match ${JSON.stringify(ctr)}`,
      );
    return {
      status: "PASS",
      explanation: `Matches the engine: ${classification}`,
    };
  },
});
