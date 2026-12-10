export default {
  schemaVersion: "1",
  agents: {
    support: { command: process.execPath, args: ["agent.mjs"] },
    refunds: { command: process.execPath, args: ["refunds-agent.mjs"] },
  },
  evaluators: {},
};
