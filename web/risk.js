'use strict';
const dayMs=86400000;
const applies=s=>m==='kr'||m==='us'||(m==='fu'&&['NQ=F','MNQ=F'].includes(s));
const isDerivative=m==='fu'||m==='co';
let macroSeries={},currentRisk='',observed='',riskSocket,flow=[],flowStatus='',oiTrend=null,oiGeneration=0;
const clamp=(x,b)=>Math.min(b,Math.max(-b,x)),signed=x=>(x>0?'+':'')+x.toFixed(1),iso=t=>new Date(t).toISOString().slice(0,10);
const localDay=()=>date(Date.now()/1000,true);
function nextExpiry(today,kr){
 const y=+today.slice(0,4),base=Date.parse(today);
 for(const year of [y,y+1])for(const month of [2,5,8,11]){
 const origin=Date.UTC(year,month,1),offset=((kr?4:5)-new Date(origin).getUTCDay()+7)%7;
 let t=origin+(offset+(kr?7:14))*dayMs;
 // Juneteenth or its Friday observance can fall on the scheduled US date.
 if(!kr&&month===5&&[18,19].includes(new Date(t).getUTCDate()))t-=dayMs;
 if(t>=base)return {date:iso(t),days:(t-base)/dayMs}
 }
}
function change(list,kind,today){
 const t=Date.parse(today),v=(list||[]).filter(x=>x.Date<=today&&Number.isFinite(x.Rate)),last=v.at(-1);
 if(!last)return null;
 const age=(t-Date.parse(last.Date))/dayMs,monthly=kind==='KR10';
 if(age>(monthly?95:kind==='Bok'?450:10))return null;
 let past;
 if(kind==='US10')past=v.at(-6);
 else if(monthly)past=v.at(-2);
 else past=v.filter(x=>Date.parse(x.Date)<=t-45*dayMs).at(-1);
 if(!past)return null;
 if(kind==='US10'&&t-Date.parse(past.Date)>21*dayMs||monthly&&Date.parse(last.Date)-Date.parse(past.Date)>45*dayMs)return null;
 return {rate:last.Rate,date:last.Date,bp:Math.round((last.Rate-past.Rate)*1000)/10,from:past.Date}
}
function macroInputs(src,today,kr){
 const usDate=kr&&today===localDay()?new Date().toLocaleDateString('sv-SE',{timeZone:'America/New_York'}):today;
 const rows=[['Fed','미 정책금리 상단','45일',kr?.4:1,25,5],['US10','미 국채 10년','5관측일',kr?.4:1,15,3]];
 if(kr)rows.push(['Bok','한국 기준금리','45일',.6,25,5],['KR10','한국 국채 10년','전월 대비',.6,15,3]);
 const inputs=rows.map(([key,name,window,weight,step,pts])=>{
 const val=change(src[key],key,['Fed','US10'].includes(key)?usDate:today);
 return {key,name,window,val,impact:val?-clamp(val.bp/step,2)*pts*weight:0}
 });
 const due=nextExpiry(today,kr),expiry=due.days===0?-6:due.days<=3?-3:0;
 return {inputs,due,expiry,missing:inputs.some(z=>!z.val),direction:inputs.reduce((n,z)=>n+z.impact,0)}
}
let context=macroInputs({},localDay(),m==='kr');
function reprice(x){
 if(!applies(x.s))return x;
 const {direction,expiry}=context;
 const inverse=['SOXS','SQQQ','PSQ','SH','SDS','QID','SPXU'].includes(x.s)||/인버스/.test(names.get(x.s)||'');
 const multiplier=clamp((x.r.atrPct||2.5)/2.5,1.5);
 const exposure=Math.max(.65,multiplier)*(inverse?-1:1);
 const adjustment=clamp(direction*exposure+expiry,15);
 x.raw=Math.max(0,Math.min(100,Number((x.base+adjustment).toFixed(4))));
 x.n=Math.max(1,Math.ceil(x.raw/10));x.adjustment={...context,exposure};return x
}
function showAdjustment(x){
 $('adjust').hidden=!x.adjustment;
 if(!x.adjustment)return;
 const a=x.adjustment;
 $('adjust').innerHTML='<b>기본 '+x.base.toFixed(1)+' → 조정 후 '+x.raw.toFixed(1)+'</b>　금리·채권 '+signed(a.direction*a.exposure)+' · 만기 '+signed(a.expiry)+' · 실제 반영 '+signed(x.raw-x.base)+'점<br><small>변동성 배수 '+a.exposure.toFixed(2)+' · 100점 기준 · 거시 조정 한도 ±15점'+(a.missing?' · 누락 항목 제외':'')+'</small>'
}
function showMacro(){
 const {due,inputs,expiry}=context,kr=m==='kr';
 const content=inputs.map(({key,name,window,val,impact})=>{
 const href=key==='Bok'?'https://www.bok.or.kr/portal/singl/baseRate/progress.do?dataSeCd=01&menuNo=200643':'https://fred.stlouisfed.org/series/'+({Fed:'DFEDTARU',US10:'DGS10',KR10:'IRLTLT01KRM156N'})[key];
 return '<div>'+link(name,href)+'<strong>'+(val?val.rate.toFixed(key==='KR10'?3:2)+'%　<small>'+signed(val.bp)+'bp</small>':'확인 불가')+'</strong><small>'+(val?val.date+' · '+window+' · '+signed(impact)+'점':'미수신 또는 오래된 값 · 제외')+'</small></div>'
 }).join('');
 $('economy').hidden=false;
 $('economy').innerHTML='<div class="flex"><h2>금리와 분기 동시만기</h2><small>'+(m==='fu'?'나스닥100 선물(NQ·MNQ)만 점수에 적용':kr?'한국 주식':'미국 주식')+'</small></div><div class="econgrid">'+content+'<div>네 마녀의 날 · 예상<strong>'+(due.days?'D−'+due.days:'오늘')+'</strong><small>'+due.date+' · '+signed(expiry)+'점</small></div></div>'+
 '<details><summary>점수 조정 방식과 자료 기준</summary><p>정책금리 45일 변화 25bp당 ∓5점, 10년물 금리 15bp당 ∓3점입니다. 금리 상승 시 감점하고 하락 시 가점합니다. 각 영향은 2배까지입니다. 한국은 국내 60%와 미국 40%를 적용합니다. 종목별 ATR 비율을 2.5%로 나눈 0.65~1.5배를 곱합니다. 등록된 인버스 상품은 방향을 반전합니다. 100bp는 1%p입니다.</p><p>분기 말월 '+(kr?'두 번째 목요일':'세 번째 금요일')+'을 기준으로 3일 전부터 3점, 당일 6점을 변동성 위험으로 차감합니다. 휴장과 상품별 실제 만기가 다를 수 있습니다. 수익률 검증을 거치지 않은 가정입니다. '+(macroSeries.Checked?'조회 '+date(macroSeries.Checked)+' KST':'자료 연결 실패')+'. FRED가 응답하지 않으면 미 정책금리 상단은 뉴욕 연준(EFFR 목표 범위), 미 국채 10년은 미국 재무부 일별 금리로 대신 받습니다. 한국 국채 10년(OECD 월별)은 대신할 곳이 없어 빠질 수 있습니다.</p></details>';
}
async function loadMacro(){
 if(m==='co'||m==='sp')return;
 try{const r=await fetch('/macro',{signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error();macroSeries=await r.json()}catch{macroSeries={}}
 context=macroInputs(macroSeries,localDay(),m==='kr');
 for(const x of data.values())reprice(x);
 showMacro();render();if(current)analysis()
}
setInterval(()=>{if(auto&&!document.hidden)loadMacro()},900000);
function rangeUnit(a,i){
 const v=a.slice(i-20,i);
 if(i<21)return null;
 const atr=mean(v.map((b,j)=>Math.max(b.high-b.low,Math.abs(b.high-a[i-21+j].close),Math.abs(b.low-a[i-21+j].close))));
 const volume=mean(v.map(x=>x.v));
 return atr>0&&volume>0?{atr,volume}:null
}
function squeeze(a,i){
 const unit=rangeUnit(a,i);if(!unit)return null;
 const b=a[i],move=(b.close-a[i-1].close)/unit.atr,vr=b.v/unit.volume,width=(b.high-b.low)/unit.atr;
 const spike=Math.abs(move)>=1.3&&vr>=1.5&&width>=1.4;
 return {move,vr,width,spike,description:spike?(move>0?'숏 스퀴즈 의심':'롱 스퀴즈 의심'):width>=2?'변동폭 급증':'급등락 조건 미충족'}
}
function exits(a,arrows){
 const lookup=new Map(arrows.map(x=>[x.i,x])),out=[];let pos;
 for(let i=21;i<a.length-1;i++){
 const b=a[i],sig=lookup.get(i),unit=rangeUnit(a,i);let exited=false;
 if(pos){
 const stopped=pos.long?b.low<=pos.stop:b.high>=pos.stop;
 if(stopped||sig&&pos.long!==sig.buy){
 out.push({i,time:b.time,position:pos.long?'aboveBar':'belowBar',color:'#7442ad',shape:'square',text:(pos.long?'롱':'숏')+' 청산',reason:stopped?'추적선 도달':'반대 신호',size:.7});
 exited=true;pos=null
 }else if(unit){
 pos.stop=pos.long?Math.max(pos.stop,b.close-2*unit.atr):Math.min(pos.stop,b.close+2*unit.atr)
 }}
 if(!pos&&!exited&&sig&&unit)pos={long:sig.buy,stop:b.close+(sig.buy?-2:2)*unit.atr}
 }
 return {out,pos}
}
function decorate(a,arrows){
 const marks=[...arrows],stars=arrows.filter(x=>x.important);
 for(const z of stars)marks.push({time:z.time,position:z.position,shape:'circle',text:'★',color:'#eeb400',size:0});
 const recent=stars.at(-1);
 $('starSummary').innerHTML='<b class="yellow">★</b> 중요 신호 '+stars.length+'개'+(recent?' · 최근 '+recent.text+' 후보 · '+(a.length-2-recent.i)+'봉 전 · '+recent.why+' · 거래량 '+recent.ratio.toFixed(2)+'배':'')+'<br><small>노란 별은 거래량 1.25배 이상과 종가가 봉의 상·하위 30%에 들어간 방향 일치 신호입니다.</small>';
 if(recent){
 const btn=document.createElement("button");btn.id="focusStar";btn.textContent="최근 ★로 이동";
 btn.onclick=()=>chart.timeScale().setVisibleLogicalRange({from:Math.max(-1,recent.i-32),to:Math.min(a.length+4,recent.i+22)});
 $('starSummary').append(btn)
 }
 if(isDerivative){
 const {out,pos}=exits(a,arrows);marks.push(...out);
 const z=out.at(-1);
 $('exitState').innerHTML='<b>모의 포지션　'+(pos?(pos.long?'롱':'숏')+' · 추적 청산선 '+comma(pos.stop):'대기')+'</b><br>'+(z?'최근 '+z.text+' · '+(a.length-2-z.i)+'봉 전 · '+z.reason:'청산 이력 없음')+'<p>보라색 ■는 모의 청산입니다. 신호 봉 종가에 진입한 뒤 이전 20봉 평균 진폭의 2배로 손실 제한선을 추적합니다. 다음 봉부터 선을 건드리거나 반대 신호가 나오면 종료합니다. 조회 범위에 따라 달라집니다.</p>';
 showSqueeze(a);calculate()
 }
 candles.setMarkers(marks.sort((a,b)=>a.time-b.time))
}
function showSqueeze(a){
 if(!isDerivative||!a.length)return;
 const prior=squeeze(a,a.length-2),live=squeeze(a,a.length-1);
 const flag=live?.spike?live:prior?.spike?prior:null;
 let last=null;
 for(let i=a.length-2;i>=Math.max(21,a.length-81);i--){const z=squeeze(a,i);if(z?.spike){last={...z,i};break}}
 currentRisk=flag?.description||(live?.width>=2||prior?.width>=2?'변동폭 급증':'');
 const text=(v)=>v?v.description+' · 가격 변화 '+signed(v.move)+' ATR · 거래량 '+v.vr.toFixed(2)+'배':'비교 자료 부족';
 $('volAlert').className=currentRisk?'alert':'';
 $('volAlert').innerHTML='<b>최근 봉　'+text(live)+'</b><br>직전 봉　'+text(prior)+'<br>'+(last?'최근 80봉 · '+last.description+' · '+(a.length-2-last.i)+'봉 전':'최근 80봉에 감지 이력 없음')+
 '<p>직전 20봉 평균 대비 종가 변화 1.3 ATR, 변동폭 1.4 ATR, 거래량 1.5배 이상이면 스퀴즈 가능성을 표시합니다. 최신 봉은 진행 중이거나 지연될 수 있습니다. 가격과 거래량만으로 실제 강제청산을 확인할 수 없습니다.</p>'
}
function marginPrice(entry,side,qty,multi,funds,maintenance){
 if(![entry,qty,multi,funds,maintenance].every(n=>Number.isFinite(n)&&n>0)||funds<=maintenance||![1,-1].includes(side))return null;
 return entry-side*(funds-maintenance)/(qty*multi)
}
function calculate(){
 const price=marginPrice(...['entryPrice','side','qty','multi','equity','maintenance'].map(id=>+$(id).value));
 const ref=selectedData?.Price;
 $('calcResult').textContent=price===null?'진입 가격, 수량, 계약 승수와 증거금을 입력하세요. 투입액은 유지증거금보다 커야 합니다.':price<=0?'입력 조건에서 양수인 유지증거금 도달 가격이 없습니다.':'유지증거금 도달 예상 '+comma(price)+(ref>0?' · 최근 표시가에서 '+pct((price/ref-1)*100)+((ref-price)*Number($('side').value)<=0?' · 추정 한계 도달':''):'');
}
function drawOrders(){
 if(m!=='co')return;
 const now=Date.now();flow=flow.filter(v=>v.ts>=now-300000);
 const totals=side=>flow.filter(t=>t.side===side).reduce((n,t)=>n+t.amount,0);
 const oi=oiTrend&&now-oiTrend.ts<1200000?'미결제약정 15분 변화 '+pct(oiTrend.value)+' · '+date(oiTrend.ts/1000)+' KST':'미결제약정 변화 미수신';
 $('liqFeed').innerHTML='<b>Binance 강제청산 · '+flowStatus+'</b><br>'+oi+'<br>'+(flow.length?'최근 5분 관측 '+flow.length+'건 · 롱 '+comma(totals('SELL'))+' / 숏 '+comma(totals('BUY'))+' USDT':'최근 5분 수신 기록 없음')+'<small>　연결 이후 받은 체결 스냅숏으로 거래소 전체 청산액과 다릅니다.</small>'
}
async function refreshOi(){
 if(m!=='co'||!current)return;
 const id=++oiGeneration;
 try{
 const res=await fetch('/oi?s='+encodeURIComponent(current));if(!res.ok)throw Error();
 const list=await res.json(),cur=list.at(-1),prev=list.at(-4);
 if(id===oiGeneration&&cur.Timestamp-prev.Timestamp===900000&&+prev.SumOpenInterest>0)oiTrend={ts:cur.Timestamp,value:(cur.SumOpenInterest/prev.SumOpenInterest-1)*100};
 }catch{if(id===oiGeneration)oiTrend=null}
 drawOrders()
}
function stopOrders(){
 if(riskSocket){riskSocket.onmessage=null;riskSocket.onclose=null;riskSocket.onopen=null;riskSocket.close();riskSocket=null}
}
function startOrders(){
 if(m!=='co'||!auto||riskSocket||!current)return;
 flowStatus='연결 중';drawOrders();
 const socket=new WebSocket('wss://fstream.binance.com/market/ws/'+current.toLowerCase()+'usdt@forceOrder');riskSocket=socket;
 socket.onopen=()=>{flowStatus='수신 대기';drawOrders()};
 socket.onclose=()=>{riskSocket=null;flowStatus='연결 끊김';drawOrders()};
 socket.onmessage=e=>{
 const o=JSON.parse(e.data)?.o;
 if(!o||o.s!==current+'USDT'||!(+o.z>0&&+o.ap>0&&+o.T>0)||!['BUY','SELL'].includes(o.S))return;
 if(!flow.some(z=>z.ts===+o.T&&z.side===o.S&&z.amount===o.z*o.ap))flow.push({ts:+o.T,side:o.S,amount:o.z*o.ap});
 flowStatus='수신 중';drawOrders()
 }
}
function selectRisk(s){
 currentRisk='';
 if(!isDerivative)return;
 $('risk').hidden=false;$('volAlert').textContent='조회 중…';$('exitState').textContent='';
 if(observed===s)return;
 observed=s;stopOrders();flow=[];oiTrend=null;
 $('entryPrice').value='';$('qty').value=1;$('equity').value='';$('maintenance').value='';
 $('qtyLabel').firstChild.textContent=m==='co'?'코인 수량':'계약 수';
 $('multi').value=m==='co'?1:({'NQ=F':20,'MNQ=F':2,'ES=F':50,'YM=F':5,'RTY=F':50,'GC=F':100,'SI=F':5000,'CL=F':1000,'NG=F':10000})[s]||'';
 calculate();
 if(m==='co'){refreshOi();startOrders()}else $('liqFeed').innerHTML='<strong>거래소 강제청산 집계 미제공</strong> · 선물 시세는 지연될 수 있습니다. 증거금 계산 전에 증권사의 계약 승수를 확인하세요.'
}
$('risk').addEventListener('input',calculate);
$('riskUpdate').onclick=()=>{chartRefresh(generation);refreshOi();startOrders()};
$('auto').addEventListener('click',()=>queueMicrotask(()=>{if(m!=='co')return;if(auto){startOrders();refreshOi()}else{stopOrders();flowStatus='갱신 정지';drawOrders()}}));
setInterval(()=>{if(m==='co'&&auto&&!document.hidden){startOrders();refreshOi();drawOrders()}},60000)
