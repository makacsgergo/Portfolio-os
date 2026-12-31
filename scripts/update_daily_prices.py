import json, os, time
from datetime import date, timedelta
from pathlib import Path
import requests
import fund_signals

ROOT = Path(__file__).resolve().parents[1]
UNIVERSE = ROOT / "universe.json"
OUTPUT = ROOT / "prices.json"
MOMENTUM = ROOT / "momentum.json"
FUNDS = ROOT / "funds.json"

UA = os.environ.get("SEC_USER_AGENT", "Portfolio OS research app contact@example.com")
HEADERS = {"User-Agent": UA, "Accept-Encoding": "gzip, deflate"}

# Stocks need two years for the momentum ranking, but only the last year goes
# into prices.json to keep it a reasonable size. The two index funds keep ten
# years, so older trades can still be compared with them.
CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart/{}?range={}&interval=1d"
KEEP_DAYS = 366


# Index funds the site compares the portfolio with.
BENCHMARKS = ["SPY", "QQQ"]


def get_json(url):
    r = requests.get(url, headers=HEADERS, timeout=30)
    r.raise_for_status()
    time.sleep(0.20)
    return r.json()


def get_daily_closes(ticker, span="2y"):
    """Return (dates, closes) as parallel lists of trading-day ISO dates and
    split-adjusted closing prices, skipping days with no reported close."""
    try:
        data = get_json(CHART_URL.format(ticker, span))
        result = data["chart"]["result"][0]
        timestamps = result.get("timestamp") or []
        closes = (result.get("indicators", {}).get("quote", [{}])[0] or {}).get("close") or []
        dates, out_closes = [], []
        for ts, close in zip(timestamps, closes):
            if close is None:
                continue
            dates.append(date.fromtimestamp(ts).isoformat())
            out_closes.append(round(float(close), 4))
        return dates, out_closes
    except Exception as e:
        print(ticker, "PRICE HISTORY ERROR", repr(e))
        return [], []


# Momentum: return over 12 months, leaving out the last one, ranked at each month end.
SKIP, LOOKBACK, LISTED, MONTHS_KEPT = 21, 252, 20, 36
# Second share classes, so one company cannot take two places.
SECOND_CLASS = {"GOOG", "FOX", "NWS"}


def month_ranking(i, cal, series, members):
    """Rank members at the close of cal[i], or None if too much data is missing."""
    recent, old = cal[i - SKIP], cal[i - LOOKBACK]
    ranks, missing = [], []
    for t in members:
        s = series.get(t, {})
        if s.get(cal[i]) and s.get(recent) and s.get(old):
            ranks.append({"ticker": t, "ret": round(s[recent] / s[old] - 1, 4)})
        else:
            missing.append(t)
    if len(ranks) < 0.8 * len(members):
        return None
    ranks.sort(key=lambda r: -r["ret"])
    return {"signal": cal[i], "trade": cal[i + 1], "ranks": ranks[:LISTED], "missing": missing}


def update_momentum(existing, cal, series, members):
    """Add rankings for finished months. Published months are never rewritten,
    so the paper portfolio cannot benefit from hindsight."""
    months = {m["signal"]: m for m in existing.get("months", [])}
    for i in range(LOOKBACK, len(cal) - 1):
        if cal[i][:7] != cal[i + 1][:7] and cal[i] not in months:
            m = month_ranking(i, cal, series, members)
            if m:
                months[cal[i]] = m
    return {"months": [months[k] for k in sorted(months)][-MONTHS_KEPT:]}


def main():
    universe = json.loads(UNIVERSE.read_text())
    tickers = sorted({x["ticker"].upper() for x in universe.get("stocks", [])} | set(BENCHMARKS))
    existing = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else {}
    out_tickers = existing.get("tickers", {})

    successful, failed, series = 0, [], {}
    cutoff = (date.today() - timedelta(days=KEEP_DAYS)).isoformat()
    for ticker in tickers:
        dates, closes = get_daily_closes(ticker, "10y" if ticker in BENCHMARKS else "2y")
        if len(dates) >= 2:
            series[ticker] = dict(zip(dates, closes))
            if ticker not in BENCHMARKS:
                first = next((i for i, d in enumerate(dates) if d >= cutoff), len(dates))
                dates, closes = dates[first:], closes[first:]
        if len(dates) >= 2:
            out_tickers[ticker] = {"dates": dates, "closes": closes}
            successful += 1
            print(ticker, "OK", len(dates), "days")
        else:
            failed.append(ticker)

    result = {
        "source": "Yahoo Finance chart endpoint",
        "range": "1y (10y for SPY and QQQ)",
        "interval": "1d",
        "updated_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "tickers": out_tickers,
    }
    OUTPUT.write_text(json.dumps(result) + "\n")

    members = [x["ticker"].upper() for x in universe.get("stocks", []) if "S&P 500" in x.get("index", "")]
    members = [t for t in members if t not in SECOND_CLASS]
    old = json.loads(MOMENTUM.read_text()) if MOMENTUM.exists() else {}
    momentum = update_momentum(old, sorted(series.get("SPY", {})), series, members)
    MOMENTUM.write_text(json.dumps(momentum) + "\n")
    funds = fund_signals.fetch(get_json, CHART_URL, json.loads(FUNDS.read_text()) if FUNDS.exists() else {})
    FUNDS.write_text(json.dumps(funds) + "\n")
    print("Momentum months:", len(momentum["months"]))
    print(f"Daily prices: {successful} ok, {len(failed)} failed")
    if failed:
        print("Failed tickers:", ", ".join(failed))


if __name__ == "__main__":
    main()
