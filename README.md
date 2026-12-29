# VPP Test Runner UI

A separate app that lists, selects and runs the Playwright tests in `VPP_PW_Automation`. That project is not changed and works without this one.

Status: stage 4, without the installer. You can select, save and run tests, change settings, see and download results, and update the test scripts. The installer and CI/CD are not built yet. How to use the app is in `../AutomatioFW/tutorialUI.md`. The plan is in `../AutomatioFW/UI_PLAN.md`.

## Set up

1. Keep this folder next to `VPP_PW_Automation`, and run `npm ci` in both.
2. Run `npx playwright install chromium` in `VPP_PW_Automation`. To run this project's own checks, run it here too.
3. Here, run `npm run build`. Repeat it after changing the screens.

## Open the app

```powershell
npm start
```

The browser opens `http://127.0.0.1:4780`. Only this PC can reach it. Keep the PowerShell window open, and press Ctrl+C there to close the app.

- New and changed tests appear by themselves.
- Suites are saved in `data/suites.json`. Use Export and Import to share them.

## Run tests from the command line

```powershell
npm run runner -- list
npm run runner -- run --ids GAME_001,GAME_006
npm run runner -- run --suite smoke
```

Every other option is optional: `--environment --url --player --currency --jurisdiction --symbol --browsers --retries`. Empty options use the values saved in the automation project.

- One browser is used by default, and two at most. QA supports two in total, across all PCs.
- The latest result is saved in `data/results/none.json`, and shown on the Results screen, without launch links or tokens.
- Press Ctrl+C to stop a run.
- Each run replaces the reports in `VPP_PW_Automation`, as a normal run does.

## Change the app

Update `../AutomatioFW/tutorialUI.md` in the same change. If a screen looks different, run `npm run pictures` to replace its pictures. This does not contact QA.

## Check changes

`npm run check` checks types and formatting, and runs the tests. It uses sample tests and never contacts QA.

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
| `src/pdf.ts`              | PDFs                                                        |
| `src/settings-rules.ts`   | Rules for settings, used by the service and the screens     |
| `projects/vpp-values.mjs` | Reads the values saved in the automation project            |
| `src/updater.ts`          | Updates the test scripts from Git or a zip                  |
| `src/script-zip.ts`       | Checks and reads a zip of scripts                           |
| `src/recover.ts`          | Repairs an update that was cut off                          |
