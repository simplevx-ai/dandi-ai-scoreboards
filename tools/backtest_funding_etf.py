# 실행: python -X utf8 tools/backtest_funding_etf.py  (파사이드 전체 자료는 브라우저 머리말이 필요해 curl로 받은 all.html을 같은 폴더에 두고 t=open('all.html').read() 로 바꿔 돌림)
# 펀딩비 극단·ETF 자금 흐름이 5일 뒤 가격과 관계가 있는지 간단 시험
import json, urllib.request, datetime as D, re, statistics as S, html
UA={'User-Agent':'Mozilla/5.0'}
def get(u): return urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=30).read().decode()
def ts(y,m,d): return int(D.datetime(y,m,d,tzinfo=D.timezone.utc).timestamp()*1000)
def klines(sym):
    out={};t=ts(2019,10,1)
    while True:
        a=json.loads(get(f'https://fapi.binance.com/fapi/v1/klines?symbol={sym}&interval=1d&limit=1500&startTime={t}'))
        if not a: break
        for r in a: out[D.datetime.fromtimestamp(r[0]/1000,D.timezone.utc).date()]=float(r[4])
        if len(a)<1500: break
        t=a[-1][0]+1
    return out
def funding(sym):
    out={};t=ts(2019,10,1)
    while True:
        a=json.loads(get(f'https://fapi.binance.com/fapi/v1/fundingRate?symbol={sym}&limit=1000&startTime={t}'))
        if not a: break
        for r in a:
            d=D.datetime.fromtimestamp(r['fundingTime']/1000,D.timezone.utc).date(); out.setdefault(d,[]).append(float(r['fundingRate']))
        if len(a)<1000: break
        t=a[-1]['fundingTime']+1
    return {d:sum(v) for d,v in out.items()}
def stats(xs): return (len(xs), S.mean(xs)*100 if xs else 0, (sum(x>0 for x in xs)/len(xs)*100) if xs else 0)
def show(name,rows):
    print(name)
    for lab,xs in rows: n,mu,w=stats(xs); print(f'   {lab:<28} n={n:<5} 5일 뒤 평균 {mu:+.2f}%  오른 비율 {w:.0f}%')
H=5
for sym in ['BTCUSDT','ETHUSDT','SOLUSDT']:
    k=klines(sym); f=funding(sym); days=sorted(d for d in k if d in f)
    res={'all':[], 'hi':[], 'lo':[]}; split={}
    for i,d in enumerate(days):
        if i<90 or i+H>=len(days): continue
        past=[f[x] for x in days[i-90:i]]; cur=f[d]
        pr=sum(p<cur for p in past)/len(past)
        fwd=k[days[i+H]]/k[d]-1
        res['all'].append(fwd)
        key='hi' if pr>=.9 else 'lo' if pr<=.1 else None
        if key:
            res[key].append(fwd); half='앞' if d<D.date(2023,6,1) else '뒤'; split.setdefault((key,half),[]).append(fwd)
    show(f'{sym} 펀딩비(하루 합) 90일 순위', [('전체 날',res['all']),('펀딩 상위 10% (롱 몰림)',res['hi']),('펀딩 하위 10% (숏 몰림)',res['lo'])]+[(f'{a} 기간 {"상위" if b=="hi" else "하위"}',v) for (b,a),v in sorted(split.items())])
# ETF 순유입 (Farside BTC)
t=get('https://farside.co.uk/btc/')
rows={}
for tr in re.findall(r'<tr.*?</tr>',t,re.S):
    c=[html.unescape(re.sub('<[^>]+>','',x)).strip() for x in re.findall(r'<t[hd][^>]*>(.*?)</t[hd]>',tr,re.S)]
    if not c: continue
    try: d=D.datetime.strptime(c[0],'%d %b %Y').date()
    except: continue
    v=c[-1].replace(',','')
    neg=v.startswith('(');v=v.strip('()')
    try: rows[d]=(-1 if neg else 1)*float(v)
    except: pass
k=klines('BTCUSDT'); ds=sorted(d for d in rows if d in k)
print('Farside BTC 일수',len(ds),ds[0] if ds else '',ds[-1] if ds else '')
a=[];pos=[];neg=[];big=[];small=[]
for i,d in enumerate(ds):
    if i<20: continue
    j=[x for x in sorted(k) if x>d]
    if len(j)<H: continue
    fwd=k[j[H-1]]/k[d]-1; s5=sum(rows[x] for x in ds[i-4:i+1]); a.append(fwd)
    (pos if s5>0 else neg).append(fwd)
    s20=[sum(rows[x] for x in ds[m-4:m+1]) for m in range(i-19,i+1)]
    z=(s5-S.mean(s20))/(S.pstdev(s20) or 1)
    if z>=1: big.append(fwd)
    if z<=-1: small.append(fwd)
show('BTC 현물 ETF 5일 순유입', [('전체',a),('5일 합 순유입 +',pos),('5일 합 순유출 -',neg),('5일 합이 평소보다 크게 + (z≥1)',big),('5일 합이 평소보다 크게 - (z≤-1)',small)])
