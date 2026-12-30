# era-post-check

Checks dental insurance payment files (835) before they are posted. Safe claims are posted. Everything else goes to a person, with the reason and the next step in plain English.

![An inbox of claims. The open one is a crown the insurer allowed $90 less for than usual. The wrong figure is highlighted, next to a chart of the last 12 payments](docs/screen.png)

```bash
npm install
npm start          # http://localhost:8835, with a made-up office and a week of payments
npm run demo       # the same week in the terminal
npm test
```

Needs Node 24. TypeScript without a build step, and PostgreSQL through [PGlite](https://pglite.dev), so there is nothing else to set up. All patients, insurers and payments are invented.

## What it checks

- **The whole payment:** the claims add up to the total, the total matches the bank deposit, the file was not loaded before, and it is for this office. If not, nothing is posted.
- **Each claim:** right patient, right charge, every line adds up, not paid before, nothing missing.
- **Refusals sent as "processed".** Most denials arrive as status 1 with $0 paid, because status 4 only means the patient was not recognized ([X12](https://x12.org/resources/requests-for-interpretation/rfi-1423-835-clp02-claim-status-code-4)). It reads the reasons, not the status.
- **Money the office is owed:** paid below contract, procedure changed, write-off pushed onto the patient.
- **Take-backs:** a reversal and its replacement are only posted together.

The ledger and the history can only be added to, and every decision keeps a name and a reason.

## Prices nobody typed in

A contract price can only be checked if someone entered it. For the rest, `src/learn.ts` works out what each insurer normally allows and pays from the office's past payment files:

> Harbor Mutual usually allows $844.00 for D2740 (12 of 12 earlier payments). This time it allowed $754.00, $90.00 less.

It is not a language model. It writes small sums, shortest first, keeps one only if it explains more than it costs, and checks it on payments it had covered. It was given + − min max, times the units, percent of, and the idea that one amount can depend on the insurer or the procedure code and can change once on some date. With too few payments, or no pattern, it says nothing.

## Results

The test data was written by a separate AI agent that never saw the code.

| | |
|---|---|
| 20 payment files, 48 claims | all right, first run |
| 12 offices, 190 new payments against their past | 189 right on the first run: all 62 wrong payments caught, no alarm on the 95 normal ones |

The miss was a procedure that insurer had never paid before. It now needs at least 3 payments for a procedure, and that case passes.

## Limits

- The data is invented and tidy. It has not been run on real payment files.
- The person writing the second test was told which kinds of rules exist, such as price lists and percentages. Real insurers will do things that are not on that list.
- It does not know a patient's plan. If about 1 patient in 10 has a rarer plan with the same insurer, those get flagged as odd.
- Yearly maximums, waiting periods and second insurers are not worked out. Second-insurer payments always go to a person.
- The 835 rules come from public references, not the official X12 guide. Check them against it before real use.
- It is a demo: one office, one computer, no login. It is not ready for real patient data.

## Licence

MIT. The typeface is Inter, under the SIL Open Font License (`src/fonts/`).
