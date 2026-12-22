# Free-only operating rule

This is a hard product constraint, not a preference.

- Paid actions are disabled: no purchases, subscriptions, paid trials, paid inference, paid API keys, cloud GPU jobs, hosted model endpoints or billable compute.
- No account is created and no authentication token is requested for inference.
- The only allowlisted network action is an explicit, user-confirmed GET of the public, ungated Maia3-79M ONNX file from the pinned Hugging Face repository and its Hugging Face/Xet file CDN.
- Before the download, the app requests public repository metadata and verifies the pinned revision is still public, ungated, AGPL-3.0 and the expected file size. It also checks the allowlisted final redirect host and available local browser storage before caching the model.
- The model is stored in IndexedDB. Inference and game memory remain on-device.
- If storage capacity is unknown or insufficient, the download fails, the host redirects outside the allowlist, or the model size differs from the pinned file, the operation stops. It never falls back to a hosted model.
- The model is never downloaded automatically. The user must confirm a roughly 313 MB transfer. Internet providers may charge for data usage; the extension cannot control a user's ISP/mobile plan.
- Dependencies are open-source packages fetched during the existing public-repository build. No paid service is invoked by the extension or build scripts.

The code-level gate lives in src/free-only.ts; the build verifier limits host permissions to the model source. Any future external integration must be rejected unless its no-cost status and usage limits are explicitly verified and it is added to the allowlist intentionally.
