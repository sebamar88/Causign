export default {
  schemaVersion: "1",
  agents: {
    coordinator: { command: process.execPath, args: ["agent.mjs"] },
  },
  evaluators: {},
};
