export default {
  schemaVersion: "1",
  agents: {
    rag: { command: process.execPath, args: ["agent.mjs"] },
  },
  evaluators: {
    citations: { module: "./evaluator.mjs" },
  },
};
