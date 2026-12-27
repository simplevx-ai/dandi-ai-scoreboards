// 단디 AI 점수판 서버 (무료 · 만든이 단디)
// 내 PC 127.0.0.1에서만 열리는 작은 웹 서버. 화면(web/*)은 exe 안에 들어 있고, 시세·자료는 공개 주소에서 받아 넘긴다.
// 시장(Info.Market)은 만들 때 정한다: kr 한국 주식 · us 미국 주식 · fu 나스닥 지수선물 · co 코인 선물 · sp 현물 코인
// 두 번 누르면 엣지(없으면 크롬, 그다음 기본 브라우저)로 창을 연다. --serve 는 창 없이 서버만 켠다(시험용).
// 마지막 요청 뒤 5분이 지나면 저절로 꺼진다. 주문·계좌 연동·외부 AI 키 기능은 없다.
// 원본: 코덱스가 만든 AI 점수판 0.5(Go) → C#(.NET Framework 4, 윈도우 기본)으로 옮기고 자료를 더함. 만들기: python tools/build.py
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Xml;
using Microsoft.Win32;

class Data
{
    public List<double[]> Bars = new List<double[]>();
    public string Source = "";
    public long At, Stamp;
    public double Price;
    public string Status = "";
    public void Add(long t, double o, double h, double l, double c, double v)
    {
        if (t > 0 && o > 0 && l > 0 && l <= c && l <= o && h >= c && h >= o) Bars.Add(new double[] { t, o, h, l, c, v });
    }
    public Dictionary<string, object> Map()
    {
        return new Dictionary<string, object> { { "Bars", Bars }, { "Source", Source }, { "At", At }, { "Stamp", Stamp }, { "Price", Price }, { "Status", Status } };
    }
}

