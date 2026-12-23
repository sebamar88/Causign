export default {
  schemaVersion: "1",
  agents: {
    orders: {
      // On Linux and macOS the executable is often called python3.
      command: process.env.CAUSIGN_PYTHON ?? "python",
      args: ["causign_adapter.py"],
    },
  },
  evaluators: {},
};
