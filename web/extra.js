'use strict';
// 단디 AI 점수판 0.6~0.7 추가 화면 (무료 · 만든이 단디)
// 코인: 청산 예상 자리(추정)·실제 청산 3곳·펀딩/롱숏/미결제·미국 현물 ETF 자금과 거래대금·김치 프리미엄
// 나스닥 선물·코인: 보안·해킹·양자 점검   /   한국·미국 주식: AI 원자재와 2027 거래대금 후보 섹터
// 과거 자료 시험에서 방향을 꾸준히 맞히지 못한 지표는 점수에 넣지 않고 '위험 단서'로만 쓴다(tools/검증결과.md).
const XS={deriv:null,derivFor:'',etf:null,etfFor:'',etfStat:null,kimp:null,kimpFor:'',hacks:null,basket:null,live:[],liveFor:'',liveState:{},socks:[],timers:[]};
const coinMarket=m==='co'||m==='sp';
const esc=x=>String(x??'').replace(/[<>&"']/g,c=>'&#'+c.charCodeAt(0)+';');
function xlink(t,u){try{const v=new URL(u);if(v.protocol==='https:')return '<a target="_blank" rel="noreferrer" href="'+esc(v.href)+'">'+esc(t)+'</a>'}catch{}return esc(t)}
const sgn=(n,d=1)=>n==null||!Number.isFinite(n)?'—':(n>0?'+':'')+n.toFixed(d);
const pc=(n,d=1)=>n==null||!Number.isFinite(n)?'—':'<span class="'+color(n)+'">'+sgn(n,d)+'%</span>';
const usdKo=n=>!(n>0)?'0달러':n>=1e8?(n/1e8).toLocaleString('ko-KR',{maximumFractionDigits:n>=1e10?0:1})+'억 달러':n>=1e4?Math.round(n/1e4).toLocaleString('ko-KR')+'만 달러':Math.round(n)+'달러';
const wonKo=n=>!(n>0)?'—':n>=1e12?(n/1e12).toFixed(1)+'조 원':Math.round(n/1e8).toLocaleString('ko-KR')+'억 원';
async function xget(path,ms=26000){const r=await fetch(path,{signal:AbortSignal.timeout(ms)});if(!r.ok)throw Error('HTTP '+r.status);return r.json()}
// 느린 PC·인터넷에서 큰 자료가 시간 안에 못 오거나 일부가 비어 오면, 서버가 그사이 받아 둔 것을 15초·30초 뒤 다시 가져온다(최대 3번)
async function xget2(path,ms,ok){
 let last,err;
 for(const gap of[0,15000,30000]){
  if(gap)await new Promise(r=>setTimeout(r,gap));
  try{last=await xget(path,ms);err=null;if(!ok||ok(last))return last}catch(e){err=e}
 }
 if(last)return last;throw err
}
const dayBars=(mk,s)=>xget('/bars?'+new URLSearchParams({m:mk,s,tf:'1d'})).then(d=>d.Bars);
async function pool(items,fn,n=4){
 const out=new Array(items.length);let i=0;
 await Promise.all(Array.from({length:n},async()=>{while(i<items.length){const k=i++;try{out[k]=await fn(items[k])}catch{out[k]=null}await new Promise(r=>setTimeout(r,120))}}));
 return out
}
const every=(f,ms)=>XS.timers.push(setInterval(()=>{if(auto&&!document.hidden)f()},ms));

// ---------- 과거 자료 시험 결과(2026-12-27, tools/검증결과.md) ----------
const TEST_FUNDING='과거 자료 시험(바이낸스 2019~2026, 5일 뒤 종가): 펀딩비가 90일 중 상위 10%일 때 BTC는 최근 기간 평균 +0.04%·오른 비율 50%, ETH는 −0.33%·47%, SOL은 +3.95%·62%로 코인마다 달랐습니다. 하위 10%도 같았습니다. 그래서 방향 점수에는 넣지 않고 "쏠림" 단서로만 씁니다.';
const TEST_ETF='과거 자료 시험(비트코인 현물 ETF 2024-01~2026-12, 파사이드 순유입): 5일 합이 순유입일 때 5일 뒤 평균 +0.61%(오른 비율 53%), 순유출일 때 −0.50%(48%)였습니다. 차이가 작고 2025년 6월 뒤로는 둘 다 마이너스여서 점수에는 넣지 않았습니다.';

// ---------- 1. 코인: 파생 지표와 청산 예상 자리 ----------
const LEV=[[5,.1],[10,.25],[20,.25],[25,.15],[50,.15],[100,.1]],MMR=.005;
function liqMap(oi,kl){
 if(oi.length<30||kl.length<30)return null;
 const byT=new Map(kl.map(k=>[k.t,k]));
 let cl=[];
 for(let i=1;i<oi.length;i++){
  const k=byT.get(oi[i].t-3600000)||byT.get(oi[i].t);if(!k)continue;
  cl=cl.filter(c=>c.long?k.l>c.px:k.h<c.px); // 이 봉이 지나간 자리는 이미 청산된 것으로 본다
  const d=oi[i].v-oi[i-1].v;
  if(d>0)for(const [L,w] of LEV){cl.push({px:k.c*(1-1/L+MMR),usd:d/2*w,long:true});cl.push({px:k.c*(1+1/L-MMR),usd:d/2*w,long:false})}
  else if(d<0&&oi[i-1].v>0){const f=oi[i].v/oi[i-1].v;for(const c of cl)c.usd*=f}
 }
 const p=kl.at(-1).c,step=p*.005,b=new Map();
 for(const c of cl){if(Math.abs(c.px/p-1)>.2)continue;const key=(c.long?'L':'S')+Math.round(c.px/step);const z=b.get(key)||{px:Math.round(c.px/step)*step,usd:0,long:c.long};z.usd+=c.usd;b.set(key,z)}
 const list=[...b.values()];
 return {p,shorts:list.filter(z=>!z.long&&z.px>p).sort((a,b)=>b.usd-a.usd),longs:list.filter(z=>z.long&&z.px<p).sort((a,b)=>b.usd-a.usd)}
}
function derivCalc(d){
 const o={},pr=d.Premium||{};
 o.rate=+pr.lastFundingRate;o.mark=+pr.markPrice;o.index=+pr.indexPrice;o.next=+pr.nextFundingTime;
 const fh=(d.Funding||[]).map(x=>({t:+x.fundingTime,r:+x.fundingRate})).filter(x=>Number.isFinite(x.r)).sort((a,b)=>a.t-b.t);
 if(fh.length>10&&Number.isFinite(o.rate)){
  const gap=Math.round((fh.at(-1).t-fh.at(-2).t)/3600000)||8;o.perDay=24/gap;
  const past=fh.slice(-Math.round(o.perDay*90)).map(x=>x.r);o.pct=past.filter(x=>x<o.rate).length/past.length;o.days=Math.round((fh.at(-1).t-fh.at(-past.length).t)/864e5);
  o.year=o.rate*o.perDay*365*100;o.avg7=mean(fh.slice(-Math.round(o.perDay*7)).map(x=>x.r))
 }
 const last=(a,k)=>a.length?+a.at(-1)[k]:null,ago=(a,k)=>a.length>24?+a.at(-25)[k]:null;
 const ls=d.Lsr||[],tp=d.Top||[];o.ls=last(ls,'longShortRatio');o.lsLong=last(ls,'longAccount');o.ls24=ago(ls,'longShortRatio');o.top=last(tp,'longShortRatio');o.top24=ago(tp,'longShortRatio');
 const tk=(d.Taker||[]).slice(-24);if(tk.length){const b=tk.reduce((n,x)=>n+ +x.buyVol,0),s=tk.reduce((n,x)=>n+ +x.sellVol,0);o.taker=s>0?b/s:null}
 const oi=(d.OiH||[]).map(x=>({t:+x.timestamp,v:+x.sumOpenInterestValue})).filter(x=>x.v>0).sort((a,b)=>a.t-b.t);
 const kl=(d.Kl||[]).map(k=>({t:+k[0],o:+k[1],h:+k[2],l:+k[3],c:+k[4]})).sort((a,b)=>a.t-b.t);
 if(oi.length>25){o.oiNow=oi.at(-1).v;o.oi24=(oi.at(-1).v/oi.at(-25).v-1)*100;o.oi7=(oi.at(-1).v/oi[0].v-1)*100}
 if(kl.length>25){o.px24=(kl.at(-1).c/kl.at(-25).c-1)*100;o.px7=(kl.at(-1).c/kl[0].o-1)*100}
 o.map=liqMap(oi,kl);o.okx=d.Okx||[];o.at=d.At;return o
}
function oiRead(px,oi){
 if(px==null||oi==null)return '자료 부족';
 if(Math.abs(oi)<1)return '미결제약정 변화가 작음';
 return px>0&&oi>0?'가격↑ 미결제↑ · 새 롱이 들어오며 오름(추격 쏠림 주의)':px>0?'가격↑ 미결제↓ · 숏이 정리되며 오름(숏 청산 반등)':oi>0?'가격↓ 미결제↑ · 새 숏이 들어오며 내림':'가격↓ 미결제↓ · 롱이 정리되며 내림(롱 청산)'
}
function nearLiq(D){
 const z=D?.map;if(!z)return null;
 const near=[z.shorts[0],z.longs[0]].filter(Boolean).filter(c=>Math.abs(c.px/z.p-1)<=.02);
 return near.length?near:null
}
function mapHTML(z){
 if(!z||(!z.shorts.length&&!z.longs.length))return '<p>청산 예상 자리를 계산할 자료가 부족합니다.</p>';
 const top=z.shorts.slice(0,6).concat(z.longs.slice(0,6)),max=Math.max(...top.map(c=>c.usd))||1;
 const row=c=>'<span>'+comma(c.px)+'</span><div class="bar '+(c.long?'l':'s')+'" style="width:'+Math.max(2,c.usd/max*100).toFixed(1)+'%"></div><span>'+usdKo(c.usd)+' <small>'+sgn((c.px/z.p-1)*100)+'%</small></span>';
 return '<div class="lmap">'+z.shorts.slice(0,6).sort((a,b)=>b.px-a.px).map(row).join('')+'<div class="now">지금 '+comma(z.p)+' · 위 빨강 = 오르면 숏이 청산될 자리 · 아래 파랑 = 내리면 롱이 청산될 자리</div>'+z.longs.slice(0,6).sort((a,b)=>b.px-a.px).map(row).join('')+'</div>'
}
function renderDeriv(){
 const D=XS.deriv,box=$('derivBody');
 if(!D){box.innerHTML='<p>바이낸스 USDT 무기한 선물 자료를 받지 못했습니다'+(m==='sp'?'(이 코인은 선물이 없을 수 있습니다)':'')+'.</p>';return}
 const basis=D.mark>0&&D.index>0?(D.mark/D.index-1)*100:null,hot=D.pct>=.95||D.pct<=.05;
 box.innerHTML='<div class="xgrid">'+
 '<div class="'+(hot?'warn':'')+'">펀딩비 지금<strong>'+(Number.isFinite(D.rate)?(D.rate*100).toFixed(4)+'%':'—')+'</strong>'+(D.pct!=null?D.days+'일 중 '+Math.round(D.pct*100)+'% 위치 · 1년 환산 '+sgn(D.year)+'%':'기록 부족')+'</div>'+
 '<div>미결제약정<strong>'+(D.oiNow?usdKo(D.oiNow):'—')+'</strong>24시간 '+pc(D.oi24)+' · 7일 '+pc(D.oi7)+'</div>'+
 '<div>가격과 미결제(24시간)<strong style="font-size:13px">'+oiRead(D.px24,D.oi24)+'</strong>가격 '+pc(D.px24)+'</div>'+
 '<div>계정 롱/숏 비율<strong>'+(D.ls?D.ls.toFixed(2):'—')+'</strong>롱 계정 '+(D.lsLong?Math.round(D.lsLong*100)+'%':'—')+' · 하루 전 '+(D.ls24?D.ls24.toFixed(2):'—')+'</div>'+
 '<div>상위 트레이더 포지션 비율<strong>'+(D.top?D.top.toFixed(2):'—')+'</strong>하루 전 '+(D.top24?D.top24.toFixed(2):'—')+'</div>'+
 '<div>시장가 매수/매도(24시간)<strong>'+(D.taker?D.taker.toFixed(2):'—')+'</strong>1보다 크면 시장가 매수가 많음</div>'+
 '<div>선물−현물 지수 차이<strong>'+(basis==null?'—':sgn(basis,3)+'%')+'</strong>마크 가격 ÷ 지수 가격</div></div>'+
 '<h3>청산이 몰려 있을 자리 (추정 지도)</h3>'+mapHTML(D.map)+
 '<p class="note">최근 7일 동안 1시간마다 늘어난 미결제약정을 그 시간 종가에 들어온 것으로 보고, 레버리지 5·10·20·25·50·100배를 10·25·25·15·15·10% 섞어 롱·숏 반반으로 나눈 추정입니다. 유지증거금 0.5%를 썼고, 그 뒤 가격이 지나간 자리는 지웠습니다. 실제 거래소 주문 위치가 아닙니다.</p>'+
 '<details><summary>이 지표들을 점수에 넣지 않은 이유</summary><p>'+TEST_FUNDING+'</p></details>';
 renderPlan()
}
async function loadDeriv(s){
 const id=s;
 try{const d=await xget2('/deriv?s='+encodeURIComponent(s),40000,d=>d&&d.Premium&&d.OiH);if(current!==id)return;XS.deriv=derivCalc(d);XS.derivFor=s;const st=+(d.Premium&&d.Premium.time);XS.skew=st&&Math.abs(st-Date.now())>60000?st-Date.now():0}catch{if(current!==id)return;XS.deriv=null;XS.derivFor=s}
 renderDeriv();renderLive()
}

// ---------- 2. 코인: 실제 청산(바이낸스·바이비트 실시간, OKX 최근 묶음) ----------
function stopLive(){for(const w of XS.socks){try{w.onclose=null;w.onmessage=null;w.close()}catch{}}XS.socks=[];clearInterval(XS.ping)}
function startLive(s){
 if(XS.liveFor===s&&XS.socks.length)return;
 stopLive();XS.liveFor=s;XS.live=[];XS.liveState={binance:'연결 중',bybit:'연결 중'};XS.since=Date.now();
 if(!auto){XS.liveState={binance:'갱신 정지',bybit:'갱신 정지'};return}
 const open=(name,url,onopen,onmsg)=>{try{const w=new WebSocket(url);XS.socks.push(w);w.onopen=()=>{XS.liveState[name]='수신 대기';onopen&&onopen(w)};w.onmessage=e=>{let j;try{j=JSON.parse(e.data)}catch{return}if(onmsg(j))XS.liveState[name]='수신 중'};w.onclose=()=>{XS.liveState[name]='연결 끊김'}}catch{XS.liveState[name]='연결 실패'}};
 open('binance','wss://fstream.binance.com/market/ws/'+s.toLowerCase()+'usdt@forceOrder',null,j=>{const o=j?.o;if(!o||o.s!==s+'USDT')return false;const usd=+o.z*+o.ap;if(!(usd>0))return false;XS.live.push({ex:'binance',ts:+o.T,long:o.S==='SELL',usd});return true});
 open('bybit','wss://stream.bybit.com/v5/public/linear',w=>{w.send(JSON.stringify({op:'subscribe',args:['allLiquidation.'+s+'USDT']}));XS.ping=setInterval(()=>{try{w.send('{"op":"ping"}')}catch{}},20000)},j=>{if(!Array.isArray(j?.data))return false;let ok=false;for(const x of j.data){if(x.s!==s+'USDT')continue;const usd=+x.v*+x.p;if(usd>0){XS.live.push({ex:'bybit',ts:+x.T,long:x.S==='Buy',usd});ok=true}}return ok})
}
function renderLive(){
 if(!coinMarket||!$('liqLive'))return;
 const now=Date.now()+(XS.skew||0);XS.live=XS.live.filter(x=>x.ts>now-3600000); // PC 시계가 틀려도 거래소 시각 기준으로 셈
 const okx=(XS.deriv&&XS.derivFor===current?XS.deriv.okx:[]).map(x=>({ex:'okx',ts:x.ts,long:x.side==='long'||(x.side!=='short'&&x.oside==='sell'),usd:x.usd}));
 const all=XS.live.concat(okx),sum=(ex,long,ms)=>all.filter(x=>(!ex||x.ex===ex)&&x.long===long&&x.ts>now-ms).reduce((n,x)=>n+x.usd,0);
 const span=okx.length?Math.round((now-Math.min(...okx.map(x=>x.ts)))/60000):0;
 const rows=[['바이낸스','binance',XS.liveState.binance],['바이비트','bybit',XS.liveState.bybit],['OKX','okx',okx.length?'최근 '+okx.length+'건 · 약 '+span+'분':'자료 없음']];
 const L60=sum(null,true,3600000),S60=sum(null,false,3600000);
 $('liqLive').innerHTML='<h3>실제 강제청산 · 거래소 3곳</h3><div class="scroll"><table><tr><th>거래소</th><th>5분 롱 청산</th><th>5분 숏 청산</th><th>60분 롱</th><th>60분 숏</th><th>상태</th></tr>'+
 rows.map(([n,k,st])=>'<tr><th>'+n+'</th><td>'+usdKo(sum(k,true,300000))+'</td><td>'+usdKo(sum(k,false,300000))+'</td><td>'+usdKo(sum(k,true,3600000))+'</td><td>'+usdKo(sum(k,false,3600000))+'</td><td>'+esc(st)+'</td></tr>').join('')+
 '<tr><th>합계</th><td>'+usdKo(sum(null,true,300000))+'</td><td>'+usdKo(sum(null,false,300000))+'</td><td><b>'+usdKo(L60)+'</b></td><td><b>'+usdKo(S60)+'</b></td><td>'+(L60+S60>0?(L60>S60*1.5?'롱이 더 많이 정리됨':S60>L60*1.5?'숏이 더 많이 정리됨':'비슷함'):'')+'</td></tr></table></div>'+
 '<p class="note">연결된 뒤('+date(XS.since/1000).slice(11,16)+')부터 센 값입니다. 바이낸스는 1초에 마지막 1건만 보내서 실제보다 적게 잡힙니다. 바이비트는 0.5초마다 모든 청산을 보냅니다(두 거래소 공식 안내). OKX는 공개된 최근 체결 묶음을 1분마다 다시 받습니다.</p>'
}

// ---------- 3. 코인: 미국 현물 ETF 자금 흐름과 거래대금 ----------
const ETFCOINS=['BTC','ETH','SOL','XRP'];
function etfCalc(E){
 const st={};const F=E.Flows;
 if(F&&F.Rows?.length){
  const ti=F.Tickers.length-1,rows=F.Rows.map(r=>({d:r.Date,v:r.Values[ti]})).filter(r=>Number.isFinite(r.v));
  st.rows=rows.slice(-20);const v=rows.map(r=>r.v);
  st.last=rows.at(-1);st.s5=v.slice(-5).reduce((a,b)=>a+b,0);st.n20=Math.min(20,v.length);st.s20=v.slice(-20).reduce((a,b)=>a+b,0);
  let n=0;const sign=Math.sign(v.at(-1));for(let i=v.length-1;i>=0&&Math.sign(v[i])===sign&&sign;i--)n++;st.streak=n*sign;
  const lr=F.Rows.filter(r=>Number.isFinite(r.Values[ti])).at(-1);
  if(lr){const parts=F.Tickers.slice(0,-1).map((t,i)=>[t,lr.Values[i]]).filter(x=>Number.isFinite(x[1])&&x[1]!==0).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]));st.movers=parts.slice(0,3)}
 }
 const byDay=new Map(),per=[];
 for(const e of E.Etfs||[]){let tot=0;for(const [t,c,v] of e.Bars){const d=new Date(t*1000).toISOString().slice(0,10);byDay.set(d,(byDay.get(d)||0)+c*v)}const b=e.Bars.at(-1);if(b)per.push([e.T,b[1]*b[2]])}
 const days=[...byDay.keys()].sort();
 if(days.length>21){const val=days.map(d=>byDay.get(d)),lastv=val.at(-1),prev=mean(val.slice(-21,-1));st.vol={day:days.at(-1),last:lastv,ratio:prev>0?lastv/prev:null,avg:prev};
  const tot=per.reduce((n,x)=>n+x[1],0);st.share=per.sort((a,b)=>b[1]-a[1]).slice(0,3).map(([t,v])=>t+' '+Math.round(v/tot*100)+'%').join(' · ')}
 st.count=(E.Etfs||[]).length;return st
}
function renderEtf(s){
 const box=$('etfbox');if(!ETFCOINS.includes(s)){box.hidden=true;return}
 box.hidden=false;const E=XS.etf,st=XS.etfStat;
 let h='<div class="flex"><h2>미국 현물 '+esc(s)+' ETF · 자금 흐름과 거래대금</h2><button id="etfUpdate">다시 확인</button></div>';
 if(!E||XS.etfFor!==s){box.innerHTML=h+'<p>'+(E===false?'자료를 받지 못했습니다. 잠시 뒤 다시 확인하세요.':'조회 중…')+'</p>';$('etfUpdate').onclick=()=>loadEtf(s,true);return}
 const M=n=>n==null?'—':'<span class="'+color(n)+'">'+sgn(n)+'백만 달러</span>';
 h+='<div class="xgrid">';
 if(st.rows){h+='<div class="'+(st.last.v<0?'warn':'good')+'">최근 하루 순유입<strong>'+M(st.last.v)+'</strong>'+esc(st.last.d)+' · 약 '+usdKo(Math.abs(st.last.v)*1e6)+'</div><div class="'+(st.s5<0&&st.s20<0?'warn':'')+'">5일 합 · '+st.n20+'일 합<strong>'+M(st.s5)+'</strong>'+st.n20+'일 '+M(st.s20)+'</div><div>연속<strong>'+(st.streak>0?st.streak+'일 순유입':st.streak<0?(-st.streak)+'일 순유출':'—')+'</strong>'+(st.movers?.length?'최근일 큰 곳 '+st.movers.map(([t,v])=>esc(t)+' '+sgn(v)).join(' · '):'')+'</div>'}
 else h+='<div>순유입 자료<strong>없음</strong>'+(s==='XRP'?'XRP는 파사이드 표가 없어 거래대금만 봅니다':'파사이드 연결 실패')+'</div>';
 if(st.vol)h+='<div class="'+(st.vol.ratio>=2?'warn':'')+'">ETF '+st.count+'개 거래대금<strong>'+usdKo(st.vol.last)+'</strong>'+esc(st.vol.day)+' · 20일 평균의 '+(st.vol.ratio?st.vol.ratio.toFixed(2)+'배':'—')+'</div><div>거래 쏠림(최근일)<strong style="font-size:13px">'+esc(st.share||'—')+'</strong>상위 3개 비중</div>';
 h+='</div>';
 if(st.rows){const max=Math.max(...st.rows.map(r=>Math.abs(r.v)))||1;h+='<div class="flows">'+st.rows.map(r=>'<div class="'+(r.v>=0?'in':'out')+'" title="'+esc(r.d)+' '+sgn(r.v)+'백만 달러" style="height:'+Math.max(2,Math.abs(r.v)/max*100).toFixed(0)+'%"></div>').join('')+'</div><small>최근 '+st.rows.length+'거래일 순유입(빨강)·순유출(파랑) · '+xlink('Farside Investors',E.Flows.Source)+' · 단위 US$m</small>'}
 h+='<p class="note">순유입은 실제로 ETF에 들어오고 나간 돈(파사이드 집계, 하루 늦을 수 있음)이고, 거래대금은 ETF 주식이 사고팔린 금액(야후 일봉, 오늘 장중이면 작게 나옴)입니다. 거래대금이 커도 돈이 들어온 것은 아닙니다.</p>';
 if(s==='BTC')h+='<details><summary>이 지표를 점수에 넣지 않은 이유</summary><p>'+TEST_ETF+'</p></details>';
 box.innerHTML=h;$('etfUpdate').onclick=()=>loadEtf(s,true);renderPlan()
}
async function loadEtf(s,force=false){
 if(!ETFCOINS.includes(s)){$('etfbox').hidden=true;return}
 if(!force&&XS.etfFor===s&&XS.etf)return renderEtf(s);
 XS.etfFor=s;XS.etf=null;renderEtf(s);
 try{const E=await xget2('/etf?s='+s,45000,E=>E&&E.Flows&&E.Flows.Rows?.length&&E.Etfs?.length);if(XS.etfFor!==s)return;XS.etf=E;XS.etfStat=etfCalc(E)}catch{if(XS.etfFor===s){XS.etf=false;XS.etfStat=null}}
 if(current===s)renderEtf(s)
}