static class Program
{
    const string Ping = "DandiScore-07";
    const string UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36";
    static readonly JavaScriptSerializer J = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 256 };
    static readonly Regex Valid = new Regex("^(kr:[0-9]{6}|fu:[A-Z0-9]{1,6}=F|us:[A-Z][A-Z0-9-]{0,9}|co:[A-Z0-9]{2,15}|sp:[A-Z0-9]{2,15})$");
    static readonly Regex Coin = new Regex("^[A-Z0-9]{2,15}$");
    static readonly SemaphoreSlim Jobs = new SemaphoreSlim(6);
    static readonly Dictionary<string, KeyValuePair<DateTime, byte[]>> Cache = new Dictionary<string, KeyValuePair<DateTime, byte[]>>();
    static readonly object CacheLock = new object();
    static readonly TimeZoneInfo NY = FindZone("Eastern Standard Time");
    static readonly Dictionary<string, int> Cik = new Dictionary<string, int>();
    static Dictionary<string, List<string[]>> Names = new Dictionary<string, List<string[]>>();
    static string host;
    static long last = Now();
    static volatile bool pageSeen;

    static TimeZoneInfo FindZone(string id)
    {
        try { return TimeZoneInfo.FindSystemTimeZoneById(id); } catch { return TimeZoneInfo.CreateCustomTimeZone("ET", TimeSpan.FromHours(-5), "ET", "ET"); }
    }
    static long Now() { return (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds; }
    static long Unix(DateTime utc) { return (long)(utc - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds; }
    static DateTime KstNow() { return DateTime.UtcNow.AddHours(9); }
    static DateTime FromUnix(long t) { return new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc).AddSeconds(t); }

    // ---------- JSON 도우미 ----------
    static object P(string s) { if (string.IsNullOrEmpty(s)) return null; try { return J.DeserializeObject(s); } catch { return null; } }
    static object F(object o, string key)
    {
        var d = o as Dictionary<string, object>;
        if (d == null) return null;
        object v;
        if (d.TryGetValue(key, out v)) return v;
        foreach (var kv in d) if (string.Equals(kv.Key, key, StringComparison.OrdinalIgnoreCase)) return kv.Value;
        return null;
    }
    static object[] A(object o)
    {
        if (o is object[]) return (object[])o;
        var l = o as ArrayList;
        return l == null ? null : l.ToArray();
    }
    static double N(object o)
    {
        if (o == null) return 0;
        var s = o as string;
        if (s != null)
        {
            double v;
            return double.TryParse(s.Replace(",", "").Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out v) ? v : 0;
        }
        try { double v = Convert.ToDouble(o, CultureInfo.InvariantCulture); return double.IsNaN(v) || double.IsInfinity(v) ? 0 : v; } catch { return 0; }
    }
    static string S(object o) { return o == null ? "" : Convert.ToString(o, CultureInfo.InvariantCulture); }
    static byte[] Json(object o)
    {
        // 40초 기다림이 끝난 뒤 늦게 온 자료가 같은 사전에 쓰는 중일 수 있어, 잠근 채 복사해서 내보낸다
        var d = o as Dictionary<string, object>;
        if (d != null) lock (d) o = new Dictionary<string, object>(d);
        return Encoding.UTF8.GetBytes(J.Serialize(o));
    }
    static void Put(Dictionary<string, object> o, string k, object v) { lock (o) o[k] = v; }

    // ---------- 바깥 주소에서 받기 ----------
    static string Get(string url, int timeout = 9000)
    {
        if (!Jobs.Wait(25000)) return null;
        System.Threading.Timer kill = null;
        try
        {
            var r = (HttpWebRequest)WebRequest.Create(url);
            // 윈도우 11 등에서 통신이 시간 제한을 무시하고 멈추는 일이 있어, 넉넉한 시간 뒤 강제로 끊는다
            kill = new System.Threading.Timer(_ => { try { r.Abort(); } catch { } }, null, Math.Max(60000, timeout * 4), Timeout.Infinite);
            r.UserAgent = UA;
            r.Accept = "*/*";
            r.Headers["Accept-Language"] = "ko-KR,ko;q=0.9,en;q=0.8";
            r.Timeout = timeout;
            r.ReadWriteTimeout = timeout;
            r.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            using (var res = (HttpWebResponse)r.GetResponse())
            {
                if ((int)res.StatusCode != 200) return null;
                using (var s = res.GetResponseStream())
                using (var m = new MemoryStream())
                {
                    var buf = new byte[65536];
                    int n;
                    while ((n = s.Read(buf, 0, buf.Length)) > 0)
                    {
                        m.Write(buf, 0, n);
                        if (m.Length > (8 << 20)) return null;
                    }
                    return Encoding.UTF8.GetString(m.ToArray());
                }
            }
        }
        catch { return null; }
        finally { if (kill != null) kill.Dispose(); Jobs.Release(); }
    }
    static string CurlGet(string url)
    {
        try
        {
            string exe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "curl.exe");
            if (!File.Exists(exe)) return null;
            var p = new ProcessStartInfo(exe, "-s -L --max-time 25 -A \"" + UA + "\" \"" + url + "\"") { UseShellExecute = false, RedirectStandardOutput = true, CreateNoWindow = true, StandardOutputEncoding = Encoding.UTF8 };
            using (var pr = Process.Start(p))
            {
                string s = pr.StandardOutput.ReadToEnd();
                pr.WaitForExit(30000);
                return pr.ExitCode == 0 && s.Length > 1000 ? s : null;
            }
        }
        catch { return null; }
    }
    [ThreadStatic] static int shortCache;   // 일부 자료를 못 받았으면 짧게만 저장(초)
    static byte[] Cached(string key, int seconds, Func<byte[]> make)
    {
        shortCache = 0;
        lock (CacheLock)
        {
            KeyValuePair<DateTime, byte[]> v;
            if (Cache.TryGetValue(key, out v) && DateTime.UtcNow < v.Key) return v.Value;
        }
        var b = make();
        if (b == null) return null;
        if (shortCache > 0 && shortCache < seconds) seconds = shortCache;
        lock (CacheLock)
        {
            if (Cache.Count > 600)
            {
                var old = Cache.Where(x => DateTime.UtcNow > x.Value.Key).Select(x => x.Key).ToList();
                foreach (var k in old) Cache.Remove(k);
            }
            Cache[key] = new KeyValuePair<DateTime, byte[]>(DateTime.UtcNow.AddSeconds(seconds), b);
        }
        return b;
    }
    static void Parallel(params Action[] work)
    {
        var done = new CountdownEvent(work.Length);
        foreach (var w in work)
        {
            var job = w;
            ThreadPool.QueueUserWorkItem(_ => { try { job(); } catch { } finally { done.Signal(); } });
        }
        done.Wait(TimeSpan.FromSeconds(40));
    }

    // ---------- 시세 ----------
    static Data Naver(string sym, string tf)
    {
        var d = new Data();
        string period = "day";
        int days = 405;
        if (tf != "1d") { period = "minute" + tf.TrimEnd('m'); days = tf == "30m" ? 55 : 7; }
        var today = KstNow();
        var a = A(P(Get("https://api.stock.naver.com/chart/domestic/item/" + sym + "/" + period + "?startDateTime=" + today.AddDays(-days).ToString("yyyyMMdd") + "0000&endDateTime=" + today.ToString("yyyyMMdd") + "2359")));
        if (a == null) return d;
        d.Source = "네이버 증권";
        foreach (var b in a)
        {
            string dt = S(F(b, "localDateTime"));
            double p = N(F(b, "currentPrice"));
            if (tf == "1d") { dt = S(F(b, "localDate")) + "090000"; p = N(F(b, "closePrice")); }
            DateTime t;
            if (DateTime.TryParseExact(dt, "yyyyMMddHHmmss", CultureInfo.InvariantCulture, DateTimeStyles.None, out t))
                d.Add(Unix(DateTime.SpecifyKind(t, DateTimeKind.Utc)) - 9 * 3600, N(F(b, "openPrice")), N(F(b, "highPrice")), N(F(b, "lowPrice")), p, N(F(b, "accumulatedTradingVolume")));
        }
        return d;
    }
    static Data Yahoo(string sym, string tf)
    {
        var d = new Data();
        string span = tf == "1d" ? "1y" : tf == "30m" ? "60d" : "5d";
        foreach (var hn in new[] { "query1", "query2" })
        {
            var x = P(Get("https://" + hn + ".finance.yahoo.com/v8/finance/chart/" + Uri.EscapeDataString(sym) + "?range=" + span + "&interval=" + tf));
            var res = A(F(F(x, "chart"), "result"));
            if (res == null || res.Length == 0) continue;
            var r = res[0];
            var meta = F(r, "meta");
            if (S(F(meta, "symbol")) != sym) continue;
            var q = A(F(F(r, "indicators"), "quote"));
            var ts = A(F(r, "timestamp"));
            if (q == null || q.Length == 0 || ts == null) continue;
            object[] o = A(F(q[0], "open")), h = A(F(q[0], "high")), l = A(F(q[0], "low")), c = A(F(q[0], "close")), v = A(F(q[0], "volume"));
            if (o == null || h == null || l == null || c == null) continue;
            d.Source = "Yahoo Finance";
            d.Stamp = (long)N(F(meta, "regularMarketTime"));
            d.Price = N(F(meta, "regularMarketPrice"));
            for (int i = 0; i < ts.Length; i++)
            {
                if (i >= c.Length || i >= o.Length || i >= l.Length || i >= h.Length) break;
                long t = (long)N(ts[i]);
                if (tf != "1d") { long n = tf == "5m" ? 300 : tf == "30m" ? 1800 : 60; t = t / n * n; }
                d.Add(t, N(o[i]), N(h[i]), N(l[i]), N(c[i]), v != null && i < v.Length ? N(v[i]) : 0);
            }
            if (d.Bars.Count > 0) return d;
        }
        return d;
    }
    static Data Binance(string sym, string tf)
    {
        var d = new Data { Source = "Binance USDⓈ-M" };
        var a = A(P(Get("https://fapi.binance.com/fapi/v1/klines?symbol=" + sym + "USDT&interval=" + tf + "&limit=300")));
        if (a == null) return d;
        foreach (var b in a)
        {
            var k = A(b);
            if (k != null && k.Length >= 6) d.Add((long)(N(k[0]) / 1000), N(k[1]), N(k[2]), N(k[3]), N(k[4]), N(k[5]));
        }
        return d;
    }
    static Data Upbit(string sym, string tf)
    {
        var d = new Data { Source = "업비트 KRW 현물" };
        string u = tf == "1d" ? "https://api.upbit.com/v1/candles/days?market=KRW-" + sym + "&count=200"
            : "https://api.upbit.com/v1/candles/minutes/" + (tf == "4h" ? "240" : tf.TrimEnd('m')) + "?market=KRW-" + sym + "&count=200";
        var a = A(P(Get(u)));
        if (a == null) return d;
        foreach (var b in a)
        {
            DateTime t;
            if (DateTime.TryParse(S(F(b, "candle_date_time_utc")), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out t))
                d.Add(Unix(t), N(F(b, "opening_price")), N(F(b, "high_price")), N(F(b, "low_price")), N(F(b, "trade_price")), N(F(b, "candle_acc_trade_volume")));
        }
        return d;
    }
    // 주식은 09:00 KST / 09:30 ET, 선물은 18:00 ET에 하루가 시작한다. 30분봉을 4시간으로 묶는다.
    static List<double[]> Aggregate(List<double[]> a, string m)
    {
        int start = m == "kr" ? 540 : m == "fu" ? 1080 : 570;
        var outp = new List<double[]>();
        foreach (var b0 in a)
        {
            var b = (double[])b0.Clone();
            var utc = FromUnix((long)b[0]);
            var local = m == "kr" ? utc.AddHours(9) : TimeZoneInfo.ConvertTimeFromUtc(utc, NY);
            int delta = (local.Hour * 60 + local.Minute - start + 1440) % 240;
            double bucket = b[0] - delta * 60;
            int n = outp.Count;
            if (n == 0 || outp[n - 1][0] != bucket) { b[0] = bucket; outp.Add(b); continue; }
            var z = outp[n - 1];
            z[2] = Math.Max(b[2], z[2]); z[3] = Math.Min(b[3], z[3]); z[4] = b[4]; z[5] += b[5];
        }
        return outp;
    }
    static Data Fetch(string m, string s, string tf)
    {
        bool combine = tf == "4h" && m != "co" && m != "sp";
        if (combine) tf = "30m";
        var d = new Data();
        if (m == "kr")
        {
            if (combine) foreach (var suf in new[] { ".KS", ".KQ" }) { d = Yahoo(s + suf, tf); if (d.Bars.Count > 200) break; }
            if (d.Bars.Count < 2) d = Naver(s, tf);
            if (d.Bars.Count < 2) foreach (var suf in new[] { ".KS", ".KQ" }) { d = Yahoo(s + suf, tf); if (d.Bars.Count > 1) break; }
        }
        else if (m == "co") d = Binance(s, tf);
        else if (m == "sp") d = Upbit(s, tf);
        else d = Yahoo(s, tf);
        if (d.Bars.Count < 2) return null;
        var a = d.Bars.OrderBy(x => x[0]).ToList();
        var u = new List<double[]>();
        foreach (var b in a) if (u.Count == 0 || u[u.Count - 1][0] != b[0]) u.Add(b);
        if (combine) { u = Aggregate(u, m); d.Source += " · 30분봉 합산"; }
        if (u.Count < 2) return null;
        if (u.Count > 360) u = u.Skip(u.Count - 360).ToList();
        d.Bars = u;
        d.At = Now();
        if (d.Price <= 0) d.Price = u[u.Count - 1][4];
        return d;
    }
    static string Reuters(string s)
    {
        switch (s)
        {
            case "TSM": case "IONQ": case "ORCL": case "JPM": case "V": case "LLY": case "XOM": case "DIS": case "WMT": case "CCJ": case "VRT": case "NET": case "BRK-B": return s + ".N";
            case "SPY": case "SOXL": case "SOXS": return s + ".P";
        }
        return s + ".O";
    }
    static Data Quote(string m, string s)
    {
        var d = new Data { At = Now() };
        if (m == "co")
        {
            var row = P(Get("https://fapi.binance.com/fapi/v2/ticker/price?symbol=" + s + "USDT"));
            if (S(F(row, "symbol")) == s + "USDT") { d.Stamp = (long)(N(F(row, "time")) / 1000); d.Price = N(F(row, "price")); d.Source = "Binance"; }
        }
        else if (m == "sp")
        {
            var a = A(P(Get("https://api.upbit.com/v1/ticker?markets=KRW-" + s)));
            if (a != null && a.Length > 0) { d.Stamp = (long)(N(F(a[0], "trade_timestamp")) / 1000); d.Price = N(F(a[0], "trade_price")); d.Source = "업비트"; }
        }
        else if (m == "kr" || m == "us")
        {
            string mk = m == "us" ? "worldstock" : "domestic", code = m == "us" ? Reuters(s) : s;
            var rows = A(F(P(Get("https://polling.finance.naver.com/api/realtime/" + mk + "/stock/" + code)), "datas"));
            if (rows != null && rows.Length > 0)
            {
                var t = rows[0];
                if (S(F(t, "itemCode")) == code || S(F(t, "reutersCode")) == code)
                {
                    DateTimeOffset at;
                    if (DateTimeOffset.TryParse(S(F(t, "localTradedAt")), CultureInfo.InvariantCulture, DateTimeStyles.None, out at))
                    {
                        d.Stamp = at.ToUnixTimeSeconds();
                        d.Price = N(F(t, "closePrice"));
                        d.Source = "네이버 증권";
                        d.Status = S(F(t, "marketStatus"));
                        if (N(F(F(t, "stockExchangeType"), "delayTime")) > 0) d.Status = "DELAY";
                    }
                }
            }
        }
        return d.Stamp > 0 && d.Price > 0 ? d : null;
    }
    static byte[] Bars(Dictionary<string, string> q)
    {
        string m = Q(q, "m"), s = Q(q, "s"), tf = Q(q, "tf");
        if (!Valid.IsMatch(m + ":" + s) || !new[] { "1d", "1m", "5m", "30m", "4h", "tick" }.Contains(tf)) return null;
        return Cached("bars:" + m + ":" + s + ":" + tf, tf == "tick" ? 2 : tf == "1d" ? 45 : 8, () =>
        {
            var d = tf == "tick" ? Quote(m, s) : Fetch(m, s, tf);
            return d == null ? null : Json(d.Map());
        });
    }

    // ---------- 금리 ----------
    static List<Dictionary<string, object>> Series(string b, bool korea)
    {
        var result = new List<Dictionary<string, object>>();
        if (string.IsNullOrEmpty(b)) return result;
        if (korea)
        {
            var mm = Regex.Match(b, @"(?m)^\s*var chartObj2_s\s*=\s*(.+)");
            if (!mm.Success) return result;
            b = mm.Groups[1].Value.Replace("/", "-");
        }
        string lastDate = "";
        foreach (Match x in Regex.Matches(b, "(\\d{4}-\\d{2}-\\d{2})\\s*\"?\\s*,\\s*(-?\\d+(?:\\.\\d+)?)"))
        {
            DateTime t;
            double v;
            if (!DateTime.TryParseExact(x.Groups[1].Value, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out t)) continue;
            if (!double.TryParse(x.Groups[2].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out v)) continue;
            if (Math.Abs(v) > 40 || t > DateTime.UtcNow.AddHours(12)) continue;
            if (string.CompareOrdinal(lastDate, x.Groups[1].Value) >= 0) continue;
            lastDate = x.Groups[1].Value;
            result.Add(new Dictionary<string, object> { { "Date", lastDate }, { "Rate", v } });
        }
        return result.Skip(Math.Max(0, result.Count - 125)).ToList();
    }
    static List<Dictionary<string, object>> NyFed()
    {
        var outp = new List<Dictionary<string, object>>();
        var a = A(F(P(Get("https://markets.newyorkfed.org/api/rates/unsecured/effr/last/250.json", 12000)), "refRates"));
        if (a == null) return outp;
        foreach (var x in a.OrderBy(z => S(F(z, "effectiveDate"))))
        {
            double v = N(F(x, "targetRateTo"));
            string d = S(F(x, "effectiveDate"));
            if (v > 0 && v < 40 && d.Length == 10) outp.Add(new Dictionary<string, object> { { "Date", d }, { "Rate", v } });
        }
        return outp.Skip(Math.Max(0, outp.Count - 125)).ToList();
    }
    static List<Dictionary<string, object>> Treasury10()
    {
        var rows = new SortedDictionary<string, double>(StringComparer.Ordinal);
        int y = DateTime.UtcNow.Year;
        foreach (int yr in new[] { y, y - 1 })
        {
            var csv = Get("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/" + yr + "/all?type=daily_treasury_yield_curve&field_tdr_date_value=" + yr + "&page&_format=csv", 15000);
            if (csv == null) continue;
            var lines = csv.Split('\n');
            if (lines.Length < 2) continue;
            var head = lines[0].Split(',').Select(h => h.Trim().Trim('"')).ToList();
            int k = head.IndexOf("10 Yr");
            if (k < 0) continue;
            foreach (var l in lines.Skip(1))
            {
                var c = l.Trim().Split(',');
                DateTime t;
                double v;
                if (c.Length > k && DateTime.TryParseExact(c[0], "MM/dd/yyyy", CultureInfo.InvariantCulture, DateTimeStyles.None, out t) && double.TryParse(c[k], NumberStyles.Float, CultureInfo.InvariantCulture, out v) && v > 0 && v < 40)
                    rows[t.ToString("yyyy-MM-dd")] = v;
            }
            if (rows.Count >= 60) break;
        }
        return rows.Skip(Math.Max(0, rows.Count - 125)).Select(kv => new Dictionary<string, object> { { "Date", kv.Key }, { "Rate", kv.Value } }).ToList();
    }
    static byte[] Macro()
    {
        return Cached("macro", 900, () =>
        {
            var o = new Dictionary<string, object>();
            var list = new[] { new[] { "Fed", "DFEDTARU" }, new[] { "Bok", "BOK" }, new[] { "US10", "DGS10" }, new[] { "KR10", "IRLTLT01KRM156N" } };
            var results = new List<Dictionary<string, object>>[list.Length];
            Parallel(list.Select((x, i) => (Action)(() =>
            {
                string u = x[1] == "BOK" ? "https://www.bok.or.kr/portal/singl/baseRate/progress.do?dataSeCd=01&menuNo=200643" : "https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + x[1];
                results[i] = Series(Get(u, x[1] == "BOK" ? 12000 : 6000), x[1] == "BOK");
            })).ToArray());
            // FRED가 응답하지 않을 때(2026-12 확인) 예비 출처: 정책금리 상단 = 뉴욕 연준, 미국 10년물 = 미국 재무부
            if (results[0] == null || results[0].Count == 0) results[0] = NyFed();
            if (results[2] == null || results[2].Count == 0) results[2] = Treasury10();
            for (int i = 0; i < list.Length; i++) o[list[i][0]] = results[i];
            Put(o, "Checked", Now());
            return Json(o);
        });
    }
    static byte[] Oi(string s)
    {
        if (!Coin.IsMatch(s)) return null;
        return Cached("oi:" + s, 30, () =>
        {
            var a = A(P(Get("https://fapi.binance.com/futures/data/openInterestHist?symbol=" + s + "USDT&period=5m&limit=30")));
            if (a == null || a.Length < 4) return null;
            return Json(a.Select(x => new Dictionary<string, object> { { "Timestamp", (long)N(F(x, "timestamp")) }, { "SumOpenInterest", S(F(x, "sumOpenInterest")) } }).ToList());
        });
    }

    // ---------- 뉴스·공시·재무 ----------
    static List<Dictionary<string, object>> Headlines(string q, bool kr, int days = 14, int max = 8)
    {
        var outp = new List<KeyValuePair<DateTime, Dictionary<string, object>>>();
        string lang = kr ? "&hl=ko&gl=KR&ceid=KR:ko" : "&hl=en-US&gl=US&ceid=US:en";
        var x = Get("https://news.google.com/rss/search?q=" + Uri.EscapeDataString(q + " when:" + days + "d") + lang);
        if (x == null) return new List<Dictionary<string, object>>();
        try
        {
            var doc = new XmlDocument { XmlResolver = null };
            doc.LoadXml(x);
            foreach (XmlNode it in doc.SelectNodes("/rss/channel/item"))
            {
                var tn = it.SelectSingleNode("title"); var pn = it.SelectSingleNode("pubDate"); var ln = it.SelectSingleNode("link");
                if (tn == null || pn == null || ln == null) continue;
                DateTimeOffset t;
                if (!DateTimeOffset.TryParse(pn.InnerText.Replace(" GMT", " +0000"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out t)) continue;
                var age = DateTime.UtcNow - t.UtcDateTime;
                if (age > TimeSpan.FromDays(days + 1) || age < TimeSpan.FromHours(-1)) continue;
                outp.Add(new KeyValuePair<DateTime, Dictionary<string, object>>(t.UtcDateTime, new Dictionary<string, object> { { "Title", tn.InnerText }, { "Date", t.UtcDateTime.AddHours(9).ToString("yyyy-MM-dd") }, { "Link", ln.InnerText } }));
            }
        }
        catch { }
        return outp.OrderByDescending(v => v.Key).Take(max).Select(v => v.Value).ToList();
    }
    static Dictionary<string, object> Story(string title, string date, string link)
    {
        return new Dictionary<string, object> { { "Title", title }, { "Date", date }, { "Link", link } };
    }
    static List<Dictionary<string, object>> Filing(string m, string s)
    {
        var outp = new List<Dictionary<string, object>>();
        if (m == "kr")
        {
            var v = A(P(Get("https://m.stock.naver.com/api/stock/" + s + "/disclosure?page=1&pageSize=5")));
            if (v != null) foreach (var z in v) outp.Add(Story(S(F(z, "title")), S(F(z, "datetime")).Split('T')[0], "https://m.stock.naver.com/domestic/stock/" + s + "/disclosure/" + S(F(z, "disclosureId"))));
        }
        else
        {
            int id;
            if (!Cik.TryGetValue(s, out id) || id == 0) return outp;
            var rec = F(F(P(Get("https://data.sec.gov/submissions/CIK" + id.ToString("D10") + ".json")), "filings"), "recent");
            object[] form = A(F(rec, "form")), acc = A(F(rec, "accessionNumber")), doc = A(F(rec, "primaryDocument")), date = A(F(rec, "filingDate"));
            if (form == null || acc == null || doc == null || date == null) return outp;
            int n = new[] { form.Length, acc.Length, doc.Length, date.Length }.Min();
            for (int i = 0; i < n && outp.Count < 5; i++)
            {
                string f = S(form[i]);
                if (!" 10-K 10-Q 8-K 6-K 20-F 40-F 10-Q/A 8-K/A 10-K/A ".Contains(" " + f + " ")) continue;
                outp.Add(Story("SEC " + f + " · " + s, S(date[i]), "https://www.sec.gov/Archives/edgar/data/" + id + "/" + S(acc[i]).Replace("-", "") + "/" + S(doc[i])));
            }
        }
        return outp;
    }
    static readonly Dictionary<string, string> Etfs = new Dictionary<string, string> {
        {"NQ=F","QQQ"},{"MNQ=F","QQQ"},{"ES=F","SPY"},{"MES=F","SPY"},{"YM=F","DIA"},{"RTY=F","IWM"},{"GC=F","GLD"},{"SI=F","SLV"},{"CL=F","USO"},{"HG=F","CPER"},
        {"BTC","IBIT"},{"ETH","ETHA"},{"SOL","BSOL"},{"XRP","XRPZ"}
    };
    static byte[] Facts(string m, string s)
    {
        if (!Valid.IsMatch(m + ":" + s)) return null;
        return Cached("facts:" + m + ":" + s, 60, () =>
        {
            var o = new Dictionary<string, object>();
            string q = "\"" + s + "\" stock";
            List<string[]> list;
            if (Names.TryGetValue(m, out list) && m != "us") foreach (var x in list) if (x[0] == s) { q = x[1]; break; }
            if (m == "co") q = s + " crypto";
            if (m == "sp") q = q + " 코인";
            if (m == "fu") q = "\"" + q + "\" 선물";
            var jobs = new List<Action>();
            jobs.Add(() => { Put(o, "News", Headlines(q, m == "kr" || m == "fu" || m == "sp")); });
            if (m == "kr" || m == "us")
            {
                string b = m == "kr" ? "https://m.stock.naver.com/api/stock/" + s : "https://api.stock.naver.com/stock/" + Reuters(s);
                string detail = m == "kr" ? "/integration" : "/basic";
                jobs.Add(() => { Put(o, "Reports", Filing(m, s)); });
                jobs.Add(() =>
                {
                    var x = P(Get(b + detail));
                    var metrics = new List<Dictionary<string, object>>();
                    var all = new List<object>();
                    foreach (var key in new[] { "totalInfos", "stockItemTotalInfos" }) { var arr = A(F(x, key)); if (arr != null) all.AddRange(arr); }
                    foreach (var v in all)
                    {
                        string k = S(F(v, "key"));
                        if (new[] { "PER", "EPS", "추정PER", "PBR", "시총", "배당수익률", "거래량" }.Contains(k)) metrics.Add(new Dictionary<string, object> { { "Key", k }, { "Value", S(F(v, "value")) } });
                    }
                    Put(o, "Metrics", metrics);
                });
                jobs.Add(() =>
                {
                    var f = P(Get(b + "/finance/quarter"));
                    if (F(f, "financeInfo") != null) f = F(f, "financeInfo");
                    Put(o, "Unit", m == "kr" ? "금액 억원 · 비율 %" : S(F(f, "unit")));
                    var periods = new List<Dictionary<string, object>>();
                    var titles = A(F(f, "trTitleList")); var rows = A(F(f, "rowList"));
                    if (titles != null && rows != null)
                        foreach (var t in titles)
                        {
                            if (S(F(t, "isConsensus")) != "N") continue;
                            var vals = new Dictionary<string, object>();
                            string key = S(F(t, "key"));
                            foreach (var row in rows) vals[S(F(row, "title"))] = S(F(F(F(row, "columns"), key), "value"));
                            periods.Add(new Dictionary<string, object> { { "Date", S(F(t, "title")) }, { "Values", vals } });
                        }
                    Put(o, "Periods", periods);
                });
            }
            else
            {
                string etf;
                if (Etfs.TryGetValue(s, out etf))
                {
                    Put(o, "Etf", etf);
                    jobs.Add(() =>
                    {
                        var a = Yahoo(etf, "1d").Bars;
                        if (a.Count < 2) return;
                        var b = a[a.Count - 1];
                        Put(o, "EtfPrice", b[4]); Put(o, "EtfVolume", b[5]); Put(o, "EtfPct", (b[4] / a[a.Count - 2][4] - 1) * 100);
                        Put(o, "EtfDate", TimeZoneInfo.ConvertTimeFromUtc(FromUnix((long)b[0]), NY).ToString("yyyy-MM-dd"));
                    });
                }
                if (m == "co")
                {
                    string pre = "https://fapi.binance.com/fapi/v1/";
                    jobs.Add(() => { Put(o, "Turnover", N(F(P(Get(pre + "ticker/24hr?symbol=" + s + "USDT")), "quoteVolume"))); });
                    jobs.Add(() => { Put(o, "Oi", N(F(P(Get(pre + "openInterest?symbol=" + s + "USDT")), "openInterest"))); });
                    jobs.Add(() =>
                    {
                        var t = P(Get(pre + "ticker/bookTicker?symbol=" + s + "USDT"));
                        double bid = N(F(t, "bidPrice")), ask = N(F(t, "askPrice"));
                        if (bid > 0 && ask >= bid) Put(o, "Spread", (ask / bid - 1) * 100);
                    });
                }
                if (m == "sp")
                {
                    jobs.Add(() => { var a = A(P(Get("https://api.upbit.com/v1/ticker?markets=KRW-" + s))); if (a != null && a.Length > 0) Put(o, "Turnover", N(F(a[0], "acc_trade_price_24h"))); });
                    jobs.Add(() =>
                    {
                        var a = A(P(Get("https://api.upbit.com/v1/orderbook?markets=KRW-" + s)));
                        var u = a != null && a.Length > 0 ? A(F(a[0], "orderbook_units")) : null;
                        if (u == null || u.Length == 0) return;
                        double bid = N(F(u[0], "bid_price")), ask = N(F(u[0], "ask_price"));
                        if (bid > 0 && ask >= bid) Put(o, "Spread", (ask / bid - 1) * 100);
                    });
                }
            }
            Parallel(jobs.ToArray());
            Put(o, "At", Now());
            return Json(o);
        });
    }

    // ---------- 새 자료 1: 코인 선물 파생 지표(펀딩·롱숏·미결제·OKX 청산) ----------
    static object Raw(string u) { return P(Get(u)); }
    static byte[] Deriv(string s)
    {
        if (!Coin.IsMatch(s)) return null;
        return Cached("deriv:" + s, 60, () =>
        {
            string sym = s + "USDT", f = "https://fapi.binance.com/";
            var o = new Dictionary<string, object>();
            Parallel(
                () => { Put(o, "Premium", Raw(f + "fapi/v1/premiumIndex?symbol=" + sym)); },
                () => { Put(o, "Funding", Raw(f + "fapi/v1/fundingRate?symbol=" + sym + "&limit=1000")); },
                () => { Put(o, "Lsr", Raw(f + "futures/data/globalLongShortAccountRatio?symbol=" + sym + "&period=1h&limit=48")); },
                () => { Put(o, "Top", Raw(f + "futures/data/topLongShortPositionRatio?symbol=" + sym + "&period=1h&limit=48")); },
                () => { Put(o, "Taker", Raw(f + "futures/data/takerlongshortRatio?symbol=" + sym + "&period=1h&limit=48")); },
                () => { Put(o, "OiH", Raw(f + "futures/data/openInterestHist?symbol=" + sym + "&period=1h&limit=168")); },
                () => { Put(o, "Kl", Raw(f + "fapi/v1/klines?symbol=" + sym + "&interval=1h&limit=168")); },
                () =>
                {
                    var inst = A(F(P(Get("https://www.okx.com/api/v5/public/instruments?instType=SWAP&instId=" + s + "-USDT-SWAP")), "data"));
                    double ct = inst != null && inst.Length > 0 ? N(F(inst[0], "ctVal")) : 0;
                    var data = A(F(P(Get("https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&uly=" + s + "-USDT&state=filled")), "data"));
                    var rows = new List<object>();
                    if (data != null && ct > 0)
                        foreach (var g in data)
                        {
                            var det = A(F(g, "details"));
                            if (det == null) continue;
                            foreach (var z in det) rows.Add(new Dictionary<string, object> { { "ts", (long)N(F(z, "ts")) }, { "side", S(F(z, "posSide")) }, { "oside", S(F(z, "side")) }, { "px", N(F(z, "bkPx")) }, { "usd", N(F(z, "sz")) * ct * N(F(z, "bkPx")) } });
                        }
                    Put(o, "Okx", rows);
                });
            Put(o, "At", Now());
            return Json(o);
        });
    }

    // ---------- 새 자료 2: 미국 현물 코인 ETF(파사이드 순유입 + 야후 거래대금) ----------
    static readonly Dictionary<string, string[]> SpotEtfs = new Dictionary<string, string[]> {
        {"BTC", new[]{"IBIT","FBTC","GBTC","BTC","ARKB","BITB","HODL","BTCO","BRRR","EZBC","BTCW","MSBT"}},
        {"ETH", new[]{"ETHA","FETH","ETHE","ETH","ETHW","ETHV","QETH","EZET","TETH","ETHB","MSSE"}},
        {"SOL", new[]{"BSOL","GSOL","FSOL","VSOL","TSOL","SOEZ","MSOL"}},
        {"XRP", new[]{"XRPZ","GXRP","XRPC","XRP","TOXR","XRPR"}}
    };
    static Dictionary<string, object> Farside(string coin)
    {
        string page = coin == "BTC" ? "bitcoin-etf-flow-all-data" : coin == "ETH" ? "ethereum-etf-flow-all-data" : coin == "SOL" ? "sol" : null;
        if (page == null) return null;
        // 파사이드는 .NET 기본 통신(HttpWebRequest)을 막는다(403). 윈도우 10·11에 들어 있는 curl.exe로 받는다.
        // 동시 받기 줄을 서지 않고 바로 curl.exe로 받는다(느린 PC에서 다른 요청 뒤로 밀려 시간 초과되던 것 고침)
        var html = CurlGet("https://farside.co.uk/" + page + "/") ?? Get("https://farside.co.uk/" + page + "/", 15000);
        if (html == null) return null;
        foreach (Match t in Regex.Matches(html, "<table.*?</table>", RegexOptions.Singleline))
        {
            var rows = Regex.Matches(t.Value, "<tr.*?</tr>", RegexOptions.Singleline).Cast<Match>().Select(r => Regex.Matches(r.Value, "<t[hd][^>]*>(.*?)</t[hd]>", RegexOptions.Singleline).Cast<Match>().Select(c => WebUtility.HtmlDecode(Regex.Replace(c.Groups[1].Value, "<[^>]+>", "")).Trim()).ToList()).ToList();
            var head = rows.FirstOrDefault(r => r.Count > 3 && r.Contains(SpotEtfs[coin][0]));
            if (head == null) continue;
            var outRows = new List<object>();
            foreach (var r in rows)
            {
                DateTime d;
                if (r.Count != head.Count || !DateTime.TryParseExact(r[0], "dd MMM yyyy", CultureInfo.InvariantCulture, DateTimeStyles.None, out d)) continue;
                var vals = r.Skip(1).Select(v => { var z = v.Replace(",", ""); bool neg = z.StartsWith("(") && z.EndsWith(")"); z = z.Trim('(', ')'); double x; return double.TryParse(z, NumberStyles.Float, CultureInfo.InvariantCulture, out x) ? (object)(neg ? -x : x) : null; }).ToList();
                outRows.Add(new Dictionary<string, object> { { "Date", d.ToString("yyyy-MM-dd") }, { "Values", vals } });
            }
            if (outRows.Count == 0) return null;
            if (outRows.Count > 45) outRows = outRows.Skip(outRows.Count - 45).ToList();
            var tickers = head.Skip(1).Select(x => x == "" ? "Total" : x).ToList();
            return new Dictionary<string, object> { { "Tickers", tickers }, { "Rows", outRows }, { "Unit", "US$m" }, { "Source", "https://farside.co.uk/" + page + "/" } };
        }
        return null;
    }
    static byte[] Etf(string s)
    {
        if (!SpotEtfs.ContainsKey(s)) return null;
        return Cached("etf:" + s, 900, () =>
        {
            var o = new Dictionary<string, object>();
            var list = SpotEtfs[s];
            var bars = new Dictionary<string, object>[list.Length];
            var jobs = new List<Action> { () => { Put(o, "Flows", Farside(s)); } };
            for (int i = 0; i < list.Length; i++)
            {
                int k = i;
                jobs.Add(() =>
                {
                    var a = Yahoo(list[k], "1d").Bars;
                    if (a.Count < 5) return;
                    bars[k] = new Dictionary<string, object> { { "T", list[k] }, { "Bars", a.Skip(Math.Max(0, a.Count - 130)).Select(b => new double[] { b[0], b[4], b[5] }).ToList() } };
                });
            }
            Parallel(jobs.ToArray());
            Put(o, "Etfs", bars.Where(x => x != null).ToList());
            Put(o, "At", Now());
            bool noFlows; lock (o) noFlows = !o.ContainsKey("Flows") || o["Flows"] == null;
            if (noFlows || bars.Count(x => x != null) < list.Length / 2) shortCache = 60;
            return Json(o);
        });
    }

    // ---------- 새 자료 3: 주제별 뉴스(보안·해킹·양자·AI 원자재·2027 전망) ----------
    static readonly Dictionary<string, object[]> Topics = new Dictionary<string, object[]> {
        {"coin_hack", new object[]{"crypto (hack OR exploit OR drained OR stolen OR \"withdrawals halted\")", false, 7}},
        {"coin_hack_ko", new object[]{"(가상자산 OR 코인 OR 거래소) (해킹 OR 탈취 OR 출금중단)", true, 7}},
        {"coin_quantum", new object[]{"quantum (bitcoin OR ECDSA OR \"post-quantum\" OR \"Q-Day\" OR \"BIP-360\")", false, 14}},
        {"quantum_ko", new object[]{"양자컴퓨터 (비트코인 OR 암호화폐 OR 양자내성 OR 보안)", true, 14}},
        {"cyber", new object[]{"(cyberattack OR ransomware OR \"zero-day\" OR \"major outage\") (Nasdaq OR CrowdStrike OR \"Palo Alto\" OR CISA OR Microsoft)", false, 7}},
        {"cyber_ko", new object[]{"(사이버공격 OR 랜섬웨어 OR 해킹 OR 보안사고) (나스닥 OR 미국 OR 빅테크)", true, 7}},
        {"quantum_stock", new object[]{"\"quantum computing\" (IonQ OR Rigetti OR \"D-Wave\" OR Google OR IBM OR qubits)", false, 14}},
        {"materials", new object[]{"(copper OR uranium OR \"rare earth\" OR silver OR lithium OR tungsten OR gallium) (AI OR \"data center\" OR grid)", false, 14}},
        {"materials_ko", new object[]{"(구리 OR 우라늄 OR 희토류 OR 은값 OR 리튬 OR 전력기기) (AI OR 데이터센터 OR 전력망)", true, 14}},
        {"outlook_ko", new object[]{"2027 (전망 OR 주도주 OR 유망 섹터) (증시 OR 주식)", true, 30}},
        {"outlook_en", new object[]{"2027 outlook (\"AI capex\" OR \"data center\" OR sector OR semiconductors)", false, 30}}
    };
    static byte[] Topic(string k)
    {
        if (!Topics.ContainsKey(k)) return null;
        return Cached("topic:" + k, 900, () =>
        {
            var t = Topics[k];
            return Json(new Dictionary<string, object> { { "News", Headlines((string)t[0], (bool)t[1], (int)t[2], 10) }, { "At", Now() } });
        });
    }

    // ---------- 새 자료 4: 코인 해킹 기록(DeFiLlama) ----------
    static byte[] Hacks()
    {
        return Cached("hacks", 6 * 3600, () =>
        {
            var a = A(P(Get("https://api.llama.fi/hacks", 20000)));
            if (a == null) return null;
            long now = Now(), year = now - 365 * 86400L;
            var rows = a.Select(x => new { t = (long)N(F(x, "date")), x }).Where(z => z.t > year && z.t <= now + 86400 && N(F(z.x, "amount")) > 0).OrderByDescending(z => z.t).ToList();
            Func<object, Dictionary<string, object>> pack = x =>
            {
                var ch = A(F(x, "chain"));
                return new Dictionary<string, object> {
                    {"Date", FromUnix((long)N(F(x, "date"))).ToString("yyyy-MM-dd")}, {"Name", S(F(x, "name"))}, {"Usd", N(F(x, "amount"))},
                    {"Chain", ch == null ? "" : string.Join(", ", ch.Select(S))}, {"Kind", S(F(x, "classification"))}, {"How", S(F(x, "technique"))},
                    {"Target", S(F(x, "targetType"))}, {"Back", N(F(x, "returnedFunds"))}
                };
            };
            var months = new List<object>();
            var start = new DateTime(DateTime.UtcNow.Year, DateTime.UtcNow.Month, 1, 0, 0, 0, DateTimeKind.Utc);
            for (int i = 11; i >= 0; i--)
            {
                var a0 = start.AddMonths(-i); var a1 = a0.AddMonths(1);
                long t0 = Unix(a0), t1 = Unix(a1);
                var ms = rows.Where(z => z.t >= t0 && z.t < t1).ToList();
                months.Add(new Dictionary<string, object> { { "Month", a0.ToString("yyyy-MM") }, { "Usd", ms.Sum(z => N(F(z.x, "amount"))) }, { "Count", ms.Count } });
            }
            return Json(new Dictionary<string, object> {
                {"Recent", rows.Take(12).Select(z => pack(z.x)).ToList()},
                {"Biggest", rows.OrderByDescending(z => N(F(z.x, "amount"))).Take(8).Select(z => pack(z.x)).ToList()},
                {"Months", months}, {"Sum30", rows.Where(z => z.t > now - 30 * 86400L).Sum(z => N(F(z.x, "amount")))}, {"Count30", rows.Count(z => z.t > now - 30 * 86400L)},
                {"Source", "https://defillama.com/hacks"}, {"At", now}
            });
        });
    }

    // ---------- 새 자료 5: 김치 프리미엄(업비트 KRW ÷ 업비트 USDT ÷ 바이낸스 현물) ----------
    static byte[] Kimp(string s)
    {
        if (!Coin.IsMatch(s)) return null;
        return Cached("kimp:" + s, 10, () =>
        {
            var o = new Dictionary<string, object>();
            Parallel(
                () =>
                {
                    var a = A(P(Get("https://api.upbit.com/v1/ticker?markets=KRW-" + s + ",KRW-USDT")));
                    if (a == null) return;
                    foreach (var x in a) { string mk = S(F(x, "market")); if (mk == "KRW-" + s) Put(o, "Upbit", N(F(x, "trade_price"))); if (mk == "KRW-USDT") Put(o, "Usdt", N(F(x, "trade_price"))); }
                },
                () => { Put(o, "Binance", N(F(P(Get("https://api.binance.com/api/v3/ticker/price?symbol=" + s + "USDT")), "price"))); },
                () => { var d = Yahoo("KRW=X", "1d"); if (d.Bars.Count > 0) Put(o, "UsdKrw", d.Bars[d.Bars.Count - 1][4]); });
            Put(o, "At", Now());
            return Json(o);
        });
    }

    // ---------- 웹 서버 ----------
    static string Q(Dictionary<string, string> q, string k) { string v; return q.TryGetValue(k, out v) ? v : ""; }
    static Dictionary<string, string> ParseQuery(string qs)
    {
        var d = new Dictionary<string, string>();
        foreach (var part in qs.Split('&'))
        {
            if (part.Length == 0) continue;
            int i = part.IndexOf('=');
            string k = Uri.UnescapeDataString((i < 0 ? part : part.Substring(0, i)).Replace('+', ' '));
            string v = i < 0 ? "" : Uri.UnescapeDataString(part.Substring(i + 1).Replace('+', ' '));
            d[k] = v;
        }
        return d;
    }
    static readonly Dictionary<string, string> Types = new Dictionary<string, string> {
        {".html","text/html; charset=utf-8"},{".js","text/javascript; charset=utf-8"},{".css","text/css; charset=utf-8"},{".json","application/json"},{".png","image/png"},{"","text/plain; charset=utf-8"}
    };
    static byte[] Resource(string name)
    {
        using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("web/" + name))
        {
            if (s == null) return null;
            using (var m = new MemoryStream()) { s.CopyTo(m); return m.ToArray(); }
        }
    }
    static void Send(Stream ns, int code, string type, byte[] body, bool gz)
    {
        var h = new StringBuilder();
        h.Append("HTTP/1.1 ").Append(code).Append(code == 200 ? " OK" : code == 404 ? " Not Found" : code == 403 ? " Forbidden" : code == 400 ? " Bad Request" : " Bad Gateway").Append("\r\n");
        h.Append("Content-Type: ").Append(type).Append("\r\n");
        h.Append("Content-Length: ").Append(body.Length).Append("\r\n");
        if (gz) h.Append("Content-Encoding: gzip\r\n");
        h.Append("X-Frame-Options: DENY\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n");
        h.Append("Content-Security-Policy: default-src 'self'; connect-src 'self' wss://fstream.binance.com wss://stream.bybit.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'\r\n");
        h.Append("Connection: close\r\n\r\n");
        var hb = Encoding.ASCII.GetBytes(h.ToString());
        ns.Write(hb, 0, hb.Length);
        ns.Write(body, 0, body.Length);
    }
    static void Handle(TcpClient c)
    {
        using (c)
        {
            try
            {
                c.ReceiveTimeout = 8000; c.SendTimeout = 30000;
                var ns = c.GetStream();
                var buf = new byte[16384];
                int len = 0;
                while (len < buf.Length)
                {
                    int n = ns.Read(buf, len, buf.Length - len);
                    if (n <= 0) break;
                    len += n;
                    if (Encoding.ASCII.GetString(buf, 0, len).Contains("\r\n\r\n")) break;
                }
                var head = Encoding.ASCII.GetString(buf, 0, len);
                int end = head.IndexOf("\r\n\r\n");
                if (end < 0) return;
                var lines = head.Substring(0, end).Split(new[] { "\r\n" }, StringSplitOptions.None);
                var first = lines[0].Split(' ');
                if (first.Length < 3) return;
                var hd = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                foreach (var l in lines.Skip(1)) { int i = l.IndexOf(':'); if (i > 0) hd[l.Substring(0, i).Trim()] = l.Substring(i + 1).Trim(); }
                string method = first[0], target = first[1], hostHdr, origin, site;
                hd.TryGetValue("Host", out hostHdr); hd.TryGetValue("Origin", out origin); hd.TryGetValue("Sec-Fetch-Site", out site);
                int qi = target.IndexOf('?');
                string path = qi < 0 ? target : target.Substring(0, qi);
                var q = ParseQuery(qi < 0 ? "" : target.Substring(qi + 1));
                // DNS 다시 묶기·다른 사이트에서 부르기를 막는다(원본과 같은 규칙)
                if (hostHdr != host || method != "GET" || (!string.IsNullOrEmpty(origin) && origin != "http://" + hostHdr) || (site == "cross-site" && path != "/"))
                { Log("막음 " + method + " " + path + " host=" + hostHdr + " site=" + site); Send(ns, 403, Types[""], Encoding.UTF8.GetBytes("no"), false); return; }
                Interlocked.Exchange(ref last, Now());
                byte[] body = null;
                string type = Types[".json"];
                // 단디 잠금(0.7): 비밀번호를 넣기 전에는 첫 화면 대신 비밀번호 창, 자료는 주지 않는다
                if (path == "/license" || path == "/unlock")
                {
                    var st = path == "/unlock" ? DandiLock.Unlock(Q(q, "c")) : DandiLock.Status();
                    st["Ver"] = Info.Ver;
                    if (path == "/unlock") Log("비밀번호 " + (true.Equals(st["Ok"]) ? "맞음 " + st["State"] : "틀림"));
                    Send(ns, 200, type, Json(st), false);
                    return;
                }
                bool page = path == "/" || path == "/index.html";
                bool open = path == "/ping" || path == "/market" || (!page && path.Contains("."));
                if (!open && !DandiLock.IsOpen())
                {
                    if (page)
                    {
                        if (!pageSeen) { pageSeen = true; Log("첫 화면 요청 받음(비밀번호 창)"); }
                        Send(ns, 200, Types[".html"], Resource("lock.html"), true);
                    }
                    else Send(ns, 403, Types[""], Encoding.UTF8.GetBytes("locked"), false);
                    return;
                }
                try
                {
                switch (path)
                {
                    case "/ping": Send(ns, 200, Types[""], Encoding.UTF8.GetBytes(Ping), false); return;
                    case "/bars": body = Bars(q); break;
                    case "/macro": body = Macro(); break;
                    case "/oi": body = Oi(Q(q, "s")); break;
                    case "/facts": body = Facts(Q(q, "m"), Q(q, "s")); break;
                    case "/deriv": body = Deriv(Q(q, "s")); break;
                    case "/etf": body = Etf(Q(q, "s")); break;
                    case "/topic": body = Topic(Q(q, "k")); break;
                    case "/hacks": body = Hacks(); break;
                    case "/kimp": body = Kimp(Q(q, "s")); break;
                    case "/market": Send(ns, 200, Types[""], Encoding.UTF8.GetBytes(Info.Market), false); return;
                    default:
                        string name = path == "/" ? "index.html" : path.TrimStart('/');
                        if (path == "/" && !pageSeen) { pageSeen = true; Log("첫 화면 요청 받음"); }
                        if (name.Contains("/") || name.Contains("\\") || name.Contains("..")) { Send(ns, 404, Types[""], Encoding.UTF8.GetBytes("not found"), false); return; }
                        var res = Resource(name);
                        if (res == null) { Send(ns, 404, Types[""], Encoding.UTF8.GetBytes("not found"), false); return; }
                        string ext = Path.GetExtension(name).ToLowerInvariant();
                        Send(ns, 200, Types.ContainsKey(ext) ? Types[ext] : Types[""], res, true);
                        return;
                }
                }
                catch (Exception e) { body = null; Log(path + " " + e.GetType().Name + ": " + e.Message); }
                if (body == null) Send(ns, 502, Types[""], Encoding.UTF8.GetBytes("unavailable"), false);
                else Send(ns, 200, type, body, false);
            }
            catch { }
        }
    }

    static readonly object LogLock = new object();
    static void Log(string msg)
    {
        try
        {
            lock (LogLock)
            {
                string f = Path.Combine(Path.GetTempPath(), "dandi-score-" + Info.Market + ".log");
                if (File.Exists(f) && new FileInfo(f).Length > 200000) File.Delete(f);
                File.AppendAllText(f, DateTime.Now.ToString("MM-dd HH:mm:ss ") + msg + Environment.NewLine);
            }
        }
        catch { }
    }

    // ---------- 창 열기 ----------
    static List<string> Browsers()
    {
        var found = new List<string>();
        string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)") ?? @"C:\Program Files (x86)";
        string pf = Environment.GetEnvironmentVariable("ProgramW6432") ?? Environment.GetEnvironmentVariable("ProgramFiles") ?? @"C:\Program Files";
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var known = new Dictionary<string, string[]> {
            { "msedge.exe", new[] { Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"), Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe") } },
            { "chrome.exe", new[] { Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"), Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"), Path.Combine(local, @"Google\Chrome\Application\chrome.exe") } }
        };
        foreach (var exe in new[] { "msedge.exe", "chrome.exe" })
        {
            foreach (var root in new[] { Registry.CurrentUser, Registry.LocalMachine })
            {
                try
                {
                    using (var k = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + exe))
                    {
                        var p = k == null ? null : k.GetValue("") as string;
                        if (!string.IsNullOrEmpty(p)) { p = p.Trim('"'); if (File.Exists(p) && !found.Contains(p)) found.Add(p); }
                    }
                }
                catch { }
            }
            foreach (var p in known[exe]) if (File.Exists(p) && !found.Contains(p)) found.Add(p);
        }
        return found;
    }
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);
    static void Open(string url)
    {
        // 두 번 눌러 켠 이 프로그램이 받은 "앞에 띄울 권리"를 브라우저에 넘긴다(창이 뒤에서 깜빡이기만 하던 것 고침)
        try { AllowSetForegroundWindow(-1); } catch { }
        foreach (var b in Browsers())
        {
            try
            {
                var p = new ProcessStartInfo(b, "--app=\"" + url + "\" --window-size=1440,940 --no-first-run") { UseShellExecute = false };
                Process.Start(p);
                return;
            }
            catch { }
        }
        try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); return; } catch { }
        MessageBox.Show("브라우저를 열지 못했습니다. 크롬이나 엣지에서 아래 주소를 여세요.\n\n" + url, Info.Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    [STAThread]
    static void Main(string[] args)
    {
        bool serveOnly = args.Contains("--serve");
        AppDomain.CurrentDomain.UnhandledException += (o, e) => Log("멈춤 " + e.ExceptionObject);
        // TLS 1.2만 쓴다. 윈도우 11에서 .NET Framework가 TLS 1.3으로 붙으면 멈추는 경우가 있다(가상 윈도우 11 시험 12-27).
        ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;
        ThreadPool.SetMinThreads(64, 64);
        ServicePointManager.DefaultConnectionLimit = 24;
        ServicePointManager.Expect100Continue = false;
        try
        {
            var raw = Resource("list.json");
            var o = P(Encoding.UTF8.GetString(Decompress(raw)));
            foreach (var m in new[] { "kr", "us", "fu", "co", "sp" })
            {
                var a = A(F(o, m));
                if (a == null) continue;
                Names[m] = a.Select(x => A(x)).Where(x => x != null && x.Length >= 2).Select(x => new[] { S(x[0]), S(x[1]) }).ToList();
            }
            var cd = P(Encoding.UTF8.GetString(Decompress(Resource("cik.json")))) as Dictionary<string, object>;
            if (cd != null) foreach (var kv in cd) Cik[kv.Key] = (int)N(kv.Value);
        }
        catch { }

        host = "127.0.0.1:" + Info.Port;
        TcpListener l = null;
        try { l = new TcpListener(IPAddress.Loopback, Info.Port); l.Start(); }
        catch
        {
            l = null;
            try
            {
                var r = (HttpWebRequest)WebRequest.Create("http://" + host + "/ping");
                r.Timeout = 1500;
                using (var res = r.GetResponse()) using (var s = new StreamReader(res.GetResponseStream()))
                    if (s.ReadToEnd() == Ping) { if (!serveOnly) Open("http://" + host + "/#" + Info.Market); return; }
            }
            catch { }
            l = new TcpListener(IPAddress.Loopback, 0); l.Start();
            host = "127.0.0.1:" + ((IPEndPoint)l.LocalEndpoint).Port;
        }
        string url = "http://" + host + "/#" + Info.Market;
        Log("시작 v" + Info.Ver + " " + host + (serveOnly ? " (창 없이)" : ""));
        if (serveOnly)
        {
            try { File.WriteAllText(Path.Combine(Path.GetTempPath(), "dandi-score-" + Info.Market + ".url"), url); } catch { }
        }
        else
        {
            Open(url);
            // 엣지가 막 켜지는 중(PC 켠 직후·엣지를 강제로 끈 직후)이면 창만 뜨고 화면을 요청하지 않는 일이 있다
            // (가상 윈도우 11 시험 12-27). 0.7: 45초 안에 요청이 없으면 한 번 더 연다 — 두 번째는 열렸다.
            new Thread(() =>
            {
                Thread.Sleep(45000);
                if (pageSeen) return;
                Log("45초 동안 첫 화면 요청 없음 → 창을 한 번 더 엶");
                Open(url);
                Thread.Sleep(60000);
                if (!pageSeen) Log("다시 연 뒤에도 첫 화면 요청 없음(창이 하얗다면 F5)");
            }) { IsBackground = true }.Start();
        }
        var watch = new Thread(() =>
        {
            while (true)
            {
                Thread.Sleep(30000);
                // 화면이 한 번도 안 열렸으면 F5로 살릴 수 있게 30분 기다린다
                if (Now() - Interlocked.Read(ref last) > (pageSeen || serveOnly ? 300 : 1800)) { Log((pageSeen || serveOnly ? "5분" : "30분") + " 동안 요청이 없어 끝냄"); Environment.Exit(0); }
            }
        }) { IsBackground = true };
        watch.Start();
        while (true)
        {
            try { var c = l.AcceptTcpClient(); new Thread(() => Handle(c)) { IsBackground = true }.Start(); } catch { Thread.Sleep(50); }
        }
    }
    static byte[] Decompress(byte[] gz)
    {
        using (var i = new GZipStream(new MemoryStream(gz), CompressionMode.Decompress))
        using (var m = new MemoryStream()) { i.CopyTo(m); return m.ToArray(); }
    }
}
