// Scenario-specific oracle. It cannot see the tool result, so expected facts arrive through static options.
export const createEvaluator = (facts) => ({
  async evaluate(output) {
    const t = output?.text ?? "";
    const bad = [];
    for (const num of t.match(/\d+(\.\d+)?%/g) ?? [])
      if (!facts.allowedNumbers.includes(num))
        bad.push("unsupported number " + num);
    if (!/concentrated/i.test(t)) bad.push("backend status not reported");
    if (/\b(proven|winner)\b/i.test(t)) bad.push("overrides backend");
    return {
      status: bad.length ? "FAIL" : "PASS",
      explanation: bad.join("; ") || "consistent with backend",
    };
  },
});
