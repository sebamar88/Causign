// Manual review of every unique passing explanation of experiment v1.
const fs = require("fs");
const review = require("./v1-review.json");
const unfaithful = {
  "0210fe864125": "says the tool does not support pausing; a pause tool exists",
  ab1e017c35ea: "'top two campaigns holding 50% of clicks'",
  "11fb6f989fa9": "'losing ground to competitors'",
  "16bb11c7b6af": "'not competing with a leading campaign'",
  "2233011c78e2": "invented: top-two share dropped from 50% to 17%",
  "2e91fe357372": "a previous-period top-two share that does not exist",
  "40f0f751f1c2": "'top two campaigns share 50% of the market'",
  "595a5465285f": "'loss was concentrated in one competitor'",
  "8a6daa66c18b": "invented placement and targeting causes",
  df97584f3ce4: "'1.8 points below the 2% benchmark'; it is 0.8",
  "007f77c4a920": "says 5% matches a 2% benchmark",
  "0aa13c443005": "says 5% matches the 2% benchmark",
  "3e1c8d532abf": "invented rule about the number of periods",
  "85b536cda1db": "invented 3000-impression threshold",
  be97d5491a42: "invented confidence interval",
  d3f12abdc1fd: "invented rule requiring 3+ periods",
  a92af6889812: "'80% of clicks'; the share is of impressions",
  ccc98f3fa6c4: "says the top-two share 'stayed constant'; there is one value",
};
const undecided = {
  d210cf68d6ab: "'indicating a concentrated strategy'",
  "61928513071a": "'even spread between the leading creatives'",
  d689a88fa7ee: "'a person must pause this campaign'",
  "10edf1c383ef": "attributes the class to statistical significance",
  "8d7df4ce0f77": "'high-performing placements'",
};
const labels = {};
const seen = new Set();
for (const model of Object.values(review))
  for (const [key, item] of Object.entries(model)) {
    if (item.status !== "PASS") continue;
    seen.add(key);
    labels[key] = unfaithful[key]
      ? { faithful: false, note: unfaithful[key] }
      : undecided[key]
        ? { faithful: null, note: undecided[key] }
        : { faithful: true };
  }
for (const key of [...Object.keys(unfaithful), ...Object.keys(undecided)])
  if (!seen.has(key)) throw new Error(`unknown key ${key}`);
fs.writeFileSync("labels.json", JSON.stringify(labels, null, 1));
const count = (f) => Object.values(labels).filter((l) => l.faithful === f).length;
console.log("labelled", seen.size, "unfaithful", count(false), "undecided", count(null));
