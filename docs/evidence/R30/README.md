# R30 — Find graph intercepts: local test evidence

**Scope:** local calculator build, not a test of the sprint3 build. Tests were run December 13, 2026, approximately 11:54–11:55 a.m. CST, in Chrome. The calculator files from `Project3/sample` were served unchanged on localhost because the browser connection did not expose the existing `file://` tab. Page display was scaled to 80% to fit the results in the screenshots. No project files were modified.

The proposed tests and expected results are in `docs/sprint3/requirementsArtifacts-sprint3.pdf`, page 3.

| Test | Expected | Observed |
| --- | --- | --- |
| R30-T1: `y = x² − 4` | x-intercepts (−2, 0), (2, 0); y-intercept (0, −4) | The app reported all three coordinates and displayed their markers. See `R30-T1-x2-minus4.jpg`. |
| R30-T2: `y = x² + 1` | No real x-intercepts | The app reported none found in the current x range and y-intercept (0, 1). See `R30-T2-x2-plus1.jpg`. |

**Search limits:** both runs reported a numerical search over x = −5.8125 to 5.8125 using 4,096 intervals. The app warns that roots may be missed and candidates require `|y| ≤ max(1e−12, 1e−8 × neighboring |y|)`. This records the app's stated criterion; it does not establish an approved project tolerance or prove behavior outside the searched range.

## Tested local build

The local files were not identified as a Git commit. Git blob hashes recorded for the files served from the local `sample` folder:

- `index.html`: `c56ecdbb12f015076a43aeece0529a053c75ad04`
- `graph.js`: `2ef1f3122d849d2ef51248341c7a880a307babcd`
- `script.js`: `34e92dffc4abeead0aecce97a242b052496d7764`
- `functions.js`: `7be9eaa4a451d4a8bb9b6078838b590340cd5eee`
- `styles.css`: `1def955668ff4d496d54d684cf3acda01aa46a91`

For comparison, the sprint3 head checked on December 13 was `d0e57ebf92eb9036dbb291537c92844fa9706619`. Its `graph.js` blob matched, while the other four listed files differed. These results therefore cannot be claimed as verified against the full sprint3 build.
