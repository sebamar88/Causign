# Architecture

```mermaid
flowchart LR
    CLI["@causign/cli"] --> CORE["@causign/core<br/>runner and assertions"]
    SCEN["Scenarios<br/>@causign/sdk"] --> CLI
    PLUG["Runtime plugins<br/>@causign/runtime"] -.->|which command to start| CLI
    CORE <-->|"causign/1 JSONL<br/>@causign/protocol"| ADAPT["Adapter<br/>SDK bridge, Vercel, custom"]
    ADAPT --> AGENT["Your agent"]
    CORE --> ART[("Plans, traces, results")]
    ART --> VIEW["Local report viewer"]
```

1. The CLI loads the configuration and scenarios.
2. For each scenario the runner starts one process and negotiates capabilities.
3. The adapter reports each request before acting. The runner decides: proceed, mock or reject.
4. Assertions are evaluated on the recorded trace.
5. The artifacts are written and can be read locally.

One process per scenario isolates state between scenarios. It is not a security boundary. The wire contract is [protocol v1](../protocol-v1.md).