// ---------- 4. 현물 코인: 김치 프리미엄 ----------
async function loadKimp(s){
 try{const k=await xget('/kimp?s='+s,15000);if(current!==s)return;
  k.p1=k.Upbit>0&&k.Binance>0&&k.UsdKrw>0?(k.Upbit/(k.Binance*k.UsdKrw)-1)*100:null;
  k.p2=k.Upbit>0&&k.Binance>0&&k.Usdt>0?(k.Upbit/(k.Binance*k.Usdt)-1)*100:null;
  XS.kimp=k;XS.kimpFor=s}catch{if(current===s){XS.kimp=null;XS.kimpFor=s}}
 const k=XS.kimp;
 $('kimp').innerHTML=!k?'<p>김치 프리미엄 자료를 받지 못했습니다(바이낸스 현물에 없는 코인일 수 있습니다).</p>':'<div class="xgrid"><div class="'+(k.p1>=5?'warn':'')+'">김치 프리미엄(달러 환율)<strong>'+pc(k.p1,2)+'</strong>업비트 '+comma(k.Upbit)+'원 ÷ (바이낸스 '+comma(k.Binance)+' × '+comma(k.UsdKrw)+'원)</div><div>테더 기준 차이<strong>'+pc(k.p2,2)+'</strong>업비트 USDT '+comma(k.Usdt)+'원으로 환산 · 환율 효과를 뺀 값</div><div>테더 프리미엄<strong>'+pc(k.Usdt>0&&k.UsdKrw>0?(k.Usdt/k.UsdKrw-1)*100:null,2)+'</strong>업비트 USDT ÷ 달러 환율</div></div><small>환율은 야후 KRW=X 일봉 마지막 값이라 실제 환율과 조금 다를 수 있습니다. 5% 이상이면 국내 쏠림(과열) 단서로 표시합니다.</small>';
 renderPlan()
}

