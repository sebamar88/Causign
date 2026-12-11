export default {
  schemaVersion: "1",
  agents: {
    orders: { command: process.execPath, args: ["agent.mjs", "v2"] },
  },
  evaluators: {},
};
