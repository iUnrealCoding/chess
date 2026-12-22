# Behavioral model and practical chess specification

## Active gameplay model

Maia3-79M is the active move selector in the browser extension. It provides a legal-masked 4,352-label move policy and a WDL value head. The extension samples from Maia's policy distribution. In sufficiently complex positions, Maia's own successor predictions can be used for bounded verification after the sampled think budget permits it. Stockfish is reserved for explicit user-requested analysis and is not used to select gameplay moves.

The local clock controller uses time control, base time, increment, both live clocks, previous AI think-time observations, policy entropy, legal-move count, check status, opening recognition, fatigue, day-to-day style variation and bounded tilt state. These fields are not native inputs to the published Maia3 export.

## Experimental three-head trainer

`training/behavioral_model.py` is an experimental training scaffold, not the active browser model. It defines policy, WDL and whole-second think-time heads, but no trained checkpoint is included or loaded by the extension. Its 4,096-label from/to policy encoding does not yet match Maia's 4,352 promotion-aware action mapping. Its architecture, action encoding, clock supervision, dataset provenance, export and browser inference parity require further work before deployment.

Training must use licensed human-vs-human transcripts only. Do not synthesize policy labels from Stockfish. Retain opening plies and low-clock examples. Think-time supervision is valid only when elapsed time can be derived from trusted clock annotations; mask missing labels rather than fabricate them.

## Calibration and release gates

The active Maia3 policy has not been empirically calibrated to 2100-rated ACPL, mistake/blunder rates or held-out WDL reliability. Run color-balanced match batches for each time control and rating cohort. Report sample size, score rate, confidence intervals, ACPL and error rates using a consistent reference evaluator. A 2200 input is a Lichess rating-conditioning ceiling, not a measured playing strength or FIDE conversion.

Before release, complete browser smoke tests, tactical regression tests, local storage/download verification, privacy review and AGPL-3.0 licensing review. Never claim these gates passed without recorded evidence.
