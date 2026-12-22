# Human behavioral model training

The trainer is deliberately separate from Stockfish. Human move labels come only from the mainline moves in licensed PGN files. It never imports engine scores or engine-selected moves. The shared transformer produces three heads in one forward pass: move policy (4096 from/to labels), WDL, and a whole-second think-time distribution (0–180 seconds).

## Dataset requirements

Use only human-vs-human games whose source license permits this use. Retain the source attribution and license manifest for every corpus. Do not scrape private accounts or use games whose terms prohibit model training. The default accepted rating range is 600–2800, so a dataset can be continuously conditioned across ratings; include substantial 2000–2200 representation when that is the intended deployment cohort. Do not filter by opening ply, clock state, or low remaining time. PGNs without clock comments remain valid policy/WDL examples. The think-time head is masked unless genuine elapsed-time labels are supplied by a trusted preprocessing pipeline.

PGN headers should include WhiteElo, BlackElo, Result and TimeControl. Standard [%clk ...] comments are read when present. For elapsed think time, preserve original per-move clock observations and compute elapsed time from consecutive clock readings with increment accounted for; never infer it from engine runtime.

## Run

```bash
python -m pip install torch python-chess
python training/behavioral_model.py --pgn data/licensed/*.pgn --epochs 20 --output artifacts/human-behavior.pt
```

The checkpoint is not a browser artifact. Export to ONNX or a compact browser runtime format in a separate, versioned release step, validate parity, and calibrate policy temperature and WDL reliability on held-out human games. No pretrained checkpoint is committed because no licensed corpus was supplied, and inventing one would defeat the purpose.


## Active gameplay model

The active extension move selector is Maia3-79M, not the experimental three-head trainer in behavioral_model.py. The trainer remains a research scaffold and is not loaded by the extension. Do not claim that its checkpoint is trained or used in gameplay. Maia3's published ONNX conversion supplies policy and WDL outputs; the extension derives think-time scheduling locally.
