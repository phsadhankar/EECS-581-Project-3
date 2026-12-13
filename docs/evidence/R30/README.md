# R30 — Find graph intercepts: local test evidence

**Scope:** local calculator build, not a test of the sprint3 build. Tests were run December 13, 2026, approximately 11:54–11:55 a.m. CST, in Chrome. The calculator files from `Project3/sample` were served unchanged on localhost because the browser connection did not expose the existing `file://` tab. Page display was scaled to 80% to fit the results in the screenshots. No project files were modified.

The proposed tests and expected results are in `docs/sprint3/requirementsArtifacts-sprint3.pdf`, page 3.

| Test | Expected | Observed |
| --- | --- | --- |
| R30-T1: `y = x² − 4` | x-intercepts (−2, 0), (2, 0); y-intercept (0, −4) | The app reported all three coordinates and displayed their markers. See `R30-T1-x2-minus4.jpg`. |
| R30-T2: `y = x² + 1` | No real x-intercepts | The app reported none found in the current x range and y-intercept (0, 1). See `R30-T2-x2-plus1.jpg`. |

**Search limits:** both runs reported a numerical search over x = −5.8125 to 5.8125 using 4,096 intervals. The app warns that roots may be missed and candidates require `|y| ≤ max(1e−12, 1e−8 × neighboring |y|)`. This records the app's stated criterion; it does not establish an approved project tolerance or prove behavior outside the searched range.
