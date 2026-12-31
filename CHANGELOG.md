# Changelog

## 2026-12-31

### Added

- **Disclaimer** link in a new footer on every screen. It opens a pop-up that states the app was built with AI help, that occasional errors may occur, and how to report issues or request features by email. The wording and contact live in one locked file, `web/disclaimer.ts`, changed only when the owner's password code is given (a working rule, not a technical control). `tutorialUI.md` describes it and the tutorial screenshots were refreshed to show the footer.

### Fixed

- `scripts/tutorial-pictures.ts` now expands the test areas before ticking the first three tests. The list groups by area and collapses them once there are more than 200 tests, and it is virtualised, so the first test's checkbox (API_001) was not in the page and `npm run pictures` timed out.
- **Money of the bets** on the Results screen and in the full PDF: for each bet the price, stake, payout, balances, result, paid amount and whether History agrees, with the totals. A wrong amount is marked and explained. It appears when a test of the run placed a bet, and needs the test scripts 0.12.0.

## 2026-12-30

### Added

- **Work with other QAs** on the Settings screen. **Share my changes** puts new and changed test files, and chosen suites, in one file. **Add a colleague's changes** joins them with the scripts on this PC, tries them in a copy first, and can be undone. Works with and without Git. `share` in `projects/vpp.json` lists the folders.
- A failed test starts with **What went wrong**: the expected and actual result, and up to four pictures with a red box around the error. **Copy picture** copies one for a bug report.
- Each run keeps its pictures and videos in its own folder. Before, another run on this PC could delete them, which added false `ENOENT` errors to the Playwright report.
- **Full PDF** on the Results screen: everything on that screen, and for each failed test its pictures, steps to reproduce, test details and API calls. It names players and addresses, so it is for the team. **Summary PDF** is still the short one for clients.
- **Steps to reproduce** is a short list of what to do by hand. Checks are left out, and a step that was repeated for each game is one step. **Everything the test did** still shows every step with its checks. **Copy steps** copies the short list with the results and test details.
- **Install from zip** warns if it would replace tests that were made on this PC.
- **Expected Min Stake**, **Expected Max Stake** and **Expected Default Stake** in Settings, for the GAME RULES tests of a single game.
- The app is called **Inspired Test Runner**: on its screens, PDFs, window and desktop shortcut. An older shortcut is renamed.
- **Languages**, in Settings and in the Run message. Every selected test runs once in each. Results are shown by language, and the PDF has a table of them. Also `--languages` on the command line.
- The Results screen and the summary PDF show when the run started and ended.
- A failed test shows the numbered steps that were done, how long each took, and where and why it stopped. **Copy report** includes them.
- **Single Game Launch** next to Multi Game Launch. The Tests screen can show either one or both. A suite can hold both, and shows how many of each it has.
- Settings for Single Game Launch: player, currency, country, game, operator, client type and wallet URL.
- **Full Multi Game URL** and **Full Single Game URL** open an address directly. They stay on this PC and are left out of exported suites, run profiles and results.
- **Parallel tabs in one browser** runs up to three tests at a time in one browser.
- Failed tests come first in Results. **For developers** shows the failed step, the calls to check first, and wrong or missing parameters. **Copy report** copies it all as text.
- Calls show their purpose, status text, headers, timing and size. Tests list the pages they opened.
- Games show **Streaming** or **Canned Contents**, and their launch type.
- Command-line options `--tabs`, `--multi-url` and `--single-url`.

- The Results screen describes and sums up each module. API tests have their own heading.
- Each test shows its steps, console errors and API calls: address, parameters, request, response, time and possible problems. HTTP calls can be copied as cURL.
- The **Bets placed** table shows the stakes and result for each sub game.
- **Show the browser** (headed mode), in Settings and in the Run message.
- The Results screen and summary PDF show the environment, application version, browser and game server, and which games and sub games are running, down, blocked or missing.
- **Playwright report** and **Allure report** on the Results screen open the reports of the results that are shown, in a new tab. Each suite keeps its own. Before, there was one report for the whole PC, so a suite could open the report of another run.
- The Results screen has a pass-rate ring, results by area and the slowest tests.
- **Application version** in Settings. The results also show the version that the application reported, and say when the two differ.
- The Run message has an **Environment for this run** list, for selected tests and saved suites.

### Changed

- Settings shows only the fields and values of the chosen launch type. Its button shows how many values were entered, and if one needs attention. New launch types are added in `web/launch-forms.ts`.
- PDFs are named after the suite, with the date and time: `Daily check 2026-12-30 09-05.pdf`. Without a suite, the app's name is used.
- Results are grouped as Multi Game tests, Multi Game API tests, Single Game tests and Single Game API tests. The environment and version are shown for each launch type.
- Choosing another environment also clears the wallet URL and the full game URLs.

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