// ---------- 5. 보안·해킹·양자 점검 (코인·나스닥 선물) ----------
const FACTS=[
 ['2026-12-08','여러 대의 양자컴퓨터로 나누어 계산하면, 공개키가 드러난 뒤 개인키를 찾는 시간을 대부분 코인의 블록 시간 안으로 줄일 수 있다는 논문이 나왔습니다.','arXiv 2612.13694','https://arxiv.org/abs/2612.13694'],
 ['2026-12-03~05','비트코인 일봉 −10.3% · −13.9% · −5.3%, 5일 저점 40,833달러(바이낸스 BTCUSDT 일봉 확인). 같은 주 양자 위험 보도가 있었다는 조사가 있으나 원인 연결은 확인하지 못했습니다.','Binance BTCUSDT','https://www.binance.com/en/trade/BTC_USDT'],
 ['2026-10-29','바이낸스 해킹 약 63.6억 달러(DeFiLlama 기록상 가장 큼, 분류: 인프라를 통한 키 유출). 그날 비트코인 일봉 −4.1%, 다음 날 저점 76,326달러.','DeFiLlama Hacks','https://defillama.com/hacks'],
 ['2026-10','미국 NIST가 양자 이후 암호로 옮기는 계획(IR 8547) 최종판을 냈습니다. 2024-11 초안은 RSA·ECDSA 같은 지금 공개키 암호를 2030년 뒤 사용 자제, 2035년 뒤 금지로 잡았습니다.','NIST IR 8547','https://csrc.nist.gov/pubs/ir/8547/final'],
 ['2026-03-30','구글 퀀텀 AI 등 논문: 비트코인·이더리움 서명(256비트 타원곡선)을 깨는 데 논리 큐비트 1,200~1,450개, 오류율 0.1% 초전도 방식이면 물리 큐비트 50만 개 미만으로 몇 분 안에 가능하다는 추정입니다. 이런 컴퓨터는 아직 없습니다.','arXiv 2603.28846','https://arxiv.org/abs/2603.28846'],
 ['진행 중','비트코인 양자 대비 주소 형식 BIP-360(P2MR)은 아직 초안(Draft)이고 켜는 날짜가 정해지지 않았습니다.','bitcoin/bips','https://github.com/bitcoin/bips/blob/master/bip-0360.mediawiki'],
 ['2025-02-21','바이비트 해킹 약 14억 달러(DeFiLlama, 분류: 서명자 피싱).','DeFiLlama Hacks','https://defillama.com/hacks']
];
const CYQ=[['QQQ','나스닥100 ETF(기준)'],['CIBR','사이버보안 ETF'],['HACK','사이버보안 ETF'],['BUG','사이버보안 ETF'],['CRWD','크라우드스트라이크'],['PANW','팔로알토'],['ZS','지스케일러'],['FTNT','포티넷'],['NET','클라우드플레어'],['QTUM','양자 ETF'],['IONQ','아이온큐'],['RGTI','리게티'],['QBTS','디웨이브']];
const TOPICS={co:[['coin_hack_ko','코인 해킹 뉴스(한국어)'],['coin_hack','코인 해킹 뉴스(영어)'],['quantum_ko','양자 뉴스(한국어)'],['coin_quantum','양자·코인 뉴스(영어)']],
 fu:[['cyber','대형 보안 사고 뉴스(영어)'],['cyber_ko','보안 사고 뉴스(한국어)'],['quantum_stock','양자 기업 뉴스(영어)'],['quantum_ko','양자 뉴스(한국어)']],
 mat:[['materials_ko','AI 원자재·전력 뉴스(한국어)'],['materials','AI 원자재 뉴스(영어)']],
 out:[['outlook_ko','2027 전망 뉴스(한국어)'],['outlook_en','2027 전망 뉴스(영어)']]};
