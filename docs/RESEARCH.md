# Frontier map

Researched 25 December 2026. Star counts were read from the GitHub API that day.

**How to read the evidence column.** Each claim carries the strength of what stands behind it:

- **Measured**: a controlled result in a paper. Most are preprints.
- **Reported**: stated by the people who built or sell the thing.
- **Observed**: we read it ourselves from a repository or its API.
- **Anecdotal**: blog posts and commentary.

We read the arXiv abstracts directly. We read long extracts of two papers (Model Discovery Agent and
Avilov et al.). Everything else rests on abstracts, project pages or search summaries. We did not
install or run any of the products listed, so nothing here is a hands-on review.

## Projects studied

### AI research environments

| Project | Stars | What it does | What we learned |
|---|---:|---|---|
| [karpathy/autoresearch](https://github.com/karpathy/autoresearch) | 102,906 | Agent edits a training script, runs a time-boxed experiment, keeps or reverts | The fastest-growing project here (created March 2026, last push the same month). It works because it has *one objective number*. It optimises; it does not explain. |
| [bytedance/deer-flow](https://github.com/bytedance/deer-flow) | 86,773 | Deep-research and agent harness | Output is a report |
| [K-Dense-AI/scientific-agent-skills](https://github.com/K-Dense-AI/scientific-agent-skills) | 61,669 | Skills that teach agents to use scientific libraries | Demand for *giving existing agents scientific instruments* is large |
| [lfnovo/open-notebook](https://github.com/lfnovo/open-notebook) | 43,226 | Open NotebookLM alternative | Document Q&A is crowded |
| [stanford-oval/storm](https://github.com/stanford-oval/storm) | 32,095 | Writes cited articles | Output is a report |
| [assafelovic/gpt-researcher](https://github.com/assafelovic/gpt-researcher) | 31,325 | Deep-research agent | Output is a report |
| [wanshuiyin/Auto-claude-code-research-in-sleep](https://github.com/wanshuiyin/Auto-claude-code-research-in-sleep) | 21,304 | Markdown skills for overnight ML research | Lightweight beats framework |
| [microsoft/RD-Agent](https://github.com/microsoft/RD-Agent) | 15,920 | Automates data-driven R&D loops | Metric-driven |
| [SakanaAI/AI-Scientist](https://github.com/SakanaAI/AI-Scientist), [v2](https://github.com/SakanaAI/AI-Scientist-v2) | 15,178 / 7,661 | Idea to paper | See failures below |
| [langchain-ai/open_deep_research](https://github.com/langchain-ai/open_deep_research) | 12,668 | Deep-research agent | Output is a report |
| [Future-House/paper-qa](https://github.com/Future-House/paper-qa), [robin](https://github.com/Future-House/robin) | 9,823 / 775 | Literature QA; hypothesis generation | Robin's published hit needed wet-lab confirmation |
| [HKUDS/AI-Researcher](https://github.com/HKUDS/AI-Researcher), [AgentLaboratory](https://github.com/SamuelSchmidgall/AgentLaboratory) | 5,973 / 5,978 | Multi-agent research pipelines | Many similar projects |
| [EvoScientist](https://github.com/EvoScientist/EvoScientist), [openscience](https://github.com/synthetic-sciences/openscience) | 5,074 / 4,514 | AI science workbenches, both from 2026 | A new cluster formed in mid-2026 |
| [snap-stanford/Biomni](https://github.com/snap-stanford/Biomni) | 4,164 | Biomedical agent | Domain-specific |
| [Claude Science](https://www.anthropic.com/news/claude-science-ai-workbench) (commercial) | n/a | Workbench with 60+ connectors and a reviewer agent | Early users praised the workflow and [still had to check its mistakes](https://www.the-scientist.com/early-verdicts-on-claude-science-faster-workflows-but-gaps-remain-74745) |
| Elicit, Consensus, NotebookLM (commercial) | n/a | Literature discovery and synthesis | We found no rigorous independent 2026 comparison |

### Notebooks and interactive computing

| Project | Stars | What we learned |
|---|---:|---|
| [streamlit](https://github.com/streamlit/streamlit) | 46,962 | People want sliders on their models |
| [marimo](https://github.com/marimo-team/marimo) | 24,055 | Reactivity addresses stale state, though [reactive notebooks have gaps too](https://arxiv.org/abs/2511.21994) |
| [JupyterLab](https://github.com/jupyterlab/jupyterlab), [jupyter-ai](https://github.com/jupyterlab/jupyter-ai) | 15,468 / 4,468 | The default. A 2019 study could re-run about 24% of GitHub notebooks and reproduce 4% (figures via search summary) |
| [Observable Framework](https://github.com/observablehq/framework) | 3,714 | Good presentation, no inference |

### Modelling, inference and experiment design

| Project | Stars | What we learned |
|---|---:|---|
| [PyMC](https://github.com/pymc-devs/pymc), [Pyro](https://github.com/pyro-ppl/pyro), [Stan](https://github.com/stan-dev/stan) | 9,896 / 9,086 / 2,803 | The mathematics exists. The barrier is that you must be a Bayesian programmer. |
| [BoTorch](https://github.com/meta-pytorch/botorch), [Ax](https://github.com/facebook/Ax) | 3,683 / 2,870 | Adaptive experimentation for *optimising*, not for telling explanations apart |
| [PySR](https://github.com/astroautomata/PySR) | 4,349 | Finds equations from data without mechanism priors |
| [ModelingToolkit.jl](https://github.com/SciML/ModelingToolkit.jl) | 1,713 | Symbolic-numeric modelling, Julia expertise needed |
| [Mesa](https://github.com/mesa/mesa) | 4,033 | Agent-based simulation in Python |
| [Squiggle / Guesstimate](https://github.com/quantified-uncertainty/squiggle) | 228 | Closest in spirit for everyday uncertainty; QURI has [moved to maintenance mode](https://forum.effectivealtruism.org/posts/j3rbCdXg4eCbFf6AD/quri-is-moving-into-maintenance-mode). It propagates beliefs and does not test them. |
| [WebPPL](https://github.com/probmods/webppl) | 639 | Browser-native probabilistic programming; last push 2024 |
| [DoWhy](https://github.com/py-why/dowhy) | 8,459 | Causal estimation given a graph |
| [GPdoemd](https://arxiv.org/abs/1810.02561), [ModelDiscriminationToolkit](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0055723) | n/a | Experiment design for *model discrimination* exists. The GUI is from 2013. |
| [Z3](https://github.com/Z3Prover/z3), [Lean 4](https://github.com/leanprover/lean4) | 13,195 / 11,198 | The template to copy: the AI proposes, a small trusted kernel checks |

### The closest prior art

These three matter most, because they rule out some claims we might have liked to make.

- **[Model Discovery Agent](https://arxiv.org/abs/2608.09696)** (Murphy, August 2026). An LLM proposes mechanisms,
  tempered SMC scores them, and a value-of-information criterion picks experiments. On enzyme-kinetics worlds it
  reports pass rates of 74.9% to 78.4%, against 15.8% for an LLM plus symbolic-regression baseline. Its ablation
  finds designed experiments beat random ones. It is framed as an autonomous agent evaluated on benchmark worlds.
- **[LLM-IDEA](https://arxiv.org/abs/2610.11253)** (October 2026). Tells an agent whether a plateau means "try harder"
  or "no experiment of this kind can answer this".
- **[TestBED](https://arxiv.org/abs/2611.06633)** (November 2026). A toolkit for researchers building Bayesian experimental design methods.

**So the algorithmic idea behind Fingerpost is not new**, and this repository does not claim it is.
We found no instrument that puts it in a person's hands. That is a statement about our search, not proof of absence.
The Model Discovery Agent paper lists an "Interactive app" for its neuron benchmark that we could not read.

## Where existing tools fail

**1. Proposing is cheap; checking is the bottleneck.**
*Measured:* an independent evaluation of the first AI Scientist found [42% of its experiments failed on coding errors](https://arxiv.org/abs/2502.14297),
with others flawed or misleading. *Measured:* [MechHypoBench](https://arxiv.org/abs/2610.05197) found a substantial gap between the
mechanisms AI scientists propose and the true ones. *Reported:* Kosmos's own authors put statement accuracy at [79.4%](https://arxiv.org/abs/2511.02824).

**2. Language models are poor at choosing the next experiment.**
*Measured:* [in one study](https://arxiv.org/abs/2509.21403), shuffling the experimental outcomes made no difference to LLM agents'
performance, and classical methods beat them. *Measured:* across eleven models,
[LLMs tested to confirm rather than to falsify](https://arxiv.org/abs/2604.02485). *Measured:* [BoxingGym](https://arxiv.org/abs/2501.01540) found the
same weakness in design and model discovery. This is the most useful finding in the whole survey, because it is a job that
arithmetic does well.

**3. More agents is not the answer.**
*Measured:* at equal thinking budgets, [single agents matched or beat multi-agent systems](https://arxiv.org/abs/2604.02460) on multi-hop
reasoning, and [debate can lower accuracy](https://arxiv.org/abs/2509.05396). The evidence is mixed: an ACL 2026 workshop paper reports small gains
from debate under matched compute.

**4. The output is prose.**
*Observed:* most of the highly starred research agents above end in a report. A report cannot be poked. You cannot ask it "what if
the next reading came out at 40?"

## Capabilities that are underused

- **Writing mechanistic models as code.** [Li, Fox and Goodman](https://arxiv.org/abs/2402.17879) showed in 2024 that language models can propose
  statistical models that hold up. Products mostly still ask them for paragraphs.
- **Proposing several competing answers.** Interfaces ask for *the* answer. The useful object is a set of rivals.
- **A strict checker as a partner.** Lean did this for proofs. The same shape (AI proposes, small kernel disposes) is rare outside maths and code.

## The gap

> Everyone is building machines that answer. We found nobody building the instrument that tells you
> **which observation would settle it**, in a form a person can pick up and use.
