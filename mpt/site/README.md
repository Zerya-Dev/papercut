# Results page

Compares Minecraft servers test by test, as static files. It is made from run files and needs no server of its own.

```bash
just mpt test -e vanilla -e papercut    # makes the run files in .mpt/runs
just mpt site build <folder>            # writes the page
just mpt site build <folder> --from <runs> --before <older runs>
```

`--from` can be given several times, and the newest run of each test counts. `--before` shows what broke and what got fixed
since an older set. The suite decides which tests are listed: a test without a run is "not run".

All links are relative, so any web server and any folder will do. Opening `index.html` as a file does not work, because
browsers do not let such a page load its data. To look at it: `python3 -m http.server -d <folder>`.

## What counts

- Only a pass is a pass. Unsupported and not run are shown for themselves, and there is no overall score.
- A server without a test driver is asked through commands. Its result counts only where Mojang's server, asked in the same
  way (`vanilla-commands`), passes that test. A failure does not count if the player turned and clicked in the same tick,
  because there the direction can change from run to run, on Mojang's server too. `shared/collect.ts` has these rules.
- `categories.json` puts the test files into categories.

## Textures

The page has none. A visitor can load them from Mojang's servers into their own browser, after a question. The page cannot
work around it if Mojang stops allowing that; then it keeps the coloured shapes.

## Working on it

`node fixtures/sample.ts <folder> 5000` builds a page with made-up results, and says so on it.
