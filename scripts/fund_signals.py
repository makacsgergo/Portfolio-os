"""Daily values and signals for the trend rule and the fund rotation.

Uses European funds traded in Milan, converted to USD, with payouts counted as reinvested.
Everything written to funds.json is only added to, never recalculated, so the paper
portfolios cannot benefit from hindsight."""
from datetime import datetime, timedelta, timezone

SP = "CSSPX"
FUNDS = {
    SP: "S&P 500",
    "CSNDX": "Nasdaq-100",
    "IMEU": "European shares",
    "EIMI": "Emerging markets",
    "IUSP": "US property",
    "PHAU": "Gold",
    "US10": "US Treasuries, 10+ years",
    "IBTM": "US Treasuries, 7-10 years",
    "LQDE": "US company bonds",
    "AIGC": "Commodities",
}
AVERAGE, BAND = 200, 0.02
WINDOWS = {"r3": 63, "r6": 126, "r12": 252}
PICKS, ENOUGH, DAYS_KEPT, STALE_DAYS = 4, 8, 780, 10
MARKET_DONE_UTC = 17  # Milan closes at 15:30 or 16:30 UTC


def read_chart(data, now=None):
    """{date: value} from a Yahoo chart reply, using its payout-adjusted closes.
    Leaves out today's bar until the market has closed."""
    now = now or datetime.now(timezone.utc)
    r = data["chart"]["result"][0]
    shift = (r.get("meta") or {}).get("gmtoffset") or 0
    closes = (r["indicators"].get("adjclose") or [{}])[0].get("adjclose") or r["indicators"]["quote"][0]["close"]
    out = {}
    for ts, close in zip(r.get("timestamp") or [], closes):
        d = datetime.fromtimestamp(ts + shift, timezone.utc).date()
        if close and close > 0 and (d < now.date() or now.hour >= MARKET_DONE_UTC):
            out[d.isoformat()] = float(close)
    return out


def on(series, d, stale=STALE_DAYS):
    """Value on d, or the last one from the days just before it."""
    day = datetime.fromisoformat(d)
    for back in range(stale + 1):
        v = series.get((day - timedelta(days=back)).date().isoformat())
        if v:
            return v
    return None


def clean(series):
    """Drop single-day price errors, which jump and then come straight back."""
    days = sorted(series)
    bad = {b for a, b, c in zip(days, days[1:], days[2:])
           if abs(series[b] / series[a] - 1) > 0.12 and abs(series[c] / series[a] - 1) < 0.04}
    return {d: series[d] for d in days if d not in bad}


def in_usd(series, usd_per_eur):
    rates = ((d, v, on(usd_per_eur, d)) for d, v in clean(series).items())
    return {d: v * fx for d, v, fx in rates if fx}


def ranking(cal, i, funds):
    """Rank the funds by 3, 6 and 12 month return at the close of cal[i]."""
    rows, missing = [], []
    for t in FUNDS:
        s = funds.get(t, {})
        now, past = on(s, cal[i]), {k: on(s, cal[i - n]) for k, n in WINDOWS.items()}
        recent = [v for v in (on(s, d) for d in cal[i - AVERAGE + 1:i + 1]) if v]
        if not now or not all(past.values()) or len(recent) < AVERAGE:
            missing.append(t)
            continue
        rows.append({"fund": t, **{k: round(now / v - 1, 4) for k, v in past.items()},
                     "above": now > sum(recent) / AVERAGE})
    if len(rows) < ENOUGH:
        return None
    places = {r["fund"]: sum(sum(o[k] > r[k] for o in rows) for k in WINDOWS) for r in rows}
    rows.sort(key=lambda r: (places[r["fund"]], -r["r12"]))
    return {"signal": cal[i], "picks": [r["fund"] for r in rows[:PICKS] if r["above"]], "ranks": rows, "missing": missing}


def add_values(old, cal, funds):
    dates, values, seen = list(old.get("dates", [])), dict(old.get("values", {})), dict(old.get("seen", {}))
    new = [d for d in cal if not dates or d > dates[-1]][-DAYS_KEPT:]
    for t in FUNDS:
        s, v = funds.get(t, {}), list(values.get(t) or [None] * len(dates))
        base = v[dates.index(seen[t])] if seen.get(t) in dates else None
        for d in new:
            now, then = s.get(d), on(s, seen[t]) if base else None
            if now and (then or not base):
                base = round(base * now / then, 4) if base else 100.0
                seen[t] = d
            v.append(base)
        values[t] = v[-DAYS_KEPT:]
    return {"dates": (dates + new)[-DAYS_KEPT:], "values": values, "seen": seen}


def add_trend(old, cal, sp):
    changes, checked = list(old.get("changes", [])), old.get("checked", "")
    hold = changes[-1]["hold"] if changes else False
    closes = [sp[d] for d in cal]
    for i in range(AVERAGE - 1, len(cal)):
        if cal[i] <= checked:
            continue
        gap = closes[i] / (sum(closes[i - AVERAGE + 1:i + 1]) / AVERAGE) - 1
        want = gap >= -BAND if hold else gap > BAND
        if want != hold or not changes:
            changes.append({"signal": cal[i], "hold": want})
        hold, checked = want, cal[i]
    return {"checked": checked, "changes": changes}


def update(old, funds):
    """Add new days to the saved file. funds: {ticker: {date: value in USD}}."""
    cal = sorted(funds.get(SP, {}))
    if len(cal) <= WINDOWS["r12"]:
        return old or {"dates": [], "values": {}, "months": []}
    months = {m["signal"]: m for m in old.get("months", [])}
    for i in range(max(WINDOWS["r12"], len(cal) - DAYS_KEPT), len(cal) - 1):
        if cal[i][:7] != cal[i + 1][:7] and cal[i] not in months:
            m = ranking(cal, i, funds)
            if m:
                months[cal[i]] = m
    return {"names": FUNDS, **add_values(old, cal, funds), "trend": add_trend(old.get("trend", {}), cal, funds[SP]),
            "months": [months[k] for k in sorted(months)], "now": ranking(cal, len(cal) - 1, funds)}


def fetch(get_json, url, old):
    try:
        fx = read_chart(get_json(url.format("EURUSD=X", "10y")))
    except Exception as e:
        print("EURUSD ERROR", repr(e))
        fx = {}
    funds = {}
    for t in FUNDS if fx else []:
        try:
            funds[t] = in_usd(read_chart(get_json(url.format(t + ".MI", "10y"))), fx)
            print(t, "OK", len(funds[t]), "days")
        except Exception as e:
            print(t, "FUND ERROR", repr(e))
    return update(old, funds)
