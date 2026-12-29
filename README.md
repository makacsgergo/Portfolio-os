# Portfolio OS

Personal portfolio and stock research site, hosted on GitHub Pages.

- `index.html`, `app.js`, `app.css`: the whole site. When you change `app.js`, raise the `?v=` number in `index.html` so browsers load the new version.
- `universe.json`: the companies the site covers. Add a company here to get its prices and SEC financials.
- `prices.json`: a year of daily closes, updated on weekdays by `daily-prices.yml`.
- `financials.json`: annual figures from SEC filings, updated daily by `financials.yml`.
- `financial_qa.yml`: a manual data check. Run it from the Actions tab.

Transactions stay in the browser's local storage on each device. They are never uploaded, so keep the broker file you imported as a backup.
Importing a file with non-USD trades sends the trade dates and currencies, but no amounts or tickers, to frankfurter.dev for exchange rates.

To import from Revolut, export the stocks account statement and save it as CSV, then use Import.
