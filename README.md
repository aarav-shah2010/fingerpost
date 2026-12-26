# Fingerpost

**Several explanations fit what you've seen. Fingerpost computes which single measurement would tell them apart.**

Fingerpost turns rival quantitative explanations into runnable models, scores which survive existing observations, and computes the single next measurement with maximum discriminatory power. Zero runtime dependencies.

## Quickstart

Requires Node.js 22 or later.

```bash
# Start the local web workbench
npm start

# Run the test suite (29 tests)
npm test

# Run benchmarks
npm run bench
```

## What's inside

- `src/engine/` — domain DSL (`lang.js`), compiler, ODE solver (`ode.js`), dimensional units checker (`units.js`), Bayesian inference & optimal experiment selector (`infer.js`, `analysis.js`)
- `examples/` — enzyme kinetics, outbreak diagnosis, and mystery service debugging scenarios
- `docs/` — design concepts (`CONCEPTS.md`) and research background (`RESEARCH.md`)

## License

MIT

---

Author: [Aarav Shah](https://github.com/aarav-shah2010) (`aarav-shah2010`)