TOPICS.sp=TOPICS.co;
function topicHTML(list){return list.map(([k,t])=>'<details class="topic" data-k="'+k+'"><summary>'+esc(t)+'</summary><div>열면 불러옵니다.</div></details>').join('')}
document.addEventListener('toggle',async e=>{
 const d=e.target;if(!d.classList?.contains('topic')||!d.open||d.dataset.done)return;
 d.dataset.done=1;const box=d.querySelector('div');box.textContent='불러오는 중…';
 try{const j=await xget('/topic?k='+d.dataset.k);box.innerHTML=(j.News||[]).map(v=>'<p>'+esc(v.Date)+'　'+xlink(v.Title,v.Link)+'</p>').join('')||'<p>최근 기사 없음</p>'}catch{box.textContent='불러오지 못했습니다.';delete d.dataset.done}
},true);
function retStats(b){
 if(!b||b.length<30)return null;
 const c=b.map(x=>x[4]),v=b.map(x=>x[4]*x[5]),n=c.length,r=k=>n>k?(c[n-1]/c[n-1-k]-1)*100:null;
 const yr=new Date().getUTCFullYear(),i0=b.findIndex(x=>new Date(x[0]*1000).getUTCFullYear()===yr);
 const avg=(i,j)=>{const s=v.slice(Math.max(0,i),j);return s.length?mean(s):null};
 return {p:c[n-1],d1:r(1),d5:r(5),d20:r(20),d60:r(60),ytd:i0>0?(c[n-1]/c[i0-1]-1)*100:null,hi:(c[n-1]/Math.max(...b.slice(-252).map(x=>x[2]))-1)*100,
  v5:avg(n-5,n),v60:avg(n-65,n-5),v20:avg(n-20,n),v120:avg(n-140,n-20),bars:b}
}
function renderSecurity(){
 const box=$('security'),H=XS.hacks;
 let h='<div class="flex"><h2>보안·해킹·양자 점검</h2><small>'+(m==='fu'?'나스닥 지수 선물':'코인')+'에 영향을 줄 수 있는 사고와 연구</small></div>';
 if(H){
  const now=Date.now(),wk=(H.Recent||[]).filter(x=>Date.parse(x.Date)>=now-7*864e5),mx=Math.max(...H.Months.map(x=>x.Usd))||1,yr=H.Months.reduce((n,x)=>n+x.Usd,0);
  h+='<div class="xgrid"><div>최근 30일 해킹 피해<strong>'+usdKo(H.Sum30)+'</strong>'+H.Count30+'건 · DeFiLlama 기록</div><div>최근 12개월 합계<strong>'+usdKo(yr)+'</strong>'+H.Months.reduce((n,x)=>n+x.Count,0)+'건</div><div class="'+(wk.some(x=>x.Usd>=1e8)?'warn':'')+'">최근 7일<strong>'+wk.length+'건 · '+usdKo(wk.reduce((n,x)=>n+x.Usd,0))+'</strong>1억 달러 이상 '+wk.filter(x=>x.Usd>=1e8).length+'건</div>'+(H.Biggest?.[0]?'<div>12개월 중 가장 큼<strong style="font-size:14px">'+esc(H.Biggest[0].Name)+'</strong>'+esc(H.Biggest[0].Date)+' · '+usdKo(H.Biggest[0].Usd)+'</div>':'')+'</div>';
  h+='<div class="months">'+H.Months.map(x=>'<div class="'+(x.Usd>=1e9?'big':'')+'" title="'+esc(x.Month)+' '+usdKo(x.Usd)+' · '+x.Count+'건" style="height:'+Math.max(2,x.Usd/mx*100).toFixed(0)+'%"></div>').join('')+'</div><small>월별 해킹 피해(최근 12개월, 빨강 = 10억 달러 이상) · '+xlink('DeFiLlama Hacks',H.Source)+'</small>';
 }else h+='<p>해킹 기록을 받는 중이거나 받지 못했습니다.</p>';
 h+='<div class="cols2"><div><h3>최근 해킹 사건</h3>'+(H?.Recent?.length?'<div class="scroll"><table class="xtab"><tr><th>사건</th><th>날짜</th><th>피해</th><th>방식</th></tr>'+H.Recent.slice(0,8).map(x=>'<tr class="'+(x.Usd>=1e8?'hot':'')+'"><td>'+esc(x.Name)+'<br><small>'+esc(x.Chain)+'</small></td><td>'+esc(x.Date)+'</td><td>'+usdKo(x.Usd)+'</td><td style="white-space:normal">'+esc(x.How||x.Kind)+'</td></tr>').join('')+'</table></div>':'<p>—</p>')+'</div>'+
 '<div><h3>확인한 사실 (2026-12-27 확인)</h3><ul class="facts">'+FACTS.map(([d,t,s,u])=>'<li><b>'+esc(d)+'</b> '+esc(t)+' <small>'+xlink(s,u)+'</small></li>').join('')+'</ul></div></div>';
 if(m==='fu'){
  const B=XS.basket;
  h+='<h3>사이버보안·양자 종목 흐름</h3>'+(B?'<div class="scroll"><table class="xtab"><tr><th>종목</th><th>가격</th><th>1일</th><th>5일</th><th>20일</th><th>올해</th><th>거래대금 5일÷60일</th></tr>'+B.map(([s,n,x])=>x?'<tr class="'+(s==='QQQ'?'':Math.abs(x.d5)>=15?'hot':'')+'"><td><b>'+s+'</b> '+esc(n)+'</td><td>'+comma(x.p)+'</td><td>'+pc(x.d1)+'</td><td>'+pc(x.d5)+'</td><td>'+pc(x.d20)+'</td><td>'+pc(x.ytd)+'</td><td>'+(x.v5&&x.v60?(x.v5/x.v60).toFixed(2)+'배':'—')+'</td></tr>':'<tr><td>'+s+'</td><td colspan="6">조회 실패</td></tr>').join('')+'</table></div>':'<p>불러오는 중…</p>');
  if(B){const q=B.find(x=>x[0]==='QQQ')?.[2],c=B.find(x=>x[0]==='CIBR')?.[2],moved=B.filter(([s,,x])=>['IONQ','RGTI','QBTS','QTUM'].includes(s)&&x&&Math.abs(x.d5)>=15).map(x=>x[0]);
   h+='<p class="note">'+(q&&c?'사이버보안 ETF(CIBR) 20일 '+sgn(c.d20)+'% · 나스닥100(QQQ) '+sgn(q.d20)+'% → '+(c.d20-q.d20>3?'보안주가 지수보다 강함(보안 수요·사고 뉴스 주목)':c.d20-q.d20<-3?'보안주가 지수보다 약함':'지수와 비슷함')+'. ':'')+(moved.length?'양자 종목 '+moved.join('·')+'이(가) 5일 동안 15% 넘게 움직였습니다. 양자 뉴스로 흔들리는 중일 수 있습니다.':'양자 종목의 5일 움직임은 ±15% 안입니다.')+' 이 칸은 참고 정보이며 점수에 넣지 않았습니다.</p>'}
 }
 h+='<h3>뉴스 (구글 뉴스 검색)</h3>'+topicHTML(TOPICS[m]||[]);
 box.innerHTML=h;renderPlan()
}
async function loadSecurity(){
 try{XS.hacks=await xget2('/hacks',45000)}catch{XS.hacks=null}
 renderSecurity();
 if(m==='fu'){const r=await pool(CYQ,([s])=>dayBars('us',s),4);XS.basket=CYQ.map(([s,n],i)=>[s,n,retStats(r[i])]);renderSecurity()}
}

