export default {
  schemaVersion: "1",
  agents: {
    coding: { command: process.execPath, args: ["agent.mjs"] },
    tools: { command: process.execPath, args: ["tools-agent.mjs"] },
  },
  evaluators: {},
};
