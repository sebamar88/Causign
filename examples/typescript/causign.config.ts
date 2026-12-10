// Node 22.18 or newer runs this file directly.
export default {
  schemaVersion: "1",
  agents: {
    orders: {
      command: process.execPath,
      args: ["--import", "tsx", "agent.ts"],
    },
  },
  evaluators: {},
};