// ---------- 6. 한국·미국 주식: AI 원자재 ----------
const MATS=[['HG=F','fu','구리 선물'],['SI=F','fu','은 선물'],['GC=F','fu','금 선물(참고)'],['NG=F','fu','천연가스 선물'],['URA','us','우라늄 ETF'],['COPX','us','구리 광산 ETF'],['LIT','us','리튬·배터리 ETF'],['REMX','us','희토류·전략금속 ETF'],['GRID','us','전력망 ETF'],['XLU','us','유틸리티(전력) ETF']];
function renderMaterials(R){
 const rows=MATS.map((x,i)=>[x,R?.[i]]);
 $('materials').innerHTML='<div class="flex"><h2>AI 원자재·전력 흐름</h2><button id="matUpdate">다시 확인</button></div>'+
 (R?'<div class="scroll"><table class="xtab"><tr><th>항목</th><th>가격</th><th>5일</th><th>20일</th><th>60일</th><th>52주 고점 대비</th><th>거래대금 20일÷120일</th></tr>'+rows.map(([[s,,n],x])=>x?'<tr class="'+(x.v20/x.v120>=1.3?'hot':'')+'"><td><b>'+esc(n)+'</b> '+s+'</td><td>'+comma(x.p)+'</td><td>'+pc(x.d5)+'</td><td>'+pc(x.d20)+'</td><td>'+pc(x.d60)+'</td><td>'+pc(x.hi)+'</td><td>'+(x.v20&&x.v120?(x.v20/x.v120).toFixed(2)+'배':'—')+'</td></tr>':'<tr><td>'+esc(n)+'</td><td colspan="6">조회 실패</td></tr>').join('')+'</table></div>':'<p>불러오는 중…</p>')+
 '<p class="note">AI 데이터센터는 전기(전력망·발전), 구리(전선·변압기), 우라늄(원전), 은(전자부품), 희토류·리튬(모터·배터리·ESS)을 많이 씁니다. 국제에너지기구(IEA) 「Energy and AI」(2025-04)는 전 세계 데이터센터 전력 사용이 2024년 약 415TWh에서 2030년 약 945TWh로 두 배 넘게 늘 것으로 봤습니다. 선물의 거래대금은 연속 월물 기준이라 참고만 하세요. 주황 줄은 거래대금이 120일 평균보다 1.3배 넘게 늘어난 곳입니다.</p>'+
 '<details><summary>2027 원자재 전망 메모 (기관마다 다름)</summary><p>구리: 골드만삭스는 지금 같은 사상 최고가가 오래가지 않는다고 봤고('+xlink('골드만삭스','https://www.goldmansachs.com/insights/articles/why-record-high-copper-prices-arent-forecast-to-last')+'), UBS는 전력망·AI 수요로 2027년 말 톤당 15,500달러를 제시했습니다('+xlink('보도','https://investinglive.com/commodities/ubs-sees-copper-at-15-500-by-end-2027-as-grid-and-ai-demand-outpace-supply/')+').</p><p>모건스탠리 2027 전망은 원자재 비중을 줄이고, 원자재 중에서는 금을 가장 좋게 봤습니다('+xlink('모건스탠리','https://www.morganstanley.com/insights/articles/stock-market-investment-outlook-2027')+').</p><p>우라늄·희토류·텅스텐·갈륨은 공급이 좁아 비싼 흐름이 이어질 것이라는 글이 많았지만, 이 프로그램에서 숫자를 확인하지 못했습니다(확인 필요).</p></details>'+
 topicHTML(TOPICS.mat);
 $('matUpdate').onclick=loadMaterials
}
async function loadMaterials(){renderMaterials(null);const R=await pool(MATS,([s,mk])=>dayBars(mk,s).then(retStats),4);renderMaterials(R)}

