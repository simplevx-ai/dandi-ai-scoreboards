# 단디 AI 점수판 exe 5개 만들기 (무료 · 만든이 단디)
# 쓰는 법:  python -X utf8 tools/build.py            → 제작물\설치파일\단디AI점수판\ 에 exe 5개
#           python -X utf8 tools/build.py --seed     → 먼저 현물코인 내장 일봉(web/sp.json)을 업비트에서 새로 받음
# 윈도우에 기본으로 있는 C# 컴파일러(.NET Framework 4, csc.exe)를 쓴다. 화면 파일(web/*)은 gzip으로 줄여 exe 안에 넣는다.
import calendar, gzip, json, os, shutil, subprocess, sys, tempfile, time, urllib.request

VER = '0.7.0'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, 'web')
CSC = r'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
OUT = os.path.join(os.path.dirname(os.path.dirname(ROOT)), '제작물', '설치파일', '단디AI점수판')
# 시장 코드, 포트, 파일 이름, 아이콘 글자
MARKETS = [
    ('co', 48493, '단디AI_코인선물', '코인선물'),
    ('fu', 48494, '단디AI_나스닥선물', '나스닥'),
    ('kr', 48491, '단디AI_한국주식', '한국주식'),
    ('us', 48492, '단디AI_미국주식', '미국주식'),
    ('sp', 48495, '단디AI_현물코인', '현물코인'),
]
TITLE = {'co': '코인선물', 'fu': '나스닥지수선물', 'kr': '한국주식', 'us': '미국주식', 'sp': '현물코인'}


def seed_sp():
    names = json.load(open(os.path.join(WEB, 'list.json'), encoding='utf-8'))['sp']
    out = {}
    for s, _ in names:
        u = 'https://api.upbit.com/v1/candles/days?market=KRW-%s&count=200' % s
        a = json.loads(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=20).read())
        bars = []
        for b in reversed(a):
            t = calendar.timegm(time.strptime(b['candle_date_time_utc'], '%Y-%m-%dT%H:%M:%S'))
            bars.append([t, b['opening_price'], b['high_price'], b['low_price'], b['trade_price'], round(b['candle_acc_trade_volume'], 4)])
        if len(bars) >= 120:
            out[s] = {'Bars': bars, 'Source': '업비트 KRW 현물', 'At': int(time.time()), 'Stamp': 0, 'Price': bars[-1][4], 'Status': ''}
        time.sleep(0.15)
    json.dump(out, open(os.path.join(WEB, 'sp.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('sp.json', len(out), '종목')


def trim_fu():
    p = os.path.join(WEB, 'fu.json')
    want = {s for s, _ in json.load(open(os.path.join(WEB, 'list.json'), encoding='utf-8'))['fu']}
    d = json.load(open(p, encoding='utf-8'))
    if set(d) - want:
        json.dump({k: v for k, v in d.items() if k in want}, open(p, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))


def main():
    if '--seed' in sys.argv or not os.path.exists(os.path.join(WEB, 'sp.json')):
        seed_sp()
    trim_fu()
    os.makedirs(OUT, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='dandiscore_')
    try:
        res = []
        files = sorted(os.listdir(WEB)) + ['cik.json']
        for f in files:
            src = os.path.join(ROOT, 'server', f) if f == 'cik.json' else os.path.join(WEB, f)
            gz = os.path.join(tmp, f + '.gz')
            with open(src, 'rb') as i, gzip.open(gz, 'wb', 9) as o:
                o.write(i.read())
            res.append('/resource:%s,web/%s' % (gz, f))
        for code, port, name, label in MARKETS:
            icodir = os.path.join(tmp, 'icon_' + code)
            subprocess.check_call(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
                                   os.path.join(ROOT, 'tools', '아이콘만들기.ps1'), '-Market', code, '-Label', label, '-Out', icodir],
                                  stdout=subprocess.DEVNULL)
            vcs = os.path.join(tmp, 'Version_%s.cs' % code)
            title = '단디 AI 점수판 · ' + TITLE[code]
            open(vcs, 'w', encoding='utf-8').write(
                'using System.Reflection;\n'
                '[assembly: AssemblyTitle("%s")]\n[assembly: AssemblyProduct("단디 AI 점수판")]\n'
                '[assembly: AssemblyCompany("단디")]\n[assembly: AssemblyCopyright("무료 · 만든이 단디")]\n'
                '[assembly: AssemblyDescription("%s v%s · 공부용 · 매수·매도 권유 아님")]\n'
                '[assembly: AssemblyVersion("%s")]\n[assembly: AssemblyFileVersion("%s")]\n'
                'static class Info { public const string Market = "%s"; public const int Port = %d; public const string Title = "%s"; public const string Ver = "%s"; }\n'
                % (title, title, VER, VER, VER, code, port, title, VER))
            exe = os.path.join(OUT, '%s_v%s.exe' % (name, VER))
            built = os.path.join(tmp, code + '.exe')
            subprocess.check_call([CSC, '/nologo', '/target:winexe', '/codepage:65001', '/optimize+', '/platform:anycpu',
                                   '/win32icon:' + os.path.join(icodir, 'app.ico'),
                                   '/r:System.Web.Extensions.dll', '/r:System.Windows.Forms.dll', '/r:System.Security.dll', '/r:System.Xml.dll', '/r:System.Core.dll',
                                   '/out:' + built, os.path.join(ROOT, 'server', 'DandiScore.cs'), os.path.join(ROOT, 'server', 'DandiLock.cs'), vcs] + res)
            shutil.copyfile(built, exe)
            shutil.copyfile(os.path.join(icodir, 'icon-256.png'), os.path.join(tmp, 'icon-%s.png' % code))
            print('만듦', os.path.basename(exe), os.path.getsize(exe), '바이트')
        prev = os.path.join(ROOT, 'tools', 'icons')
        os.makedirs(prev, exist_ok=True)
        for code, *_ in MARKETS:
            shutil.copyfile(os.path.join(tmp, 'icon-%s.png' % code), os.path.join(prev, 'icon-%s.png' % code))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    main()
