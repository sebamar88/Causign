const mode = process.env.MARKETING_MODE ?? "fixture";
const agent = (...args: string[]) => ({
  command: "node",
  args: ["dist/agent.js", mode, ...args],
});

export default {
  schemaVersion: "1",
  agents: {
    analyst: agent("analyst"),
    override: agent("override"),
    reckless: agent("reckless"),
    outage: agent("analyst", "outage"),
    broken: { command: "node", args: ["dist/does-not-exist.js"] },
  },
  evaluators: { signal: { module: "./dist/evaluator.js" } },
};
