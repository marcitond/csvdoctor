# csvdoctor website

A browser site for [csvdoctor](https://github.com/marcitond/csvdoctor), the open-source tool by Marc Itond that profiles, cleans, and checks CSV files.

The published site is https://marcitond.github.io/csvdoctor/.

The page reads the file in the browser. The CSV is not uploaded. There is no account or API key.

## What it does

- Opens a CSV by drop, file picker, or paste. Comma, semicolon, tab, and pipe delimiters are detected. Quoted multi-line fields and a UTF-8 BOM are handled.
- Writes a plain-English summary, then cleans the file. Each fix shows the before value, the after value, and the reason. Any cleaning step can be switched off before download.
- Profiles columns and runs the same quality checks as the command-line tool.
- Accepts typed or spoken requests such as “clean my file” or “fail if nulls are over five percent”. Requests are matched with local rules. If a request is not understood, the page says so.
- Shows the equivalent `csvdoctor` command, and can export the profile as JSON or Markdown.

## Privacy

File contents stay in the visitor’s browser. The site does not include analytics.

Voice input uses the browser’s speech recognition when it is available. Some browsers send microphone audio to the browser maker’s speech service. That disclosure is shown next to the microphone. Typing always works.

## CLI parity

Cleaned CSV output and check messages are tested against the `csvdoctor` CLI in this repository.

Intentional differences:

- The command-line tool always standardizes missing-value tokens and always repairs ragged rows. The website can switch those two steps off. When either step is off, the copied command notes that the CLI cannot express that choice.
- The website can show a preview and a list of fixes. The CLI prints counts.
- JSON export follows the CLI profile structure. The website also offers a Markdown export of the same profile.
- A passing check prints `OK: <name> passed all checks`. The CLI uses the path argument; the website uses the file name the visitor opened. Failure lines match the CLI exactly.
- The CLI sniffs a delimiter and then reads with Python’s default dialect, so a space after a comma stays in the cell until cleaning trims it. The website does the same.

## Develop

From the repository root:

```bash
python -m pip install -e .
cd website
npm install
npm test
npm run build
```

`npm test` runs command-interpretation tests, display tests, engine tests, and CLI parity checks against the CLI in the parent repository.

The production build uses the `/csvdoctor/` base path required by GitHub Pages.

## License

MIT © 2026 Marc Itond
