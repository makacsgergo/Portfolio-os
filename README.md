# Portfolio OS

Personal portfolio and stock research site, hosted on GitHub Pages.

- `index.html`, `app.css`: the page shell and styles.
- `app.js`: pages, forms, import and backup.
- `calc.js`: returns, risk and buy plan maths. Test it with `node --test tests/*.test.js`.
- `practice.js`: order fees, the three paper portfolios and the trade journal. The same command tests it. Test the fund signals with `python3 -m unittest discover tests`.
- `charts.js`: chart drawing.
- `research.js`: hand-written company notes.
- `fonts/`: Schibsted Grotesk, under the Open Font License.

When you change a script or the styles, raise the `?v=` numbers in `index.html` so browsers load the new version.

- `universe.json`: the companies the site covers. Add a company here to get its prices and SEC financials.
- `momentum.json`: the monthly top 20 for the paper portfolio, made by the price update. Published months are never changed.
- `funds.json`: daily values and signals for the trend rule and the fund rotation, made by `scripts/fund_signals.py` during the price update. It uses ten Milan-listed funds, in dollars with payouts reinvested. Published days and signals are never changed.
- `prices.json`: a year of daily closes, plus ten years of the SPY and QQQ funds used for comparison, updated on weekdays by `daily-prices.yml`.
- `financials.json`: annual figures from SEC filings, updated daily by `financials.yml`.
- `financial_qa.yml`: a manual data check. Run it from the Actions tab.

Transactions stay in the browser's local storage on each device. They are never uploaded, so use Save a backup on the Holdings page.
Importing a file with non-USD trades sends the trade dates and currencies, but no amounts or tickers, to frankfurter.dev for exchange rates.

To import from Revolut, export the stocks account statement and save it as CSV, then use Import.
