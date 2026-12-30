# Inspired Test Runner

A separate app that lists, selects and runs the Playwright tests in `VPP_PW_Automation`. That project is not changed and works without this one.

Status: all five stages are built. The GitHub Actions workflow has not run on GitHub yet. How to use the app is in `../AutomatioFW/tutorialUI.md`. The plan is in `../AutomatioFW/UI_PLAN.md`.

## Open the app

Keep this folder next to `VPP_PW_Automation`, and double-click **Start Test Runner**. The first start installs what is missing.

After that, `npm start` also opens it. The address is `http://127.0.0.1:4780`, and only this PC can reach it. Close the black window to close the app.

`npm run package` makes one zip with this app and the test scripts, for a new PC.

- New and changed tests appear by themselves.
- Suites are saved in `data/suites.json`. Use Export and Import to share them.

## Run tests from the command line

```powershell
npm run runner -- list
npm run runner -- run --ids GAME_001,GAME_006
npm run runner -- run --suite smoke
```

Every other option is optional: `--environment --url --player --currency --jurisdiction --symbol --languages --browsers --tabs --retries --headed`. Empty options use the values saved in the automation project.

- `--languages es-ES,el-GR` runs every test once in each language.
- `--tabs 3` runs three tests at a time as tabs of one browser.
- `--multi-url` and `--single-url` open a full game URL instead of creating one. Put the URL in quotes. It is never saved with the results.
- The other Single Game Launch settings are on the Settings screen, or in the `.env` file of the automation project.

- One browser is used by default, and two at most. QA supports two in total, across all PCs.
- The latest result is saved in `data/results/none.json`, and shown on the Results screen, without launch links or tokens.
- Press Ctrl+C to stop a run.
- Each run replaces the reports in `VPP_PW_Automation`, as a normal run does.

## Change the app

Update `../AutomatioFW/tutorialUI.md` in the same change. If a screen looks different, run `npm run pictures` to replace its pictures. This does not contact QA.

## Check changes

Run `npx playwright install chromium` here once. `npm run check` checks types and formatting, and runs the tests. It uses sample tests and never contacts QA.

## Files

| File                      | Purpose                                                     |
| ------------------------- | ----------------------------------------------------------- |
| `projects/vpp.json`       | Where the automation project is, and the approved addresses |
| `src/catalogue.ts`        | Test list and suite rules                                   |
| `src/settings.ts`         | Checks settings and passes them to the scripts              |
| `src/runner.ts`           | Starts, follows and stops a run                             |
| `src/reporter.ts`         | Sends progress from Playwright                              |
| `src/results.ts`          | Counts results                                              |
| `src/cli.ts`              | Commands                                                    |
| `src/main.ts`             | Starts the app                                              |
| `src/server.ts`           | Local service for the screens                               |
| `src/suites.ts`           | Saves suites and checks imported files                      |
| `src/live-catalogue.ts`   | Notices new and changed tests                               |
| `web/`                    | The screens                                                 |
| `src/run-manager.ts`      | Runs started from the screens                               |
| `src/result-store.ts`     | Keeps the latest result of each suite                       |
| `src/summary.ts`          | Figures and wording for results                             |
| `src/steps.ts`            | Turns recorded steps into sentences                         |
| `web/launch-forms.ts`     | The launch types, and the settings of each                  |
| `src/pdf.ts`              | PDFs                                                        |
| `src/area.ts`             | Launch type and area of each test, from its folder          |
| `src/dev-report.ts`       | Finds suspect calls and writes the report for developers    |
| `src/settings-rules.ts`   | Rules for settings, used by the service and the screens     |
| `projects/vpp-values.mjs` | Reads the values saved in the automation project            |
| `src/updater.ts`          | Updates the test scripts from Git or a zip                  |
| `src/script-zip.ts`       | Checks and reads a zip of scripts                           |
| `src/recover.ts`          | Repairs an update that was cut off                          |
| `src/profiles.ts`         | Saves run profiles and reads pipeline results               |
| `setup.mjs`               | Installs what is missing, then starts the app               |
| `scripts/`                | Makes the zip for new PCs and the tutorial pictures         |