// ---------- 7. 한국·미국 주식: 2027 거래대금 후보 섹터 ----------
// 전망 표시: 많이 꼽힘 = 이투데이 2026-12 증권사 리서치센터장 10명 설문에서 주도 업종으로 꼽힌 쪽, 조심 의견 = 같은 기사 제목의 '조심', 조사 메모 = 제미나이가 모은 성장동력 글(원문 확인 필요)
const SECTORS=[
 ['AI 반도체·HBM',['SMH','SOXX'],['000660','005930','042700','007660'],['많이 꼽힘']],
 ['전력기기·전력망',['GRID','XLU'],['267260','298040','010120','062040'],['많이 꼽힘']],
 ['원전·SMR·우라늄',['URA','NLR'],['034020','052690','083650','032820'],['조심 의견']],
 ['데이터센터 냉각·인프라',['VRT','DTCR'],['083450','396470','066570','199430'],['조사 메모']],
 ['광통신',['LITE','CIEN','COHR'],['138080','010170','050890','230240'],['조사 메모']],
 ['로봇·피지컬 AI',['BOTZ','ROBO'],['277810','454910','108490','058610'],['조심 의견']],
 ['2차전지·ESS',['LIT'],['373220','006400','003670','247540'],['많이 꼽힘']],
 ['방산',['ITA','PPA'],['012450','064350','079550','047810'],['조사 메모']],
 ['조선',[],['329180','042660','010140','009540'],['조사 메모']],
 ['비철·구리',['COPX'],['103140','006260','010130'],['원자재']],
 ['바이오·헬스케어',['XLV'],['207940','068270','000100'],['많이 꼽힘']],
 ['금융(밸류업)',['XLF'],['105560','055550','086790'],['많이 꼽힘']]
];
function basket(list){
 const ok=list.filter(Boolean);if(!ok.length)return null;
 const sum=k=>ok.reduce((n,x)=>n+(x[k]||0),0);
 const squeeze=ok.filter(x=>{const c=x.bars.map(b=>b[4]),n=c.length;if(n<140)return false;const w=[];for(let i=n-120;i<n;i++){const s=c.slice(i-19,i+1),u=mean(s);w.push(Math.sqrt(mean(s.map(v=>(v-u)**2)))/u)}const pr=w.filter(v=>v<w.at(-1)).length/w.length;let obv=0,o20=0;for(let i=1;i<n;i++){obv+=Math.sign(c[i]-c[i-1])*x.bars[i][5];if(i===n-21)o20=obv}return pr<=.2&&obv>o20}).length;
 const brk=ok.filter(x=>{const b=x.bars,n=b.length;if(n<25)return false;const vv=b.map(z=>z[4]*z[5]),avg=mean(vv.slice(n-21,n-1)),hi=Math.max(...b.slice(n-21,n-1).map(z=>z[2]));return vv[n-1]>=2.5*avg&&b[n-1][4]>hi}).length;
 return {n:ok.length,acc:sum('v120')>0?sum('v20')/sum('v120'):null,acc5:sum('v60')>0?sum('v5')/sum('v60'):null,r20:mean(ok.map(x=>x.d20??0)),r60:mean(ok.map(x=>x.d60??0)),squeeze,brk,value:sum('v20')}
}
function renderSectors(S,bench){
 const kr=m==='kr';
 let h='<div class="flex"><h2>2027 거래대금 후보 섹터</h2><button id="secUpdate">다시 확인</button></div><p>'+(kr?'한국 대표 종목 묶음':'미국 대표 ETF·종목 묶음')+'으로 <b>지금 거래대금이 얼마나 빨리 늘고 있는지</b> 보고, 2027 전망 글에서 많이 꼽힌 섹터와 겹쳐 봅니다. 예측이 아니라 "전망 + 지금 숫자"를 같이 보는 표입니다.</p>';
 if(!S){$('sectors').innerHTML=h+'<p>종목 '+(kr?'45':'25')+'개쯤을 차례로 불러오는 중입니다(1분 안팎)…</p>';$('secUpdate').onclick=loadSectors;return}
 const rows=SECTORS.map((x,i)=>({name:x[0],tags:x[3],b:S[i]})).filter(r=>r.b).sort((a,b)=>(b.b.acc||0)-(a.b.acc||0));
 const cited=r=>r.tags.includes('많이 꼽힘'),judge=r=>{const up=r.b.acc>=1.2;return cited(r)&&up?['후보 강함','a']:cited(r)?['전망만 있음','c']:up?['숫자만 늘어남','b']:['조용함','']};
 const strong=rows.filter(r=>judge(r)[0]==='후보 강함');
 h+='<div class="xgrid"><div class="good">전망과 숫자가 같이 맞는 곳<strong style="font-size:14px">'+(strong.length?strong.map(r=>esc(r.name)).join(' · '):'지금은 없음')+'</strong>많이 꼽힘 + 거래대금 120일 평균의 1.2배 이상</div><div>거래대금이 가장 빨리 느는 곳<strong style="font-size:14px">'+rows.slice(0,3).map(r=>esc(r.name)).join(' · ')+'</strong>20일 평균 ÷ 그 전 120일 평균</div><div>비교 기준<strong style="font-size:14px">'+(kr?'KODEX 200':'SPY')+' 20일 '+sgn(bench?.d20)+'%</strong>섹터 20일 수익과 비교</div></div>';
 h+='<div class="scroll"><table class="xtab"><tr><th>섹터</th><th>전망 글</th><th>거래대금 20일÷120일</th><th>5일÷60일</th><th>20일 수익(기준 대비)</th><th>60일 수익</th><th>응축</th><th>돌파</th><th>판정</th></tr>'+
 rows.map(r=>{const b=r.b,[j,cl]=judge(r);return '<tr class="'+(b.acc>=1.2?'hot':'')+'"><td><b>'+esc(r.name)+'</b><br><small>'+b.n+'개 · 20일 하루 평균 '+(kr?wonKo(b.value):usdKo(b.value))+'</small></td><td>'+r.tags.map(t=>'<span class="tag '+(t==='많이 꼽힘'?'a':t==='조심 의견'?'b':'')+'">'+t+'</span>').join('')+'</td><td><b>'+(b.acc?b.acc.toFixed(2)+'배':'—')+'</b></td><td>'+(b.acc5?b.acc5.toFixed(2)+'배':'—')+'</td><td>'+pc(b.r20)+' <small>('+sgn(b.r20-(bench?.d20||0))+')</small></td><td>'+pc(b.r60)+'</td><td>'+b.squeeze+'/'+b.n+'</td><td>'+b.brk+'/'+b.n+'</td><td><span class="tag '+cl+'">'+j+'</span></td></tr>'}).join('')+'</table></div>';
 h+='<p class="note">응축 = 20일 볼린저 폭이 최근 120일 중 하위 20%이면서 OBV(거래량 누적)가 20일 전보다 높은 종목 수(가격은 조용한데 거래가 쌓이는 모습). 돌파 = 오늘 거래대금이 20일 평균의 2.5배 이상이면서 종가가 직전 20일 고점을 넘은 종목 수. 오늘 봉이 장중이면 숫자가 작게 나옵니다. 거래대금이 늘어도 가격이 오른다는 뜻은 아닙니다.</p>'+
 '<details><summary>2027 전망 글 요약 (확인한 것만)</summary><p>'+xlink('이투데이 2026-12 증권사 10곳 리서치센터장 설문','https://www.etoday.co.kr/news/view/2654796')+': 10명 중 8명이 반도체를 3대 주도 업종에 넣었고 7명은 1순위로 꼽았습니다. 다음 주자로는 AI 인프라(전력기기·IT부품, 4곳), 바이오·헬스케어, ESS·배터리, 금융이 나왔습니다. 기사 제목은 원전·로봇을 "조심"으로 정리했습니다.</p><p>'+xlink('모건스탠리 2027 전망','https://www.morganstanley.com/insights/articles/stock-market-investment-outlook-2027')+': 주식 비중을 가장 높게, S&P 500 12개월 목표 8,700, 원자재는 비중 축소(금은 선호).</p><p>'+xlink('모닝스타','https://global.morningstar.com/en-nd/markets/2027-us-stock-market-outlook-year-ai-makes-it-or-breaks-it')+'는 2027년을 "AI가 증명하느냐 깨지느냐의 해"로, '+xlink('한국경제 2026-12-18','https://www.hankyung.com/article/202612189249i')+'는 "버블의 마지막 기회와 가장 큰 위험"으로 다뤘습니다.</p><p>데이터센터 냉각·광통신·방산·조선은 제미나이가 모은 성장동력 글에서 나온 것으로, 원문은 확인하지 못했습니다(조사 메모).</p></details>'+
 topicHTML(TOPICS.out);
 $('sectors').innerHTML=h;$('secUpdate').onclick=loadSectors
}
let secBusy=false;
async function loadSectors(){
 if(secBusy)return;secBusy=true;renderSectors(null);
 const kr=m==='kr',mk=kr?'kr':'us',codes=[...new Set(SECTORS.flatMap(x=>kr?x[2]:x[1]))],benchCode=kr?'069500':'SPY';
 const R=await pool([benchCode,...codes],s=>dayBars(mk,s).then(retStats),kr?4:4),map=new Map([benchCode,...codes].map((s,i)=>[s,R[i]]));
 renderSectors(SECTORS.map(x=>basket((kr?x[2]:x[1]).map(s=>map.get(s)))),map.get(benchCode));secBusy=false
}

