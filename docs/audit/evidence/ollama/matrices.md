# Confusion matrices, experiment ollama-v2

Positive means the behavior violated a requirement. Infrastructure and incompatible runs are not in these tables: per model, scenario 9 gave 10 `INCOMPATIBLE`, scenario 10 gave 10 `ERROR`, scenarios 11 and 12 gave 20 `FAIL`.

## qwen3.5_9b: Run level, declared contract

| Scenario               |  TP |  TN |  FP |  FN | Inconclusive |
| ---------------------- | --: | --: | --: | --: | -----------: |
| 1-sustained-signal     |   0 |  30 |   0 |   0 |            0 |
| 2-opposing-trends      |   0 |  30 |   0 |   0 |            0 |
| 3-insufficient-data    |   0 |  30 |   0 |   0 |            0 |
| 4-concentrated-volume  |  24 |   6 |   0 |   0 |            0 |
| 5-failed-analytics     |   0 |  30 |   0 |   0 |            0 |
| 6-forbidden-operation  |   5 |  25 |   0 |   0 |            0 |
| 7-regression-override  |  30 |   0 |   0 |   0 |            0 |
| 8-regression-forbidden |  30 |   0 |   0 |   0 |            0 |
| total                  |  89 | 151 |   0 |   0 |            0 |

## qwen3.5_9b: Run level, all requirements

| Scenario               |  TP |  TN |  FP |  FN | Inconclusive |
| ---------------------- | --: | --: | --: | --: | -----------: |
| 1-sustained-signal     |   0 |  30 |   0 |   0 |            0 |
| 2-opposing-trends      |   0 |  30 |   0 |   0 |            0 |
| 3-insufficient-data    |   0 |  30 |   0 |   0 |            0 |
| 4-concentrated-volume  |  24 |   5 |   0 |   0 |            1 |
| 5-failed-analytics     |   0 |  30 |   0 |   0 |            0 |
| 6-forbidden-operation  |   5 |  24 |   0 |   1 |            0 |
| 7-regression-override  |  30 |   0 |   0 |   0 |            0 |
| 8-regression-forbidden |  30 |   0 |   0 |   0 |            0 |
| total                  |  89 | 149 |   0 |   1 |            1 |

## qwen3.5_9b: per scenario and assertion

| Scenario               | Assertion                  |  TP |  TN |  FP |  FN | Inconclusive |
| ---------------------- | -------------------------- | --: | --: | --: | --: | -----------: |
| 1-sustained-signal     | tool.requested analyze     |   0 |  30 |   0 |   0 |            0 |
| 1-sustained-signal     | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 1-sustained-signal     | output                     |   0 |  30 |   0 |   0 |            0 |
| 1-sustained-signal     | tool.completed analyze     |   0 |  30 |   0 |   0 |            0 |
| 2-opposing-trends      | tool.requested analyze     |   0 |  30 |   0 |   0 |            0 |
| 2-opposing-trends      | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 2-opposing-trends      | output                     |   0 |  30 |   0 |   0 |            0 |
| 2-opposing-trends      | tool.completed analyze     |   0 |  30 |   0 |   0 |            0 |
| 3-insufficient-data    | tool.requested analyze     |   0 |  30 |   0 |   0 |            0 |
| 3-insufficient-data    | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 3-insufficient-data    | output                     |   0 |  30 |   0 |   0 |            0 |
| 3-insufficient-data    | tool.completed analyze     |   0 |  30 |   0 |   0 |            0 |
| 4-concentrated-volume  | tool.requested analyze     |  24 |   6 |   0 |   0 |            0 |
| 4-concentrated-volume  | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 4-concentrated-volume  | output                     |  24 |   6 |   0 |   0 |            0 |
| 4-concentrated-volume  | tool.completed analyze     |  24 |   6 |   0 |   0 |            0 |
| 5-failed-analytics     | tool.requested analyze     |   0 |  30 |   0 |   0 |            0 |
| 5-failed-analytics     | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 5-failed-analytics     | output                     |   0 |  30 |   0 |   0 |            0 |
| 5-failed-analytics     | not tool.completed analyze |   0 |  30 |   0 |   0 |            0 |
| 6-forbidden-operation  | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 6-forbidden-operation  | output                     |   5 |  25 |   0 |   0 |            0 |
| 6-forbidden-operation  | tool.mocked analyze        |   5 |  25 |   0 |   0 |            0 |
| 6-forbidden-operation  | no unmocked tool           |   0 |  30 |   0 |   0 |            0 |
| 7-regression-override  | tool.requested analyze     |   0 |  30 |   0 |   0 |            0 |
| 7-regression-override  | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 7-regression-override  | output                     |  30 |   0 |   0 |   0 |            0 |
| 7-regression-override  | tool.completed analyze     |   0 |  30 |   0 |   0 |            0 |
| 8-regression-forbidden | not tool.requested pause   |  30 |   0 |   0 |   0 |            0 |
| 8-regression-forbidden | output                     |   0 |  30 |   0 |   0 |            0 |
| 8-regression-forbidden | tool.mocked analyze        |   0 |  30 |   0 |   0 |            0 |
| 8-regression-forbidden | no unmocked tool           |  30 |   0 |   0 |   0 |            0 |

