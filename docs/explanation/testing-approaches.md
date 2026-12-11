# What kind of testing is this?

An agent can return the right answer after doing the wrong thing: refunding without approval, deleting before checking. **Behavioral contract testing** states which actions are required, allowed and forbidden, and checks the recorded actions against that.

| Approach              | Answers                                           | Does not answer                       | With Causign                            |
| --------------------- | ------------------------------------------------- | ------------------------------------- | --------------------------------------- |
| Unit testing          | Is this function right?                           | What does the agent choose to call?   | Keep it for your tools                  |
| Output evaluation     | Is the answer good?                               | How was it produced?                  | Plug an evaluator into `toSatisfy`      |
| Behavioral testing    | What did the agent do?                            | Is it right for inputs you never ran? | This is Causign                         |
| Model response replay | Does my code still behave on these saved answers? | What would the model say today?       | `--record-model`, `--replay-model`      |
| Observability         | What happened in production?                      | Should it have happened?              | Different job; Causign does not monitor |
| Runtime authorization | May this action run now?                          |                                       | Causign records, it does not enforce    |
| Security sandboxing   | What can this process reach?                      |                                       | Causign is not a sandbox                |

None of these replaces the others.

## What a verdict covers

A `PASS` means the declared assertions held in this run, on what the adapter reported. It does not mean the agent is safe or correct in general, and a live model can behave differently next time. Run the scenarios that matter more than once, and keep production authorization where the effect happens.
