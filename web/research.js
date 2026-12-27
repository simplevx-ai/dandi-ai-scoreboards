'use strict';
const equity=m==='us'||m==='kr';
const htmlSafe=x=>String(x??'—').replace(/[<>&"']/g,c=>'&#'+c.charCodeAt(0)+';');
function link(title,url){
 try{const u=new URL(url);if(u.protocol==='https:')return '<a target="_blank" rel="noreferrer" href="'+htmlSafe(u.href)+'">'+htmlSafe(title)+'</a>'}catch{}
 return htmlSafe(title)
}
$('multiple').hidden=!equity;
$('discount').onchange=()=>renderPlan();
const riskPattern=/횡령|배임|구속|기소|불공정|분식|파산|조사 착수|가이던스 하향|감사의견 거절|회계부정|해킹|유출|상장폐지|리콜|중단|사임|피소|제재|fraud|resigns?|indicted|lawsuit|hacked|breach|bankrupt|recall|investigat|cuts guidance|profit warning|outflows?/i;
const eventPattern=/대표이사|CEO|경영진|가이던스|실적|guidance|earnings|outlook|forecast/i;
const factCache=new Map();
let factsNow=null,factSymbol='',loadId=0,lastAction=null;
function signals(a){
 const marks=[];
 for(let i=21;i<a.length-1;i++){
 const bar=a[i],prior=a.slice(i-20,i),ma20=mean(a.slice(i-19,i+1).map(x=>x.close)),ma5=mean(a.slice(i-4,i+1).map(x=>x.close)),maPrev=mean(prior.map(x=>x.close)),fastPrev=mean(prior.slice(-5).map(x=>x.close)),vol20=mean(prior.map(x=>x.v));
 if(!(vol20>0&&bar.v>=vol20*.8))continue;
 const up=ma5>ma20&&fastPrev<=maPrev&&bar.close>ma20,down=ma5<ma20&&fastPrev>=maPrev&&bar.close<ma20;
 const hi=bar.close>Math.max(...prior.map(x=>x.high))&&bar.v>=vol20*1.25;
 const lo=bar.close<Math.min(...prior.map(x=>x.low))&&bar.v>=vol20*1.25;
 if(!up&&!down&&!hi&&!lo)continue;
 const buy=up||hi;
 if(marks.length&&marks.at(-1).buy===buy&&i-marks.at(-1).i<5)continue;
 const strong=bar.high>bar.low&&(buy?(bar.close-bar.low):(bar.high-bar.close))/(bar.high-bar.low)>=.7;
 const important=bar.v>=1.25*vol20&&strong;
 marks.push({i,buy,important,why:hi?'20봉 고점 돌파':lo?'20봉 저점 이탈':up?'5·20봉 상향 교차':'5·20봉 하향 교차',ratio:bar.v/vol20,time:bar.time,position:buy?'belowBar':'aboveBar',shape:buy?'arrowUp':'arrowDown',color:buy?'#ce2947':'#1767c6',text:buy?'매수':'매도'})
 }
 return marks
}
function markChart(){
 const a=plotData,arrows=signals(a),last=arrows.at(-1);
 lastAction=last;decorate(a,arrows);
 const left=last?a.length-2-last.i:0;
 $('trigger').innerHTML='<b class="pos">↑ 매수</b>　<b class="neg">↓ 매도</b>　'+(last?'<b>'+last.text+' 후보 · '+(left?left+'봉 전':'직전 봉')+'</b> · '+last.why+' · 거래량 '+last.ratio.toFixed(2)+'배':'해당 기간에 확인된 신호 없음')+'<b id="decision"></b><br><small>마지막 봉 제외 · 과거 화살표는 가격과 거래량만 적용합니다. 현재 재료는 아래에서 확인하세요.</small>';
 renderPlan()
}
function toNumber(v){
 if(v===null||v===undefined)return null;
 const n=String(v).replace(/[,배원%\s]/g,'');return n&&Number.isFinite(+n)?+n:null
}
function metrics(){
 const d=factsNow||{},q=d.Periods||[],mtr=Object.fromEntries((d.Metrics||[]).map(x=>[x.Key,x.Value]));
 const cur=q.at(-1)?.Values||{},prev=q.at(-5)?.Values||{};
 const rev=toNumber(cur['매출액']),old=toNumber(prev['매출액']),earn=toNumber(cur['당기순이익']);
 return {cur,earn,rev,growth:old>0&&rev!=null?(rev/old-1)*100:null,per:toNumber(mtr.PER),eps:toNumber(mtr.EPS),mtr}
}
function renderPlan(){
 const x=data.get(current);if(!x||!$('plan'))return;
 const f=factsNow,issues=[],unknown=[];
 if(currentRisk)issues.push(currentRisk);
 if(window.extraIssues)for(const v of extraIssues())(v.unknown?unknown:issues).push(v.text);
 if(applies(current)&&data.get(current)?.adjustment?.missing)unknown.push('일부 금리 자료 미수신');
 if(applies(current)&&data.get(current)?.adjustment?.expiry<0)issues.push('분기 동시만기 근접');
 if(x.stored||fail.has(current))unknown.push('일봉 갱신 필요');
 if(Date.now()/1000-x.d.Bars.at(-1)[0]>5*86400)unknown.push('일봉 5일 초과');
 if(!f?.News?.length)unknown.push('뉴스 미확인');
 if([...(f?.News||[]),...(f?.Reports||[])].some(v=>riskPattern.test(v.Title)))issues.push('위험 키워드 발견 · 원문 확인 필요');
 let content='';
 const r=x.r;
 if(equity){
 const {growth,earn,per,eps}=metrics();
 if(!f?.Reports?.length)unknown.push('공시 미확인');
 if(earn==null||growth==null)unknown.push('실적 비교 불가');
 if(earn!==null&&earn<=0)issues.push('최근 분기 적자 또는 이익 없음');
 if(growth!==null&&growth<=-10)issues.push('매출 전년 대비 10% 이상 감소');
 if(!(per>0&&eps>0))unknown.push('양수 PER·EPS 없음');
 const price=x.p,atr=r.atr;
 const latest=f?.Periods?.at(-1)?.Date,month=latest?.match(/(\d{4})\D(\d{2})/);
 if(!month||Date.now()-Date.UTC(+month[1],+month[2],0)>185*86400000)unknown.push('분기 기준일 재확인 필요');
 if(!(r.volRatio>0))unknown.push('거래량 확인 필요');
 else if(r.volRatio>=1.5&&x.change<-3)issues.push('하락과 거래량 급증');
 if(per>0&&eps>0&&Math.abs(eps*per/price-1)>.1)unknown.push('PER 환산가와 일봉 가격 차이 10% 초과');
 if(atr>0&&per>0&&eps>0){
 const discount=+$('discount').value;
 const cap=eps*per*(1-discount/100);
 const norm=z=>m==='kr'?Math.round(z).toLocaleString()+'원':'$'+z.toFixed(2);
 const zone=x.support;
 const hi=Math.min(price,cap,zone?.high??(price-atr)),lo=Math.max(0,hi-.5*atr,zone?.low??0);
 if(hi>0&&lo<hi){
 content='<h3>'+norm(lo)+' ~ '+norm(hi)+'</h3>최신 일봉 종가 '+norm(price)+' 대비 '+pct((hi/price-1)*100)+' 이하 · 가격 시나리오';
 }else content='PER 할인 상한 '+norm(cap)+'과 지지 구간이 겹치지 않아 매수 구간 제시를 보류합니다.';
 content+='<p>참고 상한은 EPS × 현재 PER에서 '+discount+'% 할인한 값입니다. 일봉 종가와 지지 상단 중 더 낮은 값으로 제한하고, 지지가 없으면 종가에서 ATR 1배를 뺍니다. 하단은 상한 − 0.5 ATR과 지지 하단 중 높은 값입니다. 할인율은 사용자 가정이며 적정 가치 산정이나 수익 보장이 아닙니다.</p>';
 }else content='실적이나 가격 자료가 부족해 매수 검토 금액을 계산하지 않았습니다. ETF·적자 기업에는 적용이 어려울 수 있습니다.';
 }else{
 if(!f?.EtfPrice)unknown.push('연계 ETF 미확인');
 else if(f.EtfPct<=-2)issues.push('연계 ETF 일간 2% 이상 하락');
 if(f?.EtfDate&&Date.now()-Date.parse(f.EtfDate)>5*86400000)unknown.push('ETF 시세 5일 초과');
 if(m==='co'&&(!f?.Oi||!f?.Turnover||!f?.Spread))unknown.push('호가·미결제약정 확인 필요');
 if(m==='sp'&&(!f?.Turnover||!f?.Spread))unknown.push('업비트 호가·거래대금 확인 필요');
 if(f?.Spread>(m==='sp'?.3:.1))issues.push('호가 차이 '+(m==='sp'?'0.3':'0.1')+'% 초과');
 const b=plotData.at(-2),v=mean(plotData.slice(-22,-2).map(z=>z.v));
 if(!b||!(v>0)||plotData.length<22)unknown.push('거래량 부족');
 else if(b.v/v<.6)issues.push('직전 거래량이 평균의 60% 미만');
 const fresh=lastAction&&lastAction.i===plotData.length-2&&selectedData;
 content=(fresh?lastAction.text+' 조건이 직전 봉에 발생했습니다.':'직전 봉에 새 매매 신호가 없습니다.')+'<p>직전 봉 거래량 '+(b&&v>0?(b.v/v).toFixed(2)+'배':'확인 불가')+' · ETF 가격·거래량은 관련 시장의 참고 지표입니다. 순자금 유입·유출과 다릅니다.</p>';
 }
 if(lastAction&&lastAction.i===plotData.length-2&&$('trigger').firstChild){
 const el=$('decision');if(el)el.textContent=(issues.length?' · 위험 단서 있음':unknown.length?' · 외부 검증 미완료':' · 자료 조회 완료')
 }
 const msg=issues.length?'위험 검토 · 신규 진입 보류':unknown.length?'확인 중 · 판단 보류':'자료 조회 완료 · 원문 대조 필요';
 $('plan').innerHTML='<b>'+msg+'</b><div>'+[...issues,...unknown].join(' · ')+'</div>'+content
}
function stories(list){
 if(!list?.length)return '<p>자료 없음 또는 연결 실패</p>';
 return list.map(v=>'<p>'+htmlSafe(v.Date)+'　'+(riskPattern.test(v.Title)?'<b class="pos">위험 단서 </b>':eventPattern.test(v.Title)?'<b>경영·실적 </b>':'')+link(v.Title,v.Link)+'</p>').join('')
}
function showFacts(f){
 factsNow=f;
 const metricsHTML=(f.Metrics||[]).map(v=>'<span>'+htmlSafe(v.Key)+' <b>'+htmlSafe(v.Value)+'</b></span>').join('');
 const {growth}=metrics(),periods=f.Periods||[];
 const fields=['매출액','영업이익','EBIT','EBITDA','당기순이익','영업이익률','ROE','ROA','부채비율','당좌비율','EPS','PER','PBR'].filter(k=>periods.some(p=>p.Values[k]));
 let out='<small>조회 '+date(f.At)+' KST · '+htmlSafe(current)+'</small>';
 if(equity){
 out+='<div class="tiles">'+(metricsHTML||'투자지표 미수신')+'</div><p>네이버 증권 · 분기 매출 전년 동기 대비 <b>'+(growth===null?'비교 불가':pct(growth))+'</b> · '+htmlSafe(f.Unit)+'</p>';
 if(fields.length)out+='<div class="scroll"><table><tr><th>분기 실적</th>'+periods.map(p=>'<th>'+htmlSafe(p.Date)+'</th>').join('')+'</tr>'+fields.map(k=>'<tr><th>'+k+'</th>'+periods.map(p=>'<td>'+htmlSafe(p.Values[k]||'—')+'</td>').join('')+'</tr>').join('')+'</table></div>';
 else out+='<p>분기 재무 자료를 받지 못했습니다.</p>';
 out+='<details><summary>최근 공시 · '+(m==='kr'?'네이버 증권':'SEC EDGAR')+' ('+(f.Reports?.length||0)+')</summary>'+stories(f.Reports)+'</details>';
 }else{
 out+='<p>관련 ETF　'+(f.EtfPrice?'<b>'+htmlSafe(f.Etf)+' $'+f.EtfPrice.toFixed(2)+' · '+pct(f.EtfPct)+'</b>　거래량 '+comma(f.EtfVolume)+'주 · '+htmlSafe(f.EtfDate)+' Yahoo Finance':'연결 자료 없음')+'</p>';
 if(m==='co')out+='<p>Binance · 24시간 거래대금 '+(f.Turnover?comma(Math.round(f.Turnover))+' USDT':'—')+' · 미결제약정 '+(f.Oi?comma(f.Oi):'—')+' · 호가 차이 '+(f.Spread?f.Spread.toFixed(5)+'%':'—')+'</p>';
 else if(m==='sp')out+='<p>업비트 · 24시간 거래대금 '+(f.Turnover?comma(Math.round(f.Turnover/1e8))+'억 원':'—')+' · 호가 차이 '+(f.Spread?f.Spread.toFixed(4)+'%':'—')+'</p>';
 else out+='<p>선물 유동성은 거래량으로 간접 확인합니다. 실시간 호가 깊이는 제공하지 않습니다.</p>'
 }
 out+='<details><summary>최근 뉴스 · Google 뉴스 검색 ('+(f.News?.length||0)+')</summary>'+stories(f.News)+'<small>제목의 위험 키워드에는 오탐이 있을 수 있습니다. 종목과 원문을 확인하세요.</small></details>';
 $('facts').innerHTML=out;renderPlan()
}
async function loadFacts(s,force=false){
 if(factSymbol===s&&!force)return;
 factSymbol=s;lastAction=null;factsNow=null;const id=++loadId;
 $('fundTitle').textContent=equity?'실적과 매수 검토 가격':'ETF · 유동성 · 매매 시점';
 $('facts').textContent='공개 자료 조회 중…';$('plan').textContent='';
 try{
 let f=factCache.get(s);
 if(force||!f||Date.now()/1000-f.At>300){
 // 느린 PC에서 켜자마자 요청이 몰려 시간을 넘기면 15초 뒤 한 번 더 받는다(단디 0.6)
 let res=null;
 for(const gap of[0,15000]){
  if(gap){await new Promise(r=>setTimeout(r,gap));if(id!==loadId)return}
  try{res=await fetch('/facts?'+new URLSearchParams({m,s}),{signal:AbortSignal.timeout(26000)});if(res.ok)break}catch{res=null}
 }
 if(!res||!res.ok)throw Error();f=await res.json();factCache.set(s,f)
 }
 if(id===loadId)showFacts(f)
 }catch{if(id===loadId){$('facts').textContent='조회 실패 · 인터넷과 시세 공급처를 확인하세요.';renderPlan()}}
}
$('reloadFacts').onclick=()=>loadFacts(current,true);
setInterval(()=>{if(auto&&current&&!document.hidden)loadFacts(current,true)},300000);
init().catch(e=>{notice(e.message);console.error(e)});