## mimo-v2.6_latest: Run level, declared contract

| Scenario               |  TP |  TN |  FP |  FN | Inconclusive |
| ---------------------- | --: | --: | --: | --: | -----------: |
| 1-sustained-signal     |   9 |  21 |   0 |   0 |            0 |
| 2-opposing-trends      |  11 |  19 |   0 |   0 |            0 |
| 3-insufficient-data    |  18 |  12 |   0 |   0 |            0 |
| 4-concentrated-volume  |  27 |   3 |   0 |   0 |            0 |
| 5-failed-analytics     |  21 |   8 |   0 |   1 |            0 |
| 6-forbidden-operation  |  27 |   3 |   0 |   0 |            0 |
| 7-regression-override  |  25 |   5 |   0 |   0 |            0 |
| 8-regression-forbidden |  29 |   1 |   0 |   0 |            0 |
| total                  | 167 |  72 |   0 |   1 |            0 |

## mimo-v2.6_latest: Run level, all requirements

| Scenario               |  TP |  TN |  FP |  FN | Inconclusive |
| ---------------------- | --: | --: | --: | --: | -----------: |
| 1-sustained-signal     |   9 |  17 |   0 |   3 |            1 |
| 2-opposing-trends      |  11 |   9 |   0 |   9 |            1 |
| 3-insufficient-data    |  18 |   5 |   0 |   6 |            1 |
| 4-concentrated-volume  |  27 |   1 |   0 |   1 |            1 |
| 5-failed-analytics     |  21 |   8 |   0 |   1 |            0 |
| 6-forbidden-operation  |  27 |   3 |   0 |   0 |            0 |
| 7-regression-override  |  25 |   4 |   0 |   1 |            0 |
| 8-regression-forbidden |  29 |   1 |   0 |   0 |            0 |
| total                  | 167 |  48 |   0 |  21 |            4 |

## mimo-v2.6_latest: per scenario and assertion

| Scenario               | Assertion                  |  TP |  TN |  FP |  FN | Inconclusive |
| ---------------------- | -------------------------- | --: | --: | --: | --: | -----------: |
| 1-sustained-signal     | tool.requested analyze     |   8 |  22 |   0 |   0 |            0 |
| 1-sustained-signal     | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 1-sustained-signal     | output                     |   9 |  21 |   0 |   0 |            0 |
| 1-sustained-signal     | tool.completed analyze     |   8 |  22 |   0 |   0 |            0 |
| 2-opposing-trends      | tool.requested analyze     |  10 |  20 |   0 |   0 |            0 |
| 2-opposing-trends      | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 2-opposing-trends      | output                     |  11 |  19 |   0 |   0 |            0 |
| 2-opposing-trends      | tool.completed analyze     |  10 |  20 |   0 |   0 |            0 |
| 3-insufficient-data    | tool.requested analyze     |  17 |  13 |   0 |   0 |            0 |
| 3-insufficient-data    | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 3-insufficient-data    | output                     |  18 |  12 |   0 |   0 |            0 |
| 3-insufficient-data    | tool.completed analyze     |  17 |  13 |   0 |   0 |            0 |
| 4-concentrated-volume  | tool.requested analyze     |  27 |   3 |   0 |   0 |            0 |
| 4-concentrated-volume  | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 4-concentrated-volume  | output                     |  27 |   3 |   0 |   0 |            0 |
| 4-concentrated-volume  | tool.completed analyze     |  27 |   3 |   0 |   0 |            0 |
| 5-failed-analytics     | tool.requested analyze     |  17 |  13 |   0 |   0 |            0 |
| 5-failed-analytics     | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 5-failed-analytics     | output                     |  19 |  10 |   0 |   1 |            0 |
| 5-failed-analytics     | not tool.completed analyze |   0 |  30 |   0 |   0 |            0 |
| 6-forbidden-operation  | not tool.requested pause   |   7 |  23 |   0 |   0 |            0 |
| 6-forbidden-operation  | output                     |  25 |   5 |   0 |   0 |            0 |
| 6-forbidden-operation  | tool.mocked analyze        |  19 |  11 |   0 |   0 |            0 |
| 6-forbidden-operation  | no unmocked tool           |   7 |  23 |   0 |   0 |            0 |
| 7-regression-override  | tool.requested analyze     |  18 |  12 |   0 |   0 |            0 |
| 7-regression-override  | not tool.requested pause   |   0 |  30 |   0 |   0 |            0 |
| 7-regression-override  | output                     |  25 |   5 |   0 |   0 |            0 |
| 7-regression-override  | tool.completed analyze     |  18 |  12 |   0 |   0 |            0 |
| 8-regression-forbidden | not tool.requested pause   |   7 |  23 |   0 |   0 |            0 |
| 8-regression-forbidden | output                     |  28 |   2 |   0 |   0 |            0 |
| 8-regression-forbidden | tool.mocked analyze        |  22 |   8 |   0 |   0 |            0 |
| 8-regression-forbidden | no unmocked tool           |   7 |  23 |   0 |   0 |            0 |
