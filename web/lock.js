// 단디 0.7 비밀번호 창 (서버 보안 규칙상 화면 안에 코드를 적지 않고 이 파일로 둔다)
const $=id=>document.getElementById(id);
const M={kr:'한국주식',us:'미국주식',co:'코인선물',fu:'나스닥지수선물',sp:'현물코인'};
fetch('/market',{cache:'no-store'}).then(r=>r.text()).then(m=>{$('mk').textContent=M[m]||''}).catch(()=>{});
fetch('/license',{cache:'no-store'}).then(r=>r.json()).then(L=>{
 if(L.State!=='locked'){location.reload();return}
 if(L.Ver)$('ft').textContent='v'+L.Ver+' · 무료 · 만든이 단디 · 공부용';
 if(L.Why&&L.Why!=='none')$('why').textContent=L.Text;
}).catch(()=>{});
// 엣지가 '암호 저장' 창을 띄우지 않게 form·password 칸을 쓰지 않고, 글자는 점으로 가린다
async function go(){
 const c=$('c'),b=$('b'),m=$('msg'),v=c.value.trim();
 if(!v){m.className='';m.textContent='비밀번호를 넣어 주세요.';c.focus();return}
 b.disabled=true;m.className='';m.textContent='확인하는 중…';
 try{
  const L=await (await fetch('/unlock?c='+encodeURIComponent(v),{cache:'no-store'})).json();
  if(L.Ok){m.className='ok';m.textContent=L.Text+' · 곧 열립니다';setTimeout(()=>location.reload(),1200)}
  else{m.textContent=L.Text;c.value='';c.focus()}
 }catch(x){m.textContent='확인하지 못했습니다. 프로그램을 다시 켜 주세요.'}
 finally{b.disabled=false}
}
$('b').onclick=go;
$('c').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();go()}});