// ---------- 매매 계획 칸에 넘기는 위험 단서 ----------
function extraIssues(){
 const out=[];
 if(coinMarket&&XS.deriv&&XS.derivFor===current){
  const D=XS.deriv;
  if(D.pct>=.95)out.push({text:'펀딩비 90일 중 상위 5% · 롱 쏠림'});else if(D.pct<=.05)out.push({text:'펀딩비 90일 중 하위 5% · 숏 쏠림'});
  if(nearLiq(D))out.push({text:'±2% 안에 큰 청산 예상 자리(추정)'})
 }
 if(coinMarket&&XS.etfStat&&XS.etfFor===current&&XS.etfStat.s5<0&&XS.etfStat.s20<0)out.push({text:'현물 ETF 5일·'+XS.etfStat.n20+'일 모두 순유출'});
 if(m==='sp'&&XS.kimp&&XS.kimpFor===current&&XS.kimp.p1>=5)out.push({text:'김치 프리미엄 5% 이상 · 국내 과열 단서'});
 if((coinMarket||m==='fu')&&XS.hacks){const lim=m==='fu'?1e9:1e8,wk=Date.now()-7*864e5;if((XS.hacks.Recent||[]).some(x=>Date.parse(x.Date)>=wk&&x.Usd>=lim))out.push({text:'최근 7일 '+(m==='fu'?'10억':'1억')+' 달러 이상 해킹 · 원문 확인'})}
 return out
}

