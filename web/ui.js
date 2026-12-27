'use strict';
const $=id=>document.getElementById(id), markets={
 co:['코인선물','CRYPTO PERPETUALS','Binance USDT 무기한 선물 · 현물과 가격 차이 있음','예: BTC, ETH',' USDT'],
 fu:['나스닥지수선물','NASDAQ INDEX FUTURES','Yahoo Finance · 미국 지수 연속 선물, 거래소 지연 시세','예: NQ=F, MNQ=F',''],
 kr:['한국주식','KOREA EQUITIES','네이버 증권 · 보조 Yahoo Finance','국내 주식 6자리 코드','원'],
 us:['미국주식','US EQUITIES','Yahoo Finance · 미국 주식 및 ETF','예: NVDA, AAPL',' USD'],
 sp:['현물코인','CRYPTO SPOT (KRW)','업비트 원화 현물 · 김치 프리미엄은 바이낸스 현물과 비교','예: BTC, ETH','원']
};
const coinish=m=>m==='co'||m==='sp';
const m=Object.hasOwn(markets,location.hash.slice(1))?location.hash.slice(1):'kr', [label,en,provider,hint,unit]=markets[m];
const comma=n=>n.toLocaleString('ko-KR',{maximumFractionDigits:n>=1000?2:n>=10?3:n>=1?5:9}),pct=n=>(n>0?'+':'')+n.toFixed(2)+'%',color=n=>n>0?'pos':n<0?'neg':'',tone=n=>n>=8?'high':n<=3?'low':'',mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const tz={kr:'Asia/Seoul',us:'America/New_York',co:'UTC',fu:'America/New_York',sp:'Asia/Seoul'}[m];
function date(t,daily=false){return new Date(t*1000).toLocaleString('sv-SE',{timeZone:daily?tz:'Asia/Seoul'}).slice(0,daily?10:19)}
function unpack(data){return data.Bars.map(([t,o,h,l,c,v])=>({t:t*1000,o,h,l,c,v}))}
function model(a){
 const points=[];
 for(let i=20;i<a.length;i++){
  const p=a[i].c,win=a.slice(i-19,i+1),rets=win.map((b,j)=>b.c/a[i-20+j].c-1),u=mean(rets);
  points.push({x:[p/a[i-1].c-1,p/a[i-5].c-1,p/a[i-20].c-1,Math.sqrt(mean(rets.map(x=>(x-u)**2))),p/mean(win.map(x=>x.c))-1,a[i].v/(mean(win.map(x=>x.v))||1)],y:a[i+5]?.c>p})
 }
 const now=points.at(-1).x,train=points.slice(0,-5);
 const variance=now.map((_,j)=>{let u=mean(train.map(r=>r.x[j]));return mean(train.map(r=>(r.x[j]-u)**2))||1});
 for(const r of train)r.d=now.reduce((n,v,j)=>n+(v-r.x[j])**2/variance[j],0);
 const wins=train.sort((a,b)=>a.d-b.d).slice(0,25).filter(v=>v.y).length;
 return wins
}
function evaluate(s,d,stored=false){
 const a=unpack(d);if(a.length<120)throw Error('일봉 120개 미만');
 const k=KS.techScore(a,KS.ind(a),a.length-1),r=(coinish(m)?COINSCAN:SCAN).analyze(a,{daily:true}),wins=model(a);
 const turn=50+10*(r.upScore-r.dnScore),raw=45*wins/25+.35*k.score+.2*turn;
 const p=a.at(-1).c;
 return reprice({s,d,k,r,wins,turn,base:raw,raw,p,change:(p/a.at(-2).c-1)*100,n:Math.max(1,Math.min(10,Math.ceil(raw/10))),stored})
}
const data=new Map(),fail=new Map(),names=new Map(),key='dandi-score-'+m;
let saved={};try{saved=JSON.parse(localStorage.getItem(key))||{}}catch{}
const stars=new Set(saved.stars||[]),extra=new Set(saved.extra||[]);let limit=saved.limit||20;
function save(){try{localStorage.setItem(key,JSON.stringify({stars:[...stars],extra:[...extra],limit}))}catch{}}
let all=[],current,only=false,tf='1d',auto=true,busy=false,active=0,timer,ws,stream=false,generation=0,selectedData,plotData=[],lastTick=0;
$('nav').innerHTML=Object.entries(markets).map(([v,a])=>`<a class="${m===v?'active':''}" href="#${v}">${a[0]}</a>`).join('');
window.onhashchange=()=>location.reload();
document.title=$('title').textContent=label+' AI 점수판';$('eyebrow').textContent=en+'   /   단디 0.6';
$('summary').textContent=provider+'　·　일봉 기준 1~10점';$('query').placeholder='이름 검색 또는 '+hint;
$('provider').textContent=provider+' · 가격은 제공처에 따라 지연될 수 있습니다. 조회 시각은 한국 시간, 일봉 날짜는 시장 기준(미국·선물은 뉴욕, 코인 선물은 UTC, 업비트는 한국 시간 09시 시작)입니다. 지수 선물의 표시 단위는 지수 포인트입니다.';
$('refs').innerHTML='기존 도구　'+['korea-stock','price-zone','nasdaq-futures','coin-scanner'].map((x,i)=>`<a target="_blank" rel="noopener" href="https://simplevx-ai.github.io/${x}/">${['한국 주식','가격 위치','선물','코인'][i]}</a>`).join('　');
const clock=()=>$('clock').textContent='KST '+date(Date.now()/1000).slice(11);clock();setInterval(clock,1000);
const chart=LightweightCharts.createChart($('chart'),{autoSize:true,layout:{textColor:'#65798d',fontSize:11},grid:{vertLines:{color:'#f4f6fa'},horzLines:{color:'#edf1f6'}},rightPriceScale:{borderVisible:false,scaleMargins:{top:.08,bottom:.24}},timeScale:{borderVisible:false,secondsVisible:false},localization:{locale:'ko-KR',priceFormatter:comma}});
const red='#df475e',blue='#3475cd',candles=chart.addCandlestickSeries({upColor:red,downColor:blue,borderVisible:false,wickUpColor:red,wickDownColor:blue});
const ma=['#f19b12','#8762ce'].map(color=>chart.addLineSeries({color,lineWidth:2,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false}));
const vol=chart.addHistogramSeries({priceScaleId:'v',priceFormat:{type:'volume'},lastValueVisible:false,priceLineVisible:false});chart.priceScale('v').applyOptions({scaleMargins:{top:.84,bottom:0}});
function hover(b){$('ohlc').textContent=b?new Date(b.time*1000).toISOString().slice(0,tf==='1d'?10:16).replace('T',' ')+'　시 '+comma(b.open)+'　고 '+comma(b.high)+'　저 '+comma(b.low)+'　종 '+comma(b.close)+'　거래량 '+comma(b.v):''}
chart.subscribeCrosshairMove(e=>hover(plotData.find(b=>b.time===e.time)||plotData.at(-1)));
function resetView(){let n=plotData.length;if(n)chart.timeScale().setVisibleLogicalRange({from:Math.max(0,n-85),to:n+3})}
$('reset').onclick=resetView;
function draw(d,reset=false){
 selectedData=d;if(stream)$('tick').textContent="";
 const daily=tf==='1d',map=new Map();
 for(const [t,open,high,low,close,v] of d.Bars){
 const time=daily?Date.parse(date(t,true)+'T00:00:00Z')/1000:t+32400;
 map.set(time,{time,open,high,low,close,v})}
 plotData=Array.from(map.values());chart.timeScale().applyOptions({timeVisible:!daily});
 candles.setData(plotData);vol.setData(plotData.map(b=>({time:b.time,value:b.v,color:b.close>=b.open?'#ed9aa6':'#a0bfe9'})));
 [5,20].forEach((n,j)=>ma[j].setData(plotData.slice(n-1).map((b,i)=>({time:b.time,value:mean(plotData.slice(i,i+n).map(v=>v.close))}))));
 if(reset)resetView();hover(plotData.at(-1));markChart();
 const p=d.Price||plotData.at(-1).close,chg=(p/data.get(current).d.Bars.at(-2)[4]-1)*100;
 $('price').innerHTML=comma(p)+unit+`<span class="${color(chg)}">${pct(chg)} <small>전일봉 대비</small></span>`;
 showFeed()
}
function showFeed(){
 const d=selectedData;if(!d)return;
 const age=Date.now()/1000-(d.Stamp||d.Bars.at(-1)[0]);
 const status=d.stored?'내장 일봉':stream?'실시간 수신':m==='fu'?'지연 시세':tf!=='1d'&&age>({ '1m':60,'5m':300,'30m':1800,'4h':14400 }[tf]+300)?'장 종료 또는 지연':'지연 가능';
 $('feed').textContent=d.Source+' · '+status+' · '+(d.Stamp?'시세 '+date(d.Stamp):'마지막 봉 '+date(d.Bars.at(-1)[0],tf==='1d'))+' · 수신 '+date(d.At)+(auto?'':' · 일시 정지')
}
function analysis(){
 if(window.renderPlan)renderPlan();
 const x=data.get(current);if(!x)return;
 const {r,k,wins,turn,n,raw}=x;showAdjustment(x);
 $('star').textContent=stars.has(current)?'★':'☆';$('name').textContent=names.get(current);$('ticker').textContent=m==='sp'?'KRW-'+current:current+(m==='co'?'USDT':'');
 $('badge').className='badge '+tone(n);$('badge').innerHTML='<small>AI 점수</small>'+n+' / 10';
 $('basis').textContent=date(x.d.Bars.at(-1)[0],true)+' 일봉 · '+raw.toFixed(1)+' / 100'+(x.stored?' · 내장':fail.has(current)?' · 갱신 실패':'');
 const hit=arr=>arr.filter(a=>a.ok).map(a=>a.name).join(' · ')||'없음';
 $('analysis').innerHTML=`<div class="parts"><div>유사 패턴 · 45%<b>${wins*4}%</b><small>25건 중 ${wins}건 상승</small></div><div>기술 점수 · 35%<b>${k.score}점</b><small>RSI ${r.rsi?.toFixed(1)??'—'} · ${({up:'상승',side:'횡보',down:'하락'})[r.trend]}</small></div><div>전환 조건 · 20%<b>${turn}점</b><small>반등 ${r.upScore} · 하락 ${r.dnScore}</small></div></div>
 <p><b class="pos">반등 ${r.upScore}/5</b>　${hit(r.up)}</p><p><b class="neg">하락 ${r.dnScore}/5</b>　${hit(r.dn)}</p>
 <details><summary>기술 점수 5개 항목 보기</summary>${k.parts.map(t=>`<p><b>${t.cat} ${t.pts}/${t.max}</b>　${t.text||'추가 조건 없음'}</p>`).join('')}</details>`;
 const zone=x.support=ZoneMath.analyze(unpack(x.d),{tf:'day'}).zones?.filter(z=>z.low<=x.p).sort((a,b)=>b.score-a.score)[0];
 $('zone').innerHTML=zone?`일봉 지지 후보　<b>${comma(zone.low)} ~ ${comma(zone.high)}</b>　<small>${ZoneMath.reactText(zone.react)}</small>`:'일봉에서 겹치는 지지 구간이 없습니다.';renderPlan()
}
function ranked(){
 const f=+$('filter').value,q=$('query').value.trim().toUpperCase(),v=$('sort').value;
 const a=[...data.values()].sort((a,b)=>({asc:a.raw-b.raw,desc:b.raw-a.raw,gain:b.change-a.change,up:b.r.upScore-a.r.upScore,dn:b.r.dnScore-a.r.dnScore})[v]||b.raw-a.raw||a.s.localeCompare(b.s));
 return a.filter((x,i)=>{x.rank=i+1;return (!only||stars.has(x.s))&&(f<0?x.n<=-f:x.n>=f)&&(x.s+' '+names.get(x.s)).toUpperCase().includes(q)})
}
function render(){
 const a=ranked();$('count').textContent=a.length+' / '+data.size;
 $('rows').innerHTML=a.map(x=>`<button class="row ${current===x.s?'active':''}" data-s="${x.s}"><small>${x.rank}</small><strong>${stars.has(x.s)?'★ ':''}${names.get(x.s)}<small>${x.s}${x.stored?' · 내장':fail.has(x.s)?' · 이전': ''}</small></strong><span>${comma(x.p)}<small class="${color(x.change)}">${pct(x.change)}</small></span><b class="${tone(x.n)}">${x.n}</b></button>`).join('')||'<div class="pad">표시할 종목이 없습니다. 검색 조건을 바꾸거나 코드를 입력하고 추가하세요.</div>';
 $('fails').querySelector('p').textContent=[...fail.entries()].map(([s,err])=>s+' '+err).join(' / ')||'조회 오류 없음';
 $('progress').textContent=(busy?'조회 중 '+active+' / '+universe().length:'조회 완료')+' · 내장 '+[...data.values()].filter(x=>x.stored).length+' · 실패 '+fail.size;
 $('more').hidden=limit>=all.length;$('more').disabled=$('refresh').disabled=busy;
}
const universe=()=>[...new Set([...all.slice(0,limit),...extra,...stars])];
async function getBars(s,t){
 const r=await fetch('/bars?'+new URLSearchParams({m,s,tf:t}),{signal:AbortSignal.timeout(28500)});
 if(!r.ok)throw Error('시세 미수신');return await r.json()
}
function notice(t){$('notice').textContent=t;clearTimeout(timer);timer=setTimeout(()=>$('notice').textContent='',9500)}
function storeDay(s,d){
 const x=evaluate(s,d);data.set(s,x);fail.delete(s);if(current===s)analysis();render()
}
function closeStream(){if(ws){ws.onmessage=null;ws.onclose=null;ws.close();ws=null}stream=false}
function connect(id){
 if(m!=='co'||!auto||id!==generation||ws)return;
 const socket=new WebSocket('wss://fstream.binance.com/market/ws/'+current.toLowerCase()+'usdt@kline_'+tf);ws=socket;
 socket.onclose=()=>{if(ws===socket){ws=null;stream=false;showFeed()}};
 socket.onmessage=e=>{
  if(id!==generation||!auto||!selectedData||selectedData.stored)return;
  const k=JSON.parse(e.data).k;if(!k||k.s!==current+'USDT'||k.i!==tf)return;
  const d=selectedData,a=d.Bars,b=[k.t/1000,+k.o,+k.h,+k.l,+k.c,+k.v];
  if(b[0]<a.at(-1)[0])return;
  if(b[0]===a.at(-1)[0])a.pop();
  a.push(b);if(a.length>320)a.shift();d.At=d.Stamp=Math.floor(Date.now()/1000);d.Price=b[4];stream=true;
  if(Date.now()-lastTick>900){draw(d);lastTick=Date.now()}
 }
}
let fetching=0;
async function chartRefresh(id){
 if(!current||id!==generation||fetching===id)return;
 const s=current,t=tf;fetching=id;
 try{
 const d=await getBars(s,t);
 if(id!==generation)return;
 if(t==='1d')storeDay(s,d);
 if(!stream||!selectedData||Date.now()-lastTick>5000){stream=false;draw(structuredClone(d),!selectedData)}
 if(auto)connect(id);
 }catch(e){if(id===generation&&!stream){if(selectedData)showFeed();else $('feed').textContent='시세 없음';$('feed').textContent+=' · 갱신 실패, 다른 주기를 선택해 보세요.'}}
 finally{if(fetching===id)fetching=0}
}
function pick(s){
 if(!data.has(s))return;
 generation++;closeStream();current=s;selectRisk(s);loadFacts(s);analysis();render();if(window.onPick)onPick(s);
 $('tick').textContent='';selectedData=null;plotData=[];candles.setMarkers([]);$("trigger").textContent="";candles.setData([]);vol.setData([]);ma.forEach(x=>x.setData([]));$('feed').textContent='시세 조회 중…';$('ohlc').textContent='';$('price').textContent='—';
 if(tf==='1d'){const x=data.get(s);draw({...structuredClone(x.d),stored:x.stored},true)}
 chartRefresh(generation);refreshTick()
}
async function batch(){
 if(busy)return;
 busy=true;active=0;render();
 const queue=universe();
 async function worker(){
 while(queue.length){
 const s=queue.shift();
 try{const d=await getBars(s,'1d');storeDay(s,d);if(current===s&&tf==='1d'&&!stream&&auto)draw(structuredClone(d),false)}
 catch(e){fail.set(s,e.message)}
 active++;render();await new Promise(resolve=>setTimeout(resolve,320))
 }}
 await Promise.all([worker(),worker(),worker()]);busy=false;render();analysis()
}
$('rows').onclick=e=>{const row=e.target.closest('button');if(row){pick(row.dataset.s);if(innerWidth<=850)$('panel').scrollIntoView({behavior:'smooth'})}};
$('query').oninput=$('sort').onchange=$('filter').onchange=render;
$('watch').onclick=()=>{only=!only;$('watch').classList.toggle('on',only);render()};
$('star').onclick=()=>{if(stars.has(current))stars.delete(current);else stars.add(current);save();render();analysis()};
$('search').onsubmit=async e=>{
 e.preventDefault();const q=$('query').value.toUpperCase().trim();if(!q)return;
 let s=[...names.keys()].find(s=>s===q||names.get(s).toUpperCase()===q||q===s+' '+names.get(s).toUpperCase())||q;
 if(m==='fu'&&!s.endsWith('=F'))s+='=F';if(m==='co')s=s.replace(/USDT$/,'');if(m==='sp')s=s.replace(/^KRW-/,'');
 if(!({kr:/^\d{6}$/,us:/^[A-Z][A-Z0-9-]{0,9}$/,co:/^[A-Z0-9]{2,15}$/,sp:/^[A-Z0-9]{2,15}$/,fu:/^[A-Z0-9]{1,6}=F$/})[m].test(s)){notice(hint+' 형식으로 입력하세요.');return}
 try{
 if(!data.has(s)){notice(s+' 조회 중…');const d=await getBars(s,'1d');if(!names.has(s))names.set(s,s);storeDay(s,d);extra.add(s);save()}
 $('query').value='';$('filter').value=0;only=false;$('watch').classList.remove('on');notice('');pick(s)
 }catch(e){notice(s+' · '+e.message+' — 종목 코드와 연결을 확인하세요.')}
};
$('more').onclick=()=>{limit+=20;save();batch()};
$('refresh').onclick=()=>{batch();chartRefresh(generation);loadMacro()};
$('times').onclick=e=>{if(!e.target.dataset.t)return;tf=e.target.dataset.t;document.querySelectorAll('#times button').forEach(x=>x.classList.toggle('on',x.dataset.t===tf));pick(current)};
$('auto').onclick=()=>{auto=!auto;$('auto').textContent=auto?'● 자동 갱신':'Ⅱ 갱신 정지';if(!auto){$("tick").textContent="";generation++;closeStream();showFeed()}else chartRefresh(generation)};
$('report').onclick=()=>{
 const a=document.createElement('a');a.download=m+'-scores-'+date(Date.now()/1000).slice(0,10)+'.csv';
 const lines=ranked().map(x=>[x.rank,x.s,names.get(x.s),x.n,x.raw.toFixed(2),x.base.toFixed(2),(x.raw-x.base).toFixed(2),x.p,x.change.toFixed(2),x.r.upScore,x.r.dnScore,date(x.d.Bars.at(-1)[0],true),x.d.Source,x.stored?'내장':fail.has(x.s)?'갱신 실패':'조회'].join(','));
 a.href=URL.createObjectURL(new Blob(['\ufeff순위,코드,이름,AI점수,종합점수,기본점수,거시조정,일봉종가,등락률(%),반등,하락,일봉날짜,출처,상태\r\n'+lines.join('\r\n')],{type:'text/csv'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
};
async function init(){
 const list=(await (await fetch('list.json')).json())[m],seed=await (await fetch(m+'.json')).json();
 list.forEach(([s,n])=>names.set(s,n));all=[...names.keys()];for(const s of universe())if(!names.has(s))names.set(s,s);
 $('options').innerHTML=list.map(([s,n])=>`<option value="${s}">${n}</option>`).join('');
 for(const s of all)if(seed[s])data.set(s,evaluate(s,seed[s],true));
 pick(m==='fu'?'NQ=F':coinish(m)&&data.has('BTC')?'BTC':ranked()[0]?.s||all[0]);Promise.resolve(batch()).then(()=>window.afterBatch&&afterBatch());loadMacro();
 setInterval(()=>{if(auto&&!document.hidden)chartRefresh(generation)},15000);
 setInterval(()=>{if(auto&&!document.hidden)batch()},300000);
 setInterval(()=>fetch('/ping').catch(()=>notice('연결이 종료되었습니다. 점수판 실행 파일을 다시 열어 주세요.')),30000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&auto)chartRefresh(generation)})
}
let tickBusy=0;
async function refreshTick(){
 const id=generation;
 if(!id||m==='fu'||document.hidden||tickBusy===id||!auto||stream)return;
 tickBusy=id;
 try{
  const d=await getBars(current,'tick');
  if(id!==generation||!auto||stream)return;
  const age=Date.now()/1000-d.Stamp;
  const status=d.Status==='CLOSE'?'장 종료':d.Status==='DELAY'||age>60?'마지막 체결':'최근 체결';
  $('tick').textContent=d.Source+' · '+status+' '+comma(d.Price)+unit+'　'+date(d.Stamp)+' KST';
  if(!selectedData||selectedData.stored||age>60||age< -5||d.Status==='CLOSE'||d.Status==='DELAY')return;
  const b=selectedData.Bars.at(-1);
  if(tf==='1d'?date(b[0],true)!==date(d.Stamp,true):!(d.Stamp>=b[0]&&d.Stamp<b[0]+({ '1m':60,'5m':300,'30m':1800,'4h':14400 }[tf])))return;
  if(d.Stamp<(selectedData.Stamp||0))return;
  b[4]=d.Price;b[2]=Math.max(b[2],d.Price);b[3]=Math.min(b[3],d.Price);
  selectedData.Price=d.Price;draw(selectedData)
 }catch{if(id===generation)$('tick').textContent='체결가 별도 조회 불가 · 차트 공급처 기준'}
 finally{if(tickBusy===id)tickBusy=0}
}
setInterval(refreshTick,coinish(m)?3000:7000);
