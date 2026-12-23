# Human behavioral model training

The trainer is deliberately separate from the active Maia3 runtime. Human move labels come only from the mainline moves in licensed PGN files. It does not import engine scores or engine-selected moves. The experimental shared transformer defines policy, WDL and whole-second think-time heads.

## Dataset requirements

Use only human-vs-human games whose source license permits this use. Retain source attribution and a license manifest for every corpus. Do not scrape private accounts or use games whose terms prohibit model training. The intended conditioning range is 600–2800, with substantial 2000–2200 representation for the target cohort. Do not filter by opening ply, clock state or low remaining time. PGNs without clock comments remain valid policy/WDL examples. The think-time head must be masked unless genuine elapsed-time labels are supplied by a trusted preprocessing pipeline.

PGN headers should include WhiteElo, BlackElo, Result and TimeControl. Standard `[%clk ...]` comments are read when present. For elapsed think time, preserve original per-move clock observations and compute elapsed time from consecutive clock readings with increment accounted for; never infer it from engine runtime.

## Run

```bash
python -m pip install torch python-chess
python training/behavioral_model.py --pgn data/licensed/*.pgn --epochs 20 --output artifacts/human-behavior.pt
```

The checkpoint is not a browser artifact. The current scaffold uses a 4,096-label from/to policy space, which does not encode Maia's 4,352 promotion-aware action mapping. Correct the action encoding, validate the dataset and training split, export to ONNX or another compact browser format, and test numerical parity before considering deployment. No pretrained checkpoint is committed because no licensed corpus was supplied.

## Active gameplay model

The extension uses Maia3-79M for move policy and WDL. The experimental three-head trainer is not loaded by the extension. The published Maia3 ONNX conversion supplies policy and WDL outputs; think-time scheduling is derived locally by the extension's clock controller. Do not claim that the experimental checkpoint is trained or used in gameplay.
