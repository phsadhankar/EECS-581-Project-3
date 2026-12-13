# R32 — Save graphs as PNG: local test evidence

**Scope:** local calculator build, not a test of the sprint3 build. Tests were run December 13, 2026, approximately 11:55–11:56 a.m. CST, in Chrome against the unchanged local `Project3/sample` files served on localhost. See the R30 README for local file hashes and the sprint3 comparison. The proposed tests and expected results are in `docs/sprint3/requirementsArtifacts-sprint3.pdf`, page 5.

## R32-T1 — export `y = x`

The graph was plotted and the app's **Save graph as PNG** button was activated. To exercise its actual browser-download fallback, `window.showSaveFilePicker` was temporarily set to `undefined` in this test tab; no project source file was changed. The app reported “PNG download requested; check your browser downloads.” The browser reported the download complete, and the downloaded file was reopened and visually inspected: it shows the line, axes, and `y = x` label.

- Export: `R32-T1-y-equals-x.png` (598 × 448, PNG, 12,436 bytes).
- Status screenshot: `R32-T1-download-status.jpg`.
- Export SHA-256: `29b508378f8c660d68a9583ea956cf22368abf8996a61b1c0b673729bff6c4a4`.

This confirms the fallback download path on the local build, **not** a successful save through a native Save As dialog or verification of the sprint3 build. Agreed export dimensions, scope and overlays were not independently established.

## R32-T2 — cancellation/failure status

With the native picker API available and before the fallback override, activating the save button produced the status “Save cancelled; no PNG saved,” without a success message. See `R32-T2-cancellation-status.jpg`. The automation did not establish that a person cancelled a visible dialog: an on-screen check found no Save As dialog open. Thus the status was observed, but an intentional native-dialog cancellation or unwritable-destination test remains to be verified.
