# Concepts considered

Sixteen concepts, scored 1 to 10. Weights: intellectual leverage and practical usefulness 1.5, novelty and
feasibility 1.25, the rest 1. The scores are one author's judgement, made before building. They record the
reasoning; they are not measurements.

| # | Concept | What it does | Leverage | Useful | Novel | Feasible | Demo | Recurring | Ecosystem | **Score** |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | **Fingerpost** | Turn rival explanations into runnable models; compute which survive the data and which single measurement would best separate them | 9 | 8 | 7 | 8 | 9 | 7 | 8 | **8.03** |
| 2 | **Assumption fuzzer** | Property-based testing for plans: search for the smallest set of plausible changes that breaks a plan | 8 | 8 | 7 | 8 | 7 | 6 | 7 | **7.38** |
| 3 | **Paper-to-instrument** | Turn a paper's model into a manipulable simulation with its claims as tests | 8 | 7 | 6 | 4 | 9 | 6 | 8 | **6.82** |
| 4 | **Reverse simulator** | State the outcome you want; solve backwards for the levers and values that reach it | 8 | 7 | 6 | 7 | 8 | 5 | 6 | **6.79** |
| 5 | **Units-and-limits checker** | Lint any quantitative claim for dimensions, limiting cases and orders of magnitude | 6 | 8 | 5 | 9 | 5 | 7 | 7 | **6.76** |
| 6 | **Live causal whiteboard** | Draw a causal graph, drop data on it, see which arrows the data contradict | 8 | 7 | 5 | 6 | 8 | 6 | 7 | **6.74** |
| 7 | **Regime atlas** | Map every qualitatively different behaviour of a system and the borders between them | 8 | 5 | 8 | 6 | 9 | 4 | 6 | **6.59** |
| 8 | **Argument compiler** | Compile an essay's argument to logic; show unsupported steps and minimal contradictions with a solver | 7 | 7 | 7 | 5 | 7 | 6 | 7 | **6.59** |
| 9 | **Counterfactual debugger** | Step a simulated system backwards and forwards, editing history at any point | 7 | 6 | 6 | 7 | 9 | 5 | 6 | **6.56** |
| 10 | **Invariant miner** | Watch any system's logs and propose conserved quantities and laws that hold | 8 | 6 | 7 | 5 | 7 | 5 | 7 | **6.47** |
| 11 | **Mechanism zoo** | Community library of small, composable, testable mechanisms | 6 | 6 | 6 | 8 | 5 | 5 | 9 | **6.41** |
| 12 | **Decision seismograph** | Log forecasts behind decisions; score calibration and find recurring blind spots | 7 | 7 | 4 | 9 | 4 | 8 | 5 | **6.38** |
| 13 | **Experiment replay** | Re-run a finished study's data in the best order; show how early it could have stopped | 6 | 6 | 7 | 8 | 7 | 4 | 6 | **6.32** |
| 14 | **Surrogate lens** | Fit a readable equation to any slow program and show where it stops holding | 7 | 6 | 5 | 7 | 7 | 5 | 6 | **6.18** |
| 15 | **Analogy engine** | Find systems in other fields with the same equations and import their solutions | 8 | 5 | 8 | 3 | 8 | 4 | 6 | **6.03** |
| 16 | **Negotiation space explorer** | Model several parties' constraints; find agreements none had considered | 6 | 6 | 6 | 7 | 7 | 4 | 5 | **5.91** |


## Why Fingerpost

**It uses each party for what it is good at.** The research says language models are good at proposing mechanisms and
poor at choosing experiments. Arithmetic is the reverse. Fingerpost splits the work exactly there.

**You can state the benefit in one sentence.** *Several explanations fit what you've seen. This tells you what to look at next.*

**Novelty scored 7, not 9.** The Model Discovery Agent paper got to the algorithm first. What we can add is an
instrument: something you see, drag, argue with and check.

**Two runners-up became features.** Unit checking guards every model an AI writes. Experiment replay is how we evaluate on historical data.

## What would make this a failure

- It gives a confident answer when every explanation on the table is wrong.
- A user cannot tell which statements were computed and which were guessed by an AI.
- It needs a statistics degree to use.
