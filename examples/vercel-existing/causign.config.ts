export default {
  schemaVersion: "1",
  agents: {
    weather: { command: process.execPath, args: ["agent.mjs"] },
  },
  evaluators: {},
};
