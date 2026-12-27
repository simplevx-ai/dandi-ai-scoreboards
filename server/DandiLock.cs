// 단디 잠금: 넣은 비밀번호에 따라 쓸 수 있는 기간을 정한다 (무료 · 만든이 단디)
// - 무제한 번호와 한 달 번호 두 가지. 번호 자체는 어디에도 적지 않고 계산값(PBKDF2)만 둔다.
// - 한 달 번호는 그 PC(윈도우 사용자)에서 처음 넣은 때부터 한 달. 끝나면 같은 번호로 다시 열리지 않는다.
// - 기록은 그 윈도우 사용자만 풀 수 있게(DPAPI) 두 곳에 둔다: %APPDATA%\Dandi\<제품>.lic, HKCU\Software\Dandi\Licenses
// - PC 시계를 하루 넘게 뒤로 돌리면 한 달 번호는 잠긴다.
// - 공개 코드라서 컴퓨터를 잘 아는 사람은 풀 수 있다. 보통 사용자를 위한 잠금이다.
// 다른 단디 프로그램에 넣을 때: 이 파일을 그대로 넣고 Product만 바꾼다(csc /r:System.Security.dll).
using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32;

static class DandiLock
{
    public static string Product = "dandi-ai-scoreboards";
    const int Iter = 30000;
    // 종류(U 무제한, T 한 달), 소금값, 계산값
    static readonly string[][] Codes = {
        new[] { "U", "RxPFEA2mpJiOPGe6ZvrqkA==", "UXOw18nVsr4noTqJob7hWH3vY9Nq6Vos04MEGjw4bJw=" },
        new[] { "T", "DixELcHQ4W4l/M33T0Qj+w==", "ORoCgogVBEv6miHYUdy1EM6WbSuNPhtM3vcF3dyXCEc=" },
    };
    const string RegKey = @"Software\Dandi\Licenses";
    static readonly DateTime Epoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);
    static readonly object Gate = new object();
    static int fails;
    static DateTime failAt, lastWrite, checkedAt;
    static bool openCached;

    class Rec { public string Kind; public DateTime Act, Seen; }

    static string FilePath
    {
        get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Dandi", Product + ".lic"); }
    }
    static byte[] Entropy() { return Encoding.UTF8.GetBytes("dandi-lock-v1|" + Product); }

    static void Add(List<Rec> list, byte[] blob)
    {
        try
        {
            var s = Encoding.UTF8.GetString(ProtectedData.Unprotect(blob, Entropy(), DataProtectionScope.CurrentUser)).Split('|');
            if (s.Length >= 4 && s[0] == "v1" && (s[1] == "U" || s[1] == "T"))
                list.Add(new Rec { Kind = s[1], Act = new DateTime(long.Parse(s[2]), DateTimeKind.Utc), Seen = new DateTime(long.Parse(s[3]), DateTimeKind.Utc) });
        }
        catch { }
    }
    static Rec Read()
    {
        var list = new List<Rec>();
        try { if (File.Exists(FilePath)) Add(list, File.ReadAllBytes(FilePath)); } catch { }
        try
        {
            using (var k = Registry.CurrentUser.OpenSubKey(RegKey))
            {
                var v = k == null ? null : k.GetValue(Product) as byte[];
                if (v != null) Add(list, v);
            }
        }
        catch { }
        // 무제한이 하나라도 있으면 무제한. 한 달은 가장 이른 시작·가장 늦게 본 때를 쓴다(한쪽만 지워도 늘어나지 않게).
        Rec u = null, t = null;
        foreach (var r in list)
        {
            if (r.Kind == "U") { if (u == null) u = r; }
            else if (t == null) t = new Rec { Kind = "T", Act = r.Act, Seen = r.Seen };
            else { if (r.Act < t.Act) t.Act = r.Act; if (r.Seen > t.Seen) t.Seen = r.Seen; }
        }
        return u ?? t;
    }
    static void Write(Rec r)
    {
        byte[] blob;
        try { blob = ProtectedData.Protect(Encoding.UTF8.GetBytes("v1|" + r.Kind + "|" + r.Act.Ticks + "|" + r.Seen.Ticks), Entropy(), DataProtectionScope.CurrentUser); }
        catch { return; }
        try { Directory.CreateDirectory(Path.GetDirectoryName(FilePath)); File.WriteAllBytes(FilePath, blob); } catch { }
        try { using (var k = Registry.CurrentUser.CreateSubKey(RegKey)) k.SetValue(Product, blob, RegistryValueKind.Binary); } catch { }
    }
    static string Match(string code)
    {
        if (string.IsNullOrEmpty(code) || code.Length > 32) return null;
        var pw = Encoding.UTF8.GetBytes(code);
        foreach (var c in Codes)
        {
            using (var k = new Rfc2898DeriveBytes(pw, Convert.FromBase64String(c[1]), Iter))
                if (Convert.ToBase64String(k.GetBytes(32)) == c[2]) return c[0];
        }
        return null;
    }
    static string Day(DateTime utc)
    {
        var l = utc.ToLocalTime();
        return l.Year + "년 " + l.Month + "월 " + l.Day + "일 " + l.ToString("HH:mm");
    }

    // State: unlimited · trial · locked / Why(locked일 때): none · expired · clock
    public static Dictionary<string, object> Status()
    {
        lock (Gate)
        {
            var o = new Dictionary<string, object>();
            var now = DateTime.UtcNow;
            var r = Read();
            if (r == null) { o["State"] = "locked"; o["Why"] = "none"; o["Text"] = "비밀번호를 넣어 주세요."; }
            else if (r.Kind == "U") { o["State"] = "unlimited"; o["Text"] = "사용 기간: 무제한"; }
            else
            {
                var until = r.Act.AddMonths(1);
                o["Until"] = (long)(until - Epoch).TotalMilliseconds;
                if (now < r.Seen.AddDays(-1))
                { o["State"] = "locked"; o["Why"] = "clock"; o["Text"] = "PC 시계가 예전 날짜로 돌아가 있습니다. 시계를 맞춘 뒤 다시 켜 주세요."; }
                else if (now >= until)
                { o["State"] = "locked"; o["Why"] = "expired"; o["Text"] = "한 달 사용 기간이 끝났습니다(" + Day(until) + "까지). 계속 쓰려면 다른 비밀번호를 넣어 주세요."; }
                else
                {
                    int left = (int)Math.Ceiling((until - now).TotalDays);
                    o["State"] = "trial"; o["Left"] = left;
                    o["Text"] = "사용 기간: " + Day(until) + "까지 (" + left + "일 남음)";
                    if (now > r.Seen && (now - lastWrite).TotalHours >= 1) { r.Seen = now; Write(r); lastWrite = now; }
                }
            }
            openCached = (string)o["State"] != "locked";
            checkedAt = now;
            return o;
        }
    }

    // 요청마다 기록을 읽지 않게 1분 동안 기억한다
    public static bool IsOpen()
    {
        lock (Gate)
        {
            if ((DateTime.UtcNow - checkedAt).TotalSeconds < 60) return openCached;
        }
        Status();
        lock (Gate) return openCached;
    }

    public static Dictionary<string, object> Unlock(string code)
    {
        lock (Gate)
        {
            var now = DateTime.UtcNow;
            if (fails >= 5 && (now - failAt).TotalSeconds < 30)
                return new Dictionary<string, object> { { "Ok", false }, { "Text", "여러 번 틀렸습니다. 30초 뒤에 다시 넣어 주세요." } };
            string kind = Match((code ?? "").Trim());
            if (kind == null)
            {
                fails++; failAt = now;
                return new Dictionary<string, object> { { "Ok", false }, { "Text", "비밀번호가 맞지 않습니다." } };
            }
            fails = 0;
            var r = Read();
            if (kind == "U")
            {
                if (r == null || r.Kind != "U") Write(new Rec { Kind = "U", Act = now, Seen = now });
            }
            else if (r == null) Write(new Rec { Kind = "T", Act = now, Seen = now });
            else if (r.Kind == "T" && now >= r.Act.AddMonths(1))
                return new Dictionary<string, object> { { "Ok", false }, { "Text", "이 비밀번호로 쓸 수 있는 한 달이 이미 끝났습니다. 다른 비밀번호가 필요합니다." } };
            var s = Status();
            bool ok = (string)s["State"] != "locked";
            s["Ok"] = ok;
            if (ok && kind == "T" && r != null && r.Kind == "U") s["Text"] = "이미 무제한으로 열려 있습니다.";
            return s;
        }
    }
}