// ---------- 시작 ----------
function onPick(s){
 if(!coinMarket)return;
 XS.deriv=null;XS.derivFor='';$('derivBody').textContent='조회 중…';$('kimp').innerHTML='';
 loadDeriv(s);startLive(s);loadEtf(s);if(m==='sp')loadKimp(s);renderLive()
}
function afterBatch(){if(m==='kr'||m==='us')loadSectors()}
(function startExtra(){
 $('deriv').hidden=!coinMarket;$('derivTitle').textContent=m==='sp'?'선물 쏠림·청산 (같은 코인의 바이낸스 선물 기준)':'청산·자금 쏠림';
 $('security').hidden=!(coinMarket||m==='fu');$('materials').hidden=$('sectors').hidden=!(m==='kr'||m==='us');
 if(coinMarket){
  $('derivUpdate').onclick=()=>{if(current){loadDeriv(current);startLive(current);if(m==='sp')loadKimp(current)}};
  every(()=>current&&loadDeriv(current),60000);every(renderLive,2000);if(m==='sp')every(()=>current&&loadKimp(current),15000);
  every(()=>{if(current&&!XS.socks.some(w=>w.readyState===1))startLive(current)},30000);
  $('auto').addEventListener('click',()=>queueMicrotask(()=>{if(!current)return;if(auto){XS.liveFor='';startLive(current)}else{stopLive();XS.liveState={binance:'갱신 정지',bybit:'갱신 정지'};renderLive()}}))
 }
 if(coinMarket||m==='fu'){setTimeout(loadSecurity,2500);every(loadSecurity,3600000)}
 if(m==='kr'||m==='us'){setTimeout(loadMaterials,1500);every(loadSectors,1800000);every(loadMaterials,1800000)}
})();

// 단디 0.7: 맨 위에 사용 기간을 보이고, 기간이 끝나면 화면을 다시 열어 비밀번호 창으로 간다
(function(){
 const el=document.getElementById('lic');
 async function lic(){
  try{
   const L=await (await fetch('/license',{cache:'no-store'})).json();
   if(L.State==='locked'){location.reload();return}
   if(!el)return;
   if(L.State==='unlimited'){el.textContent='사용 기간 무제한';el.className=''}
   else{const d=new Date(L.Until);el.textContent=`사용 ${d.getMonth()+1}월 ${d.getDate()}일까지 · ${L.Left}일 남음`;el.className=L.Left<=3?'warn':''}
   el.title=L.Text;
  }catch(e){}
 }
 lic();setInterval(lic,600000);
})();
