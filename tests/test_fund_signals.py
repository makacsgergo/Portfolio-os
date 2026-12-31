import sys, unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import fund_signals as F

DAYS = [d.isoformat() for d in (date(2024, 1, 1) + timedelta(days=i) for i in range(800)) if d.weekday() < 5]


def feed(n=len(DAYS), speed=None):
    speed = speed or {t: i * 0.0002 for i, t in enumerate(F.FUNDS)}
    return {t: {d: 50 * (1 + s) ** i for i, d in enumerate(DAYS[:n])} for t, s in speed.items()}


class Signals(unittest.TestCase):
    def test_growing_day_by_day_matches_one_go(self):
        step = {}
        for n in range(300, 420):
            step = F.update(step, feed(n))
        whole = F.update({}, feed(419))
        self.assertEqual(step["trend"]["checked"], whole["trend"]["checked"])
        self.assertEqual(step["trend"]["changes"], whole["trend"]["changes"])
        self.assertEqual(step["months"][-3:], whole["months"][-3:])

    def test_saved_days_do_not_change_when_the_feed_is_restated(self):
        a = F.update({}, feed(400))
        restated = {t: {d: v * 0.5 for d, v in s.items()} for t, s in feed(410).items()}
        b = F.update(a, restated)
        for t in F.FUNDS:
            self.assertEqual(b["values"][t][:400], a["values"][t])
        v = b["values"]["AIGC"]
        self.assertAlmostEqual(v[400] / v[399], 1.0018, places=4)

    def test_picks_strongest_funds_above_average(self):
        self.assertEqual(F.update({}, feed())["now"]["picks"], ["AIGC", "LQDE", "IBTM", "US10"])
        falling = F.update({}, feed(speed={t: -0.001 for t in F.FUNDS}))
        self.assertEqual(falling["now"]["picks"], [])
        self.assertEqual([c["hold"] for c in falling["trend"]["changes"]], [False])

    def test_trend_waits_for_two_percent(self):
        cal = DAYS[:260]
        for last, hold in ((101.5, False), (103, True)):
            sp = {d: 100.0 for d in cal[:-1]} | {cal[-1]: last}
            self.assertEqual(F.add_trend({}, cal, sp)["changes"][-1]["hold"], hold)

    def test_missing_fund_is_reported_and_catches_up(self):
        gone = feed(410)
        a = F.update({}, feed(400))
        del gone["PHAU"]
        b = F.update(a, gone)
        self.assertIn("PHAU", b["now"]["missing"])
        self.assertEqual(b["values"]["PHAU"][-1], a["values"]["PHAU"][-1])
        c, whole = F.update(b, feed(411)), F.update({}, feed(411))
        self.assertAlmostEqual(c["values"]["PHAU"][-1], whole["values"]["PHAU"][-1], places=2)

    def test_failed_index_fund_leaves_the_file_alone(self):
        a = F.update({}, feed(400))
        self.assertEqual(F.update(a, {}), a)

    def test_unfinished_day_is_left_out_and_adjusted_closes_are_used(self):
        ts = [int(datetime(2026, 5, d, 7, tzinfo=timezone.utc).timestamp()) for d in (5, 6)]
        reply = {"chart": {"result": [{"meta": {"gmtoffset": 7200}, "timestamp": ts,
                 "indicators": {"quote": [{"close": [10, 11]}], "adjclose": [{"adjclose": [9, 10]}]}}]}}
        noon, evening = (datetime(2026, 5, 6, h, tzinfo=timezone.utc) for h in (12, 21))
        self.assertEqual(F.read_chart(reply, noon), {"2026-05-05": 9})
        self.assertEqual(F.read_chart(reply, evening), {"2026-05-05": 9, "2026-05-06": 10})

    def test_one_day_price_error_is_dropped(self):
        self.assertEqual(list(F.clean({"a": 10, "b": 15, "c": 10.1})), ["a", "c"])


if __name__ == "__main__":
    unittest.main()
