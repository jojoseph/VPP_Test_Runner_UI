# Changelog

## 2026-12-30

### Added

- The Results screen describes and sums up each module. API tests have their own heading.
- Each test shows its steps, console errors and API calls: address, parameters, request, response, time and possible problems. HTTP calls can be copied as cURL.
- The **Bets placed** table shows the stakes and result for each sub game.
- **Show the browser** (headed mode), in Settings and in the Run message.
- The Results screen and summary PDF show the environment, application version, browser and game server, and which games and sub games are running, down, blocked or missing.
- **Playwright report** and **Allure report** on the Results screen open the reports of the latest run on this PC in a new tab.
- The Results screen has a pass-rate ring, results by area and the slowest tests.
- **Application version** in Settings. The results also show the version that the application reported, and say when the two differ.
- The Run message has an **Environment for this run** list, for selected tests and saved suites.

### Changed

- Results by area replaces the chart of failures by area on the Results screen. The PDF still has it.
- The environments and approved addresses come from `environments/index.ts` in the automation project. A new environment appears while the app is open, and `projects/vpp.json` no longer lists them.
- The default environment is `qa2`, which has the address that `qa` had. It is also used when a PC's `.env` names an environment that no longer exists.
- Choosing another environment clears an entered launcher URL, because that URL belongs to the earlier one.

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
