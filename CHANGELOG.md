# Changelog

## 2026-12-29

### Added

- Stage 5: the CI/CD screen saves a suite for GitHub Actions and imports its results.
- Stage 4: **Start Test Runner** installs what is missing, adds a desktop shortcut and opens the app. `npm run package` makes a zip for new PCs.
- Stage 4: the Settings screen updates the test scripts from Git or from a zip, and creates the zip. A new version is tested before it replaces the old one.
- Stage 3: the Settings screen, where every field is optional and shows its saved value.
- Stage 3: Run and Stop buttons with an expected time and live progress.
- Stage 3: the Results screen, with charts, failed tests and the latest result of each suite.
- Stage 3: PDFs of the test cases and the summary.
- The tutorial pictures show the scripts' new 60-second wait.
- `npm run pictures` makes the pictures for the tutorial.
- Stage 2: the Tests screen, with search, filters and selection by heading, range or test. New tests appear while it is open.
- Stage 2: the My suites screen, to save, open, change, rename, copy, delete, export and import suites.
- A local service that accepts requests only from its own page.

- Stage 1 proof: lists the real tests, sorts them into suites, runs a selection and saves the results, with no changes to `VPP_PW_Automation`.
- Checks for approved addresses, missing tests, the browser limit and one run at a time.
- Tests that use a sample project instead of QA.
