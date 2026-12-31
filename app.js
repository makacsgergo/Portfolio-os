(function(){
"use strict";
const {esc,line,spark,shade,map,dumbbell,bars,scatter,columns,dateLabel}=Charts;
const SEED=window.PORTFOLIO_SEED,KEY="portfolio_os_v2",THEME_KEY="portfolio_os_theme",CURRENCY_KEY="portfolio_os_currency";
const CURRENCIES=["USD","EUR","GBP","HUF","CHF","JPY","CAD","AUD"];
const PAGES={home:"Overview",holdings:"Holdings",analysis:"Analysis",plan:"Plan",practice:"Practice",stocks:"Stocks"};
const RANGES={"1M":"1M","3M":"3M","6M":"6M",YTD:"This year","1Y":"1Y",ALL:"All"};
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const read=k=>{try{return localStorage.getItem(k)}catch{return null}};
const write=(k,v)=>{try{localStorage.setItem(k,v);return true}catch{return false}};

/* ---------- Saved data ---------- */
// Revolut in Hungary: 0.25% with a 368 Ft minimum. The spread is an estimate. Percentages here are whole numbers.
const FEES={pct:.25,min:368,spread:.05};
function loadState(){
 let s;try{s=JSON.parse(read(KEY)||"null")}catch{s=null}
 return normalize(s||structuredClone(SEED));
}
function normalize(s){
 s.transactions=(s.transactions||[]).map(x=>{const{applied,...t}=x;return{...t,id:t.id||newId(),commission:t.commission??0}});
 s.watchlist=s.watchlist||[];s.allocation=s.allocation||[];s.manualPrices=s.manualPrices||{};
 s.paper=s.paper||null;s.fundPapers={trend:null,rotation:null,...s.fundPapers};s.journal=s.journal||[];s.fees={...FEES,...s.fees};
 return s;
}
function newId(){return Date.now().toString(36)+Math.random().toString(36).slice(2,7)}
let state=loadState(),demo=false;
function save(){if(!demo&&!write(KEY,JSON.stringify(state)))toast("This browser would not save the change. Make a backup from Holdings.")}
function changed(){save();cache.clear();render()}

/* ---------- Market data ---------- */
let prices=null,pricesFailed=false,momentum=null,funds=null,financials={},finLoaded=false,universe=[],caps={},capsAsked=false,fx={USD:1};
const cache=new Map();
const memo=(k,f)=>{if(!cache.has(k))cache.set(k,f());return cache.get(k)};
const getJson=async(url,o)=>{const r=await fetch(url,o);if(!r.ok)throw new Error(url+" "+r.status);return r.json()};
async function loadData(){
 getJson("universe.json",{cache:"no-cache"}).then(d=>{universe=d.stocks||[];cache.clear();render()}).catch(e=>console.error(e));
 loadFx();
 try{prices=await getJson("prices.json",{cache:"no-cache"})}catch(e){console.error(e);pricesFailed=true;prices={tickers:{}}}
 try{momentum=await getJson("momentum.json",{cache:"no-cache"})}catch(e){console.warn("No momentum ranking yet",e)}
 try{funds=await getJson("funds.json",{cache:"no-cache"})}catch(e){console.warn("No fund signals yet",e)}
 advancePaper();cache.clear();render();
 try{financials=await getJson("financials.json",{cache:"no-cache"});finLoaded=true;cache.clear();if(page==="stocks"||page==="analysis")render();if($("#sheet").open&&ui.sheet)openStock(ui.sheet,ui.sheetTab)}catch(e){console.error(e)}
}
async function loadFx(){
 try{const saved=JSON.parse(read("portfolio_os_fx")||"null");if(saved)fx=saved}catch{}
 try{const d=await getJson("https://api.frankfurter.dev/v1/latest?from=USD");fx={...d.rates,USD:1};write("portfolio_os_fx",JSON.stringify(fx));if(currency()!=="USD")render()}
 catch(e){console.warn("Exchange rates unavailable",e);if(wantedCurrency()!==currency())toast(`No ${wantedCurrency()} exchange rate right now, so amounts are in USD.`)}
}
async function loadCaps(){
 if(capsAsked||!universe.length)return;capsAsked=true;
 try{const s=JSON.parse(read("portfolio_os_caps")||"null");if(s&&s.day===today()){caps=s.caps;cache.clear();return updateStocks()}}catch{}
 const wanted=new Set(universe.map(x=>x.ticker));
 try{
  for(let offset=0,n=0;n<15&&offset!=null;n++){
   const p=await getJson("https://top-us-stock-tickers.zyhe.me/api/v2/tickers?limit=100&offset="+offset+"&sort=market_cap&order=desc");
   for(const x of p.items||[])if(wanted.has(x.symbol))caps[x.symbol]=Number(x.market_cap||x.marketCap||0);
   offset=(p.items||[]).length?p.next_offset:null;
  }
  write("portfolio_os_caps",JSON.stringify({day:today(),caps}));
 }catch(e){console.warn("Market cap list unavailable, using filings instead",e)}
 cache.clear();updateStocks();
}

/* ---------- Formatting. Percentages are fractions: 0.05 is 5%. ---------- */
const today=()=>{const d=new Date();return`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`};
function wantedCurrency(){const c=read(CURRENCY_KEY);return CURRENCIES.includes(c)?c:"USD"}
function currency(){const c=wantedCurrency();return fx[c]?c:"USD"}
function money(x,style){
 const c=currency(),v=(x||0)*fx[c],big=style!=="price"&&(Math.abs(v)>=1000||["HUF","JPY"].includes(c));
 return new Intl.NumberFormat("en-US",{style:"currency",currency:c,...(style==="axis"&&Math.abs(v)>=10000?{notation:"compact",maximumFractionDigits:1}:{maximumFractionDigits:big||(style==="axis"&&Math.abs(v)>=20)?0:2,minimumFractionDigits:big||(style==="axis"&&Math.abs(v)>=20)?0:2})}).format(v).replace("-","−");
}
const gain=x=>(x>0?"+":"")+money(x);
const pct=(x,d=1)=>Number.isFinite(x)?`${(x*100).toFixed(d)}%`.replace("-","−"):"—";
const spct=(x,d=1)=>Number.isFinite(x)?(x*100>=0.5*10**-d?"+":"")+pct(x,d).replace(/^−(0\.?0*%)$/,"$1"):"—";
const tone=x=>x>0?"up":x<0?"down":"";
const qty=x=>Number(x).toLocaleString("en-US",{maximumFractionDigits:4});
const usdCap=x=>!x?"—":x>=1e12?`$${(x/1e12).toFixed(2)}T`:x>=1e9?`$${(x/1e9).toFixed(1)}B`:`$${(x/1e6).toFixed(0)}M`;
const list=a=>a.length<2?a.join(""):a.slice(0,-1).join(", ")+" and "+a.at(-1);
const plural=(n,w)=>`${n} ${w}${n===1?"":"s"}`;

/* ---------- Derived numbers ---------- */
const book=()=>memo("book",()=>Calc.positions(state.transactions,prices,state.manualPrices));
const hist=()=>memo("hist",()=>Calc.history(state.transactions,prices,state.manualPrices));
const total=()=>book().open.reduce((s,p)=>s+p.value,0);
const points=t=>memo("pts"+t,()=>Calc.pricePoints(prices,t));
const BENCH={sp:{short:"S&P 500",ticker:"SPY",index:"S&P 500"},ndx:{short:"Nasdaq-100",ticker:"QQQ",index:"Nasdaq-100"}};
function bench(k=ui.bench){
 return memo("bench"+k,()=>{
  const b=BENCH[k];if(!b||!prices)return null;
  const own=points(b.ticker);if(own&&own.dates.length>100)return{...own,name:b.short,note:`${b.short} is measured by the ${b.ticker} fund's price, without its dividends.`};
  const eq=Calc.equalWeight(prices,universe.filter(u=>u.index.includes(b.index)).map(u=>u.ticker));
  return eq&&{...eq,name:`average ${b.short} stock`,note:`Compared with today's ${b.short} members, all weighted the same. That can differ from the index itself. The real index takes over after the next price update.`};
 });
}
const mixRisk=()=>memo("risk"+ui.bench,()=>Calc.risk(book().open,prices,bench()));
const info=t=>memo("u"+t,()=>universe.find(u=>u.ticker===t)||state.watchlist.find(w=>w.ticker===t)||null);
const nameOf=t=>info(t)?.name||"";
const sectorOf=t=>info(t)?.sector||"Unclassified";
function change(t,days){
 const p=points(t);if(!p||p.dates.length<2)return NaN;
 const end=p.dates.at(-1),i=days===1?p.dates.length-2:Calc.indexOnOrBefore(p.dates,Calc.shiftDate(end,-days));
 return i<0?(days>=365&&Calc.daysBetween(p.dates[0],end)>357?p.closes.at(-1)/p.closes[0]-1:NaN):p.closes.at(-1)/p.closes[i]-1;
}
const annual=(fd,name)=>{const v=fd?.metrics?.find(m=>m.name===name)?.values?.at(-1);return Number.isFinite(v)?v:NaN};
// Valuation and quality figures. Uses the last twelve months where every input covers the same period.
function facts(t){
 return memo("facts"+t,()=>{
  const fd=financials[t],p=points(t),price=p?.closes.at(-1)??NaN,hi=p?Math.max(...p.closes):NaN,lo=p?Math.min(...p.closes):NaN;
  const out={ticker:t,name:nameOf(t),sector:sectorOf(t),price,d1:change(t,1),m1:change(t,30),y1:change(t,365),hi,lo,fromHigh:price/hi-1,cap:caps[t]||NaN};
  if(!fd)return out;
  const l=fd.latest_reported||{},ttm=l.ttm||{},now=k=>ttm[k]&&ttm[k].period_end===ttm.period_end?ttm[k].value:NaN;
  const pick=(k,name)=>Number.isFinite(now(k))?now(k):annual(fd,name);
  const shares=l.metrics?.shares_outstanding?.value;
 // Filings of companies with several share classes often list only one, so check against profit per share.
  const eps=annual(fd,"Diluted EPS"),implied=Math.abs(eps)>=.2?annual(fd,"Net income")*1e3/eps:NaN;
  const count=!shares||implied>shares*1.3?implied:shares;
  if(!out.cap&&count>0&&price)out.cap=count*1e6*price;
  // Berkshire reports per class A share, which makes this figure meaningless for class B.
  if(out.cap<.05*(l.metrics?.equity?.value||0)*1e9)out.cap=NaN;
  const same=Number.isFinite(now("revenue"))&&Number.isFinite(now("operating_income"));
  out.margin=same?now("operating_income")/now("revenue"):annual(fd,"Operating margin");
  out.growth=annual(fd,"Revenue growth");out.debt=l.ratios?.debt_equity?.value??NaN;out.fcfMargin=annual(fd,"FCF margin");
  if(out.cap&&fd.currency==="USD"){
   const e=pick("net_income","Net income")*1e9,f=pick("fcf","Free cash flow")*1e9,r=pick("revenue","Revenue")*1e9;
   out.pe=e>0?out.cap/e:NaN;out.loss=e<=0;out.fcfYield=f/out.cap;out.ps=r>0?out.cap/r:NaN;
  }
  return out;
 });
}

/* ---------- Page shell ---------- */
let page="home";
const ui={range:"ALL",bench:"sp",mode:"return",mapBy:"range",sort:"value",dir:-1,scope:"watch",sector:"",q:"",view:"table",stockSort:"cap",stockDir:-1,limit:60,move:-20,amount:"",feeAmount:"",sheet:null,sheetTab:"overview",sheetRange:"1Y",metric:"Revenue",years:10,edit:null,txLimit:15};
const draws=[];
const chart=(fn,cls="",style="")=>{draws.push(fn);return `<div class="chart ${cls}" data-draw="${draws.length-1}" ${style?`style="${style}"`:""}></div>`};
function drawAll(root=document){$$("[data-draw]",root).forEach(el=>{try{draws[el.dataset.draw]?.(el)}catch(e){console.error(e);el.textContent="This chart could not be drawn."}})}
const seg=(key,opts,label)=>`<div class="seg" role="group" aria-label="${label}">${Object.entries(opts).map(([k,v])=>`<button data-set="${key}" data-value="${k}" aria-pressed="${String(ui[key])===k}">${esc(v)}</button>`).join("")}</div>`;
const benchPick=()=>`<label class="pick">Compare with <select data-set="bench">${Object.entries(BENCH).map(([k,b])=>`<option value="${k}" ${ui.bench===k?"selected":""}>${esc(b.short)}</option>`).join("")}</select></label>`;
const section=(title,sub,body,extra="")=>`<section><div class="head"><div><h2>${title}</h2>${sub?`<p>${sub}</p>`:""}</div>${extra}</div>${body}</section>`;
const figure=(label,value,note="",cls="")=>`<div><dt>${label}</dt><dd class="${cls}">${value}</dd>${note?`<p>${note}</p>`:""}</div>`;
const link=(t,inner)=>`<button class="stock" data-stock="${esc(t)}">${inner||`<b>${esc(t)}</b>`}</button>`;

function render(){
 draws.length=0;Charts.hideTip();
 $$("nav button").forEach(b=>b.dataset.page===page?b.setAttribute("aria-current","page"):b.removeAttribute("aria-current"));
 $("#currency").value=wantedCurrency();
 $("#demo").hidden=!demo;
 $("main").innerHTML=!prices?`<div class="loading">Loading prices…</div>`:(pricesFailed?`<p class="warn">Prices could not be loaded, so holdings are shown at your last trade price. Reload the page to try again.</p>`:"")+({home,holdings,analysis,plan,practice,stocks})[page]();
 drawAll();
 const months=$(".months");if(months)months.parentNode.scrollLeft=1e4;
 if(!prices)return;
 updateStocks();drawBuy();drawWhatIf();drawFee();
 if(page==="stocks")loadCaps();
}
function go(p){if(!PAGES[p])p="home";if(p===page)return render();page=p;history.replaceState(null,"","#"+p);render();scrollTo(0,0)}
const onboarding=what=>`<div class="empty"><h1>Import your trades to see ${what}.</h1>
 <p>Export the stocks account statement from Revolut and save it as CSV. Your trades stay in this browser and are never uploaded.</p>
 <div class="row"><button class="btn primary" data-do="import">Import a file</button><button class="btn" data-do="add">Add a trade</button><button class="btn" data-do="demo">Look around with example trades</button></div></div>`;

/* ---------- Overview ---------- */
function home(){
 const h=hist(),b=book();
 if(!h)return onboarding("how you're really doing")+watchStrip();
 if(!(ui.range==="ALL"||Calc.rangeStart(h.dates,ui.range)>=0))ui.range="ALL";
 const p=Calc.period(h,ui.range),bm=bench(),s=Math.max(0,p.start),dates=h.dates.slice(s);
 const bBase=bm&&Calc.closeOn(bm,dates[0]),bRet=bBase?dates.map(d=>Calc.closeOn(bm,d)/bBase-1):null;
 const ahead=bRet?(p.ret-bRet.at(-1))*100:null,top=p.contribution[0],low=p.contribution.at(-1);
 const when=ui.range==="YTD"&&p.start>=0?"this year":`since ${dateLabel(p.from,true)}`;
 const said=[`You're ${p.pl<0?"down":"up"} ${money(Math.abs(p.pl))} ${when}. Leaving out when you paid in, the return is ${spct(p.ret)}${ahead==null?"":Math.abs(ahead)<0.05?`, level with the ${esc(bm.name)}`:`, ${Math.abs(ahead).toFixed(1)} points ${ahead>0?"ahead of":"behind"} the ${esc(bm.name)}`}.`];
 if(p.pl*p.ret<0)said.push(p.pl<0?"You had more money in during the falls than during the rises, so your own result is worse.":"You had more money in during the rises than during the falls, so your own result is better.");
 if(top?.pl>0)said.push(`${esc(top.ticker)} added the most`+(low?.pl<0?`, and ${esc(low.ticker)} cost the most.`:"."));
 const day=Calc.period(h,"1D"),mw=Calc.moneyWeighted(h),same=bm?Calc.sameMoneyIn(h,bm):null,unreal=b.open.reduce((a,x)=>a+x.pl,0),all=Calc.period(h,"ALL").pl;
 const ranges=Object.fromEntries(Object.entries(RANGES).filter(([k])=>k==="ALL"||Calc.rangeStart(h.dates,k)>=0));
 const marks={};for(const t of state.transactions)if(t.type!=="DIVIDEND"&&t.date>=dates[0])(marks[t.date]??=[]).push(`${t.type==="BUY"?"Bought":"Sold"} ${t.ticker}`);
 const base=p.start<0?1:h.index[p.start];
 const series=ui.mode==="return"?[{name:"Your portfolio",color:"var(--me)",values:h.index.slice(s).map(v=>v/base-1),area:true},...(bRet?[{name:bm.name,color:"var(--other)",values:bRet,thin:true}]:[])]
  :[{name:"Portfolio value",color:"var(--me)",values:h.value.slice(s),area:true},{name:"Money you put in",color:"var(--put)",values:h.invested.slice(s),thin:true,step:true},...(same?[{name:`Same money in the ${bm.name}`,color:"var(--other)",values:same.slice(s),thin:true}]:[])];
 const stale=b.open.filter(x=>x.priceKind==="trade").map(x=>x.ticker);
 return `<div class="lead"><h1>Your portfolio is worth ${money(total())}.</h1><p>${said.join(" ")}</p></div>
 <div class="controls">${seg("range",ranges,"Period")}${seg("mode",{return:"Return",value:"Value"},"Chart shows")}${benchPick()}</div>
 <div class="keys">${series.map(x=>`<span><i class="stroke" style="background:${x.color}"></i>${esc(x.name[0].toUpperCase()+x.name.slice(1))}</span>`).join("")}<span><i class="dot trade"></i>Your trades</span></div>
 ${chart(el=>line(el,{dates,series,marks,height:innerWidth<700?250:330,zero:ui.mode==="return",label:"Portfolio "+ui.mode+" over time",fmt:ui.mode==="return"?spct:v=>money(v),tickFmt:ui.mode==="return"?v=>pct(v,Math.abs(v*100-Math.round(v*100))>1e-6?1:0):v=>money(v,"axis")}))}
 <dl class="figures">
 ${figure(ui.range==="ALL"?"Profit so far":"Profit in this period",gain(p.pl),ui.range==="ALL"?"After fees, including dividends":`${gain(all)} since you started`,tone(p.pl))}
 ${figure("Last trading day",gain(day.pl),`${spct(day.ret,2)} on ${dateLabel(day.to)}`,tone(day.pl))}
 ${figure("Still invested",gain(unreal),"Profit on what you hold now",tone(unreal))}
 ${figure("Already banked",gain(b.realized+b.dividends),`Sales ${gain(b.realized)}, dividends ${money(b.dividends)}`,tone(b.realized+b.dividends))}
 ${mw?figure("Return on your money",spct(mw.total),mw.days>=365?`${spct(mw.yearly)} a year`:"Counts when you paid in",tone(mw.total)):""}
 ${same?figure(`${BENCH[ui.bench].short} instead`,money(same.at(-1)),`Same payments. You have ${money(Math.abs(h.value.at(-1)-same.at(-1)))} ${h.value.at(-1)>=same.at(-1)?"more":"less"}`):""}
 </dl>
 ${stale.length||h.lateStart.length?`<p class="note">${stale.length?`${esc(list(stale))} ${stale.length>1?"have":"has"} no price feed, so ${stale.length>1?"they are":"it is"} valued at your last trade price. Open the stock to type in a current price. `:""}${h.lateStart.length?`Price history starts after you first bought ${esc(list(h.lateStart))}, so earlier days use your trade price.`:""}</p>`:""}
 <div class="two">
 ${section("What you own","Size shows the share of your portfolio.",chart(el=>{
   const by=ui.mapBy==="day"?Object.fromEntries(day.contribution.map(c=>[c.ticker,change(c.ticker,1)])):null;
   map(el,b.open.map(x=>{const c=by?by[x.ticker]??NaN:x.pl/x.cost;return{ticker:x.ticker,size:x.value,change:c,text:spct(c),tip:`${money(x.value)}\n${x.ticker} ${nameOf(x.ticker)}\n${pct(x.value/total())} of portfolio\n${spct(c)} ${by?"on the last trading day":"against what you paid"}`}}),{height:innerWidth<700?300:380,limit:by?.05:.5})},"map"),
   seg("mapBy",{range:"Since bought",day:"Last day"},"Colour shows"))}
 ${section("What moved it",`Profit or loss from each stock ${when}.`,p.contribution.length?bars(trim(p.contribution).map(c=>({name:c.ticker,value:c.pl,stock:!c.rest})),gain):`<p class="muted">Nothing has changed in this period.</p>`)}
 </div>
 ${section("Month by month","Return each month, with deposits left out.",monthGrid(h,bm))}
 ${watchStrip()}
 ${bm?`<p class="note">${esc(bm.note)} ${currency()!=="USD"?`Amounts are converted from US dollars at today's rate, so currency gains and losses are not included.`:""}</p>`:""}`;
}
function trim(rows,n=10){
 if(rows.length<=n)return rows;
 const keep=[...rows].sort((a,b)=>Math.abs(b.pl)-Math.abs(a.pl)).slice(0,n-1),rest=rows.filter(r=>!keep.includes(r));
 return[...keep.sort((a,b)=>b.pl-a.pl),{ticker:"Others",pl:rest.reduce((s,r)=>s+r.pl,0),rest:true}];
}
function monthGrid(h,bm){
 const mine=Object.fromEntries(Calc.monthly(h.dates,h.index).map(m=>[m.month,m.ret]));let other={};
 if(bm){const c=h.dates.map(d=>Calc.closeOn(bm,d));other=Object.fromEntries(Calc.monthly(h.dates,c,c[0]).map(m=>[m.month,m.ret]))}
 const years=[...new Set(h.dates.map(d=>d.slice(0,4)))],names=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
 const row=(label,src,y,cls)=>{let g=1,any=false;const cells=names.map((_,i)=>{const v=src[`${y}-${String(i+1).padStart(2,"0")}`];if(v==null)return"<td></td>";any=true;g*=1+v;const c=shade(v,.15);return cls?`<td>${spct(v)}</td>`:`<td style="background:${c.bg};color:${c.ink}">${spct(v)}</td>`}).join("");
  return any?`<tr class="${cls}"><th scope="row">${label}</th>${cells}<td class="sum">${spct(g-1)}</td></tr>`:""};
 return `<div class="scroll"><table class="months"><thead><tr><th></th>${names.map(n=>`<th scope="col">${n}</th>`).join("")}<th scope="col">Year</th></tr></thead><tbody>${years.map(y=>row(y,mine,y,"")+(bm?row(esc(bm.name),other,y,"vs"):"")).join("")}</tbody></table></div>`;
}
function watchStrip(){
 const rows=state.watchlist.map(w=>({...w,d1:change(w.ticker,1)})).sort((a,b)=>(Number.isFinite(b.d1)?Math.abs(b.d1):-1)-(Number.isFinite(a.d1)?Math.abs(a.d1):-1)).slice(0,8);
 return rows.length?section("On your watchlist","Biggest moves on the last trading day.",`<div class="watch">${rows.map(w=>`<button data-stock="${esc(w.ticker)}"><span><b>${esc(w.ticker)}</b><small>${esc(w.name)}</small></span>${spark(points(w.ticker)?.closes.slice(-63))}<span class="num ${tone(w.d1)}">${spct(w.d1)}</span></button>`).join("")}</div>`,`<button class="btn" data-do="watchlist">See all ${state.watchlist.length}</button>`):"";
}

/* ---------- Holdings ---------- */
const HOLD_COLS={ticker:["Stock",p=>p.ticker],spark:["Past 3 months",null],price:["Price",p=>p.price],day:["Last day",p=>p.day],avg:["Average paid",p=>p.avg],value:["Value",p=>p.value],pl:["Profit",p=>p.pl],ret:["Return",p=>p.ret],weight:["Share",p=>p.value]};
function holdings(){
 const b=book();
 if(!state.transactions.length)return onboarding("your holdings");
 const t=total(),rows=b.open.map(p=>({...p,day:change(p.ticker,1)})),get=(HOLD_COLS[ui.sort]||HOLD_COLS.value)[1];
 rows.sort((x,y)=>cmp(get(x),get(y))*ui.dir);
 const tx=[...state.transactions].sort((x,y)=>-Calc.byTime(x,y)),closed=b.closed.filter(p=>p.realized||p.dividends);
 return `<div class="lead"><h1>${plural(b.open.length,"holding")}, worth ${money(t)}.</h1></div>
 <div class="controls"><button class="btn primary" data-do="add">Add a trade</button><button class="btn" data-do="import">Import a file</button><button class="btn" data-do="backup">Save a backup</button><button class="btn" data-do="restore">Restore a backup</button></div>
 <div class="scroll"><table><thead><tr>${Object.entries(HOLD_COLS).map(([k,[n,f]])=>head(k,n,f,"sort","dir")).join("")}</tr></thead><tbody>${rows.map(p=>`<tr data-stock="${esc(p.ticker)}">
 <td>${link(p.ticker,`<b>${esc(p.ticker)}</b><small>${esc(nameOf(p.ticker))}</small>`)}</td><td>${spark(points(p.ticker)?.closes.slice(-63))}</td>
 <td>${money(p.price,"price")}${p.priceKind==="close"?"":`<small>${p.priceKind==="manual"?"typed in":"last trade"}</small>`}</td><td class="${tone(p.day)}">${spct(p.day)}</td><td>${money(p.avg,"price")}<small>${qty(p.shares)} share${p.shares===1?"":"s"}</small></td>
 <td>${money(p.value)}</td><td class="${tone(p.pl)}">${gain(p.pl)}</td><td class="${tone(p.ret)}">${spct(p.ret/100)}</td><td>${pct(p.value/t)}</td></tr>`).join("")}</tbody></table></div>
 ${closed.length?section("Sold","Stocks you no longer hold.",`<div class="scroll"><table class="short"><thead><tr><th>Stock</th><th>Profit from sales</th><th>Dividends</th></tr></thead><tbody>${closed.map(p=>`<tr data-stock="${esc(p.ticker)}"><td>${link(p.ticker)}</td><td class="${tone(p.realized)}">${gain(p.realized)}</td><td>${money(p.dividends)}</td></tr>`).join("")}</tbody></table></div>`):""}
 ${section("Trades","Select a trade to change or delete it.",`<div class="scroll"><table class="short"><thead><tr><th>Date</th><th>Stock</th><th>Type</th><th>Quantity</th><th>Price</th><th>Fee</th><th>Total</th></tr></thead><tbody>${tx.slice(0,ui.txLimit).map(x=>`<tr data-trade="${esc(x.id)}"><td><button class="stock" data-trade="${esc(x.id)}">${dateLabel(x.date,true)}</button></td><td>${esc(x.ticker)}</td><td>${{BUY:"Buy",SELL:"Sell",DIVIDEND:"Dividend"}[x.type]||esc(x.type)}</td><td>${x.qty&&x.type!=="DIVIDEND"?qty(x.qty):"—"}</td><td>${x.type==="DIVIDEND"?"—":money(x.price,"price")}</td><td>${x.commission?money(x.commission):"—"}</td><td>${money(x.type==="DIVIDEND"?Calc.dividendAmount(x):x.qty*x.price)}</td></tr>`).join("")}</tbody></table></div>${tx.length>ui.txLimit?`<button class="btn more" data-do="moretx">Show all ${tx.length} trades</button>`:""}`)}`;
}
const cmp=(a,b)=>typeof a==="string"?-a.localeCompare(b):(Number.isFinite(a)?a:-Infinity)>(Number.isFinite(b)?b:-Infinity)?1:a===b?0:-1;
function head(k,n,f,sort,dir){return f?`<th aria-sort="${ui[sort]===k?(ui[dir]<0?"descending":"ascending"):"none"}"><button data-sort="${k}" data-kind="${sort}">${n}</button></th>`:`<th>${n}</th>`}

/* ---------- Analysis ---------- */
function analysis(){
 const b=book();if(!b.open.length)return onboarding("the risk you're taking");
 const r=mixRisk(),bm=bench(),t=total(),eff=Calc.effectiveHoldings(b.open);
 const sectors={};for(const p of b.open)sectors[sectorOf(p.ticker)]=(sectors[sectorOf(p.ticker)]||0)+p.value;
 const sec=Object.entries(sectors).sort((a,c)=>c[1]-a[1]);
 const spread=section("How spread out you are",`Your ${plural(b.open.length,"holding")} spread risk like ${eff.toFixed(1)} equal-sized ones would. The largest is ${pct(b.open[0].value/t,0)} of your money.`,`<div class="sectors">${sec.map(([n,v])=>`<div><span>${esc(n)}</span><div><i style="width:${v/sec[0][1]*100}%"></i></div><b>${pct(v/t,0)}</b></div>`).join("")}</div>`);
 if(!r?.items)return `<div class="lead"><h1>Not enough price history to measure risk yet.</h1><p>Risk needs about three months of daily prices for at least one stock you hold.</p></div>${spread}`;
 const big=[...r.items].sort((a,c)=>c.share-a.share),top=big[0],gap=r.coverage<.995?` This covers ${pct(r.coverage,0)} of your portfolio. ${esc(list(r.missing))} ${r.missing.length>1?"have":"has"} too little price history.`:"";
 const cm=r.items.map((x,i)=>i).slice(0,12),pairs=[];cm.forEach(i=>cm.forEach(k=>{if(k>i)pairs.push([r.corr[i][k],r.items[i].ticker,r.items[k].ticker])}));pairs.sort((a,c)=>c[0]-a[0]);
 const q=b.open.map(p=>({...facts(p.ticker),w:p.value/t})),grown=q.filter(x=>Number.isFinite(x.growth)).sort((a,c)=>c.growth-a.growth),gw=grown.reduce((s,x)=>s+x.w,0);
 let half=0;const mid=grown.find(x=>(half+=x.w)>=gw/2);
 return `<div class="lead"><h1>Your mix moves ${r.beta.toFixed(1)} times as much as the ${esc(bm.name)}.</h1><p>${esc(top.ticker)} is ${pct(top.weight,0)} of the money and ${pct(top.share,0)} of the risk. Everything on this page looks at what you hold today over the past year, not at your own trades.${gap}</p></div>
 <div class="controls">${benchPick()}</div>
 <dl class="figures">
 ${figure("Typical yearly swing",pct(r.vol,0),`${pct(r.bench.vol,0)} for the ${esc(bm.name)}`)}
 ${figure("Deepest fall",pct(r.drawdown.worst),`${dateLabel(r.dates[r.drawdown.from])} to ${dateLabel(r.dates[r.drawdown.to])}`,"down")}
 ${figure("Below its peak now",pct(Math.abs(r.drawdown.now)),`${pct(Math.abs(r.bench.drawdown.now))} for the ${esc(bm.name)}`)}
 ${figure("Worst day",pct(r.worstDay),`Best day ${spct(r.bestDay)}`,"down")}
 </dl>
 ${section("Falls from the peak","How far below its previous high today's mix would have been.",`<div class="keys"><span><i class="stroke" style="background:var(--me)"></i>Today's mix</span><span><i class="stroke" style="background:var(--other)"></i>${esc(bm.name[0].toUpperCase()+bm.name.slice(1))}</span></div>`+chart(el=>line(el,{dates:r.dates,series:[{name:"Today's mix",color:"var(--me)",values:r.drawdown.line,area:true},{name:bm.name,color:"var(--other)",values:r.bench.drawdown.line,thin:true}],zero:true,height:240,fmt:pct,tickFmt:v=>pct(v,0),label:"Fall from peak over the past year"})))}
 <div class="two">
 ${section("Money against risk","A filled dot far to the right means the stock carries more risk than its size suggests.",dumbbell(big.slice(0,12).map(x=>({name:x.ticker,a:x.weight,b:x.share})),{a:"Share of money",b:"Share of risk",fmt:v=>pct(v,0)}))}
 ${section("Return against swings","Higher is better. Further left is calmer.",chart(el=>scatter(el,[...r.items.map(x=>({name:x.ticker,x:x.vol,y:x.ret,tip:`${x.ticker} ${nameOf(x.ticker)}\nReturn ${spct(x.ret)}\nYearly swing ${pct(x.vol,0)}\nDeepest fall ${pct(x.drawdown,0)}`})),{name:"Your mix",x:r.vol,y:r.ret,kind:"me",tip:`Your mix\nReturn ${spct(r.ret)}\nYearly swing ${pct(r.vol,0)}`},{name:BENCH[ui.bench].short,x:r.bench.vol,y:r.bench.ret,kind:"other",tip:`${bm.name}\nReturn ${spct(r.bench.ret)}\nYearly swing ${pct(r.bench.vol,0)}`}],{height:380,xFmt:v=>pct(v,0),yFmt:v=>pct(v,0),xName:"Typical yearly swing",label:"Past-year return against yearly swing for each holding"})))}
 </div>
 <div class="two">${section("If the market moves",`A rough estimate from how each stock has followed the ${esc(bm.name)}. Real falls are often worse.`,`<div class="whatif"><label for="move">Market moves <output id="moveOut"></output></label><input id="move" type="range" min="-40" max="40" step="5" value="${ui.move}"><div id="whatif"></div></div>`)}${spread}</div>
 ${cm.length>1?section("Stocks that move together",`${esc(pairs[0][1])} and ${esc(pairs[0][2])} move together the most. 1 means in step, and 0 means unrelated.`,`<div class="scroll"><table class="corr"><thead><tr><th></th>${cm.map(i=>`<th scope="col">${esc(r.items[i].ticker)}</th>`).join("")}</tr></thead><tbody>${cm.map(i=>`<tr><th scope="row">${esc(r.items[i].ticker)}</th>${cm.map(k=>{if(i===k)return'<td class="self"></td>';const v=r.corr[i][k];return `<td class="${v>.55?"strong":""}" style="background:color-mix(in srgb,var(--me) ${Math.round(Math.max(0,v)*85)}%,var(--well))" data-tip="${v.toFixed(2)}\n${esc(r.items[i].ticker)} and ${esc(r.items[k].ticker)}">${v.toFixed(1).replace("-0.0","0.0").replace("-","−")}</td>`}).join("")}</tr>`).join("")}</tbody></table></div>`):""}
 ${section("The businesses you own",!finLoaded?"Loading company figures…":gw>0?`Half of your money is in companies whose sales changed by ${spct(mid.growth,0)} or better in the last fiscal year.${gw<.995?` Figures cover ${pct(gw,0)} of your portfolio.`:""}`:"No company figures for these stocks yet.",qualityTable(q))}`;
}
const peText=x=>x.loss?"Loss":Number.isFinite(x.pe)?x.pe>=1000?">1,000":x.pe.toFixed(x.pe<100?1:0):"—";
const qualityTable=q=>`<div class="scroll"><table><thead><tr><th>Stock</th><th>Sales growth</th><th>Operating margin</th><th>Free cash flow yield</th><th>Price to earnings</th><th>Debt to equity</th></tr></thead><tbody>${q.map(x=>`<tr data-stock="${esc(x.ticker)}"><td>${link(x.ticker)}</td><td class="${tone(x.growth)}">${spct(x.growth,0)}</td><td class="${x.margin<0?"down":""}">${pct(x.margin,0)}</td><td class="${x.fcfYield<0?"down":""}">${pct(x.fcfYield)}</td><td>${peText(x)}</td><td>${Number.isFinite(x.debt)?x.debt.toFixed(2):"—"}</td></tr>`).join("")}</tbody></table></div>`;
function drawWhatIf(){
 const el=$("#whatif"),r=mixRisk();if(!el||!r?.items)return;
 const m=ui.move/100,covered=total()*r.coverage,rows=r.items.map(x=>({name:x.ticker,value:Math.max(-1,x.beta*m)*x.weight*covered,stock:true})),sum=rows.reduce((s,x)=>s+x.value,0);
 $("#moveOut").textContent=spct(m,0);
 rows.sort((a,b)=>Math.abs(b.value)-Math.abs(a.value));
 el.innerHTML=`<p class="big ${tone(sum)}">${gain(sum)} <span>about ${spct(covered?sum/covered:0,0)} on ${money(covered)}</span></p>${m?bars(rows.slice(0,8),gain):""}`;
}

/* ---------- Plan ---------- */
function plan(){
 const b=book(),t=total(),targets=state.allocation,sum=targets.reduce((s,x)=>s+(Number(x.pct)||0),0),held=Object.fromEntries(b.open.map(p=>[p.ticker,p.value]));
 const off=b.open.filter(p=>!targets.some(x=>x.ticker===p.ticker));
 const bm=bench(),back=prices&&bm&&targets.length?memo("back"+ui.bench,()=>Calc.risk(targets.map(x=>({ticker:x.ticker,value:Number(x.pct)||0})),prices,bm)):null;
 return `<div class="lead"><h1>Decide where new money goes.</h1><p>Enter an amount and it is split to bring you closer to your targets. Nothing gets sold.</p></div>
 <div class="amount"><label for="amount">New money</label><span><input id="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(ui.amount)}"><b>${currency()}</b></span></div>
 <div class="scroll"><table class="plan"><thead><tr><th>Stock</th><th>Target</th><th>${t?"Now and target":""}</th><th>Buy</th><th>Shares</th><th><span class="sr">Remove</span></th></tr></thead><tbody>${targets.map((x,i)=>{const now=t?(held[x.ticker]||0)/t:0,want=sum?x.pct/sum:0,max=Math.max(.01,...targets.map(y=>Math.max(sum?y.pct/sum:0,t?(held[y.ticker]||0)/t:0)));
  return `<tr><td>${link(x.ticker,`<b>${esc(x.ticker)}</b><small>${esc(nameOf(x.ticker))}</small>`)}</td><td><span class="pctin"><input type="number" min="0" max="100" step="1" value="${Number(x.pct)||0}" data-target="${i}" aria-label="Target for ${esc(x.ticker)}">%</span></td>
  <td>${t?`<div class="goal" data-tip="${pct(now)} now\n${pct(want)} target"><i style="width:${now/max*100}%"></i><u style="left:${want/max*100}%"></u></div>`:""}</td><td data-buy="${i}">—</td><td data-shares="${i}">—</td><td><button class="x" data-untarget="${i}" aria-label="Remove ${esc(x.ticker)}">×</button></td></tr>`}).join("")}</tbody></table></div>
 <form class="controls addrow" id="addTarget"><input name="t" list="tickers" placeholder="Ticker" aria-label="Ticker to add" autocomplete="off"><button class="btn">Add to plan</button>${tickerList()}<span class="${Math.abs(sum-100)<.01?"muted":"warntext"}">${Math.abs(sum-100)<.01?"Targets add up to 100%.":`Targets add up to ${+sum.toFixed(1)}%, so they are scaled to 100%.`}</span></form>
 ${off.length?`<p class="note">${esc(list(off.map(p=>p.ticker)))} ${off.length>1?"are":"is"} not in the plan and ${off.length>1?"get":"gets"} no new money.</p>`:""}
 ${back?.items?section("This plan over the past year",`${spct(back.ret)} against ${spct(back.bench.ret)} for the ${esc(bm.name)}, with a deepest fall of ${pct(back.drawdown.worst,0)}. You chose these stocks knowing how they did, so expect less from the future.`,`<div class="keys"><span><i class="stroke" style="background:var(--me)"></i>Your plan</span><span><i class="stroke" style="background:var(--other)"></i>${esc(bm.name[0].toUpperCase()+bm.name.slice(1))}</span></div>`+chart(el=>line(el,{dates:back.dates,series:[{name:"Your plan",color:"var(--me)",values:back.curve.map(v=>v-1),area:true},{name:bm.name,color:"var(--other)",values:back.benchCurve.map(v=>v-1),thin:true}],zero:true,height:260,fmt:spct,tickFmt:v=>pct(v,0),label:"Plan return over the past year"}))+(back.missing.length?`<p class="note">Left out for too little price history: ${esc(list(back.missing))}. The other targets are scaled up to cover ${back.missing.length>1?"them":"it"}.</p>`:""),benchPick()):""}`;
}
function drawBuy(){
 const amount=Math.max(0,parseNumber(ui.amount))/fx[currency()],rows=Calc.buyPlan(book().open,state.allocation,amount);
 state.allocation.forEach((x,i)=>{const r=rows[i],p=points(x.ticker)?.closes.at(-1),b=$(`[data-buy="${i}"]`),s=$(`[data-shares="${i}"]`);if(!b)return;
  const buy=amount&&r?r.buy:0;b.innerHTML=buy>0.005?`<b>${money(buy)}</b>`:"—";s.textContent=buy>0.005&&p?qty(buy/p):"—"});
}
const tickerList=()=>`<datalist id="tickers">${universe.map(u=>`<option value="${esc(u.ticker)}">${esc(u.name)}</option>`).join("")}</datalist>`;

/* ---------- Practice ---------- */
// The minimum fee is set in forints. 350 is only a stand-in until exchange rates load.
const orderFee=()=>({pct:state.fees.pct/100,spread:state.fees.spread/100,min:state.fees.min/(fx.HUF||350)});
const forint=x=>Math.round(x).toLocaleString("en-US")+" Ft";
function advancePaper(){
 if(demo)return;
 let moved=false;
 if(state.paper&&momentum){const p=Practice.update(state.paper,momentum,prices,orderFee());moved=p!==state.paper;state.paper=p}
 for(const k of["trend","rotation"])if(state.fundPapers[k]&&funds?.dates?.length){const p=Practice.updateFunds(state.fundPapers[k],funds,orderFee());moved||=p!==state.fundPapers[k];state.fundPapers[k]=p}
 if(moved)save();
}
const longMonth=d=>new Date(d+"T12:00:00").toLocaleDateString("en-GB",{month:"long",year:"numeric"});
function practice(){
 return `<div class="lead"><h1>Try swing trading with pretend money.</h1><p>Most strategies I tested did worse than simply holding the S&amp;P 500 after Revolut's fees. Use this page to test ideas before any real money goes in.</p></div>
 ${trendSection()}${rotationSection()}${paperSection()}${feeSection()}${journalSection()}`;
}
const startForm=k=>`<form class="amount startpaper" data-kind="${k}"><label for="paper-${k}">Pretend money</label><span><input id="paper-${k}" name="amount" inputmode="decimal" autocomplete="off" placeholder="0"><b>${currency()}</b></span><button class="btn primary">Start</button></form>`;
const stopButton=k=>`<button class="btn" data-do="stop${k}">Stop and clear</button>`;
// Value, chart, holdings and orders of one paper portfolio.
function paperResult(p,name,what,cell){
 const last=p.log.at(-1),ret=last.value/p.capital-1,b=last.bench/p.capital-1,gap=(ret-b)*100,fees=p.trades.reduce((s,t)=>s+t.fee,0),rows=[...p.positions].sort((x,y)=>y.qty*y.last-x.qty*x.last);
 const past=[...p.trades].reverse().slice(0,40);
 return `<p class="big ${tone(ret)}">${money(last.value)} <span>${spct(ret)} since ${dateLabel(p.start,true)}, ${Math.abs(gap)<.05?"level with":`${Math.abs(gap).toFixed(1)} points ${gap>0?"ahead of":"behind"}`} the S&amp;P 500</span></p>
 ${p.log.length>1?`<div class="keys"><span><i class="stroke" style="background:var(--me)"></i>Paper portfolio</span><span><i class="stroke" style="background:var(--other)"></i>S&amp;P 500</span></div>`+chart(el=>line(el,{dates:p.log.map(x=>x.date),series:[{name:"Paper portfolio",color:"var(--me)",values:p.log.map(x=>x.value/p.capital-1),area:true},{name:"S&P 500",color:"var(--other)",values:p.log.map(x=>x.bench/p.capital-1),thin:true}],zero:true,height:260,fmt:spct,tickFmt:v=>pct(v,Math.abs(v*100-Math.round(v*100))>1e-6?1:0),label:`${name} return against the S&P 500`})):`<p class="muted">The chart starts after the next trading day.</p>`}
 <dl class="figures">${figure("Started with",money(p.capital))}${figure("Fees so far",money(fees),`${pct(fees/p.capital)} of the starting money`)}${figure("S&amp;P 500 instead",money(last.bench),"Same money, one buying fee")}${figure("Deepest fall",pct(Calc.drawdown(p.log.map(x=>x.value)).worst),"Judge it after a year at the earliest")}</dl>
 ${rows.length?`<div class="scroll"><table class="short"><thead><tr><th>${what}</th><th>Bought</th><th>Value</th><th>Return after buying fee</th></tr></thead><tbody>${rows.map(x=>`<tr ${what==="Stock"?`data-stock="${esc(x.ticker)}"`:""}><td>${cell(x.ticker)}</td><td>${dateLabel(x.since,true)}</td><td>${money(x.qty*x.last)}</td><td class="${tone(x.qty*x.last-x.cost)}">${spct(x.qty*x.last/x.cost-1)}</td></tr>`).join("")}</tbody></table></div>`:""}
 ${p.cash>.02*last.value?`<p class="read">${money(p.cash)} is waiting in cash, which earns nothing here.</p>`:""}
 ${past.length?`<details><summary>Pretend orders</summary><div class="scroll"><table class="short"><thead><tr><th>Date</th><th>Order</th><th>Value</th><th>Fee</th></tr></thead><tbody>${past.map(t=>`<tr><td>${dateLabel(t.date,true)}</td><td>${t.type==="BUY"?"Buy":"Sell"} ${esc(t.ticker)}</td><td>${money(t.qty*t.price)}</td><td>${money(t.fee)}</td></tr>`).join("")}</tbody></table></div></details>`:""}`;
}
const fundName=t=>funds?.names?.[t]||t;
const fundCell=t=>`<b>${esc(t)}</b><small>${esc(fundName(t))}</small>`;
const FUND_NOTE="Prices are from Milan, turned into dollars, with payouts counted as reinvested. Orders fill at the close of the trading day after a signal. Check that Revolut offers a fund before relying on it.";
function trendSection(){
 const title="Trend rule",sub="Buys a European S&amp;P 500 fund (CSSPX) when it closes more than 2% above its 200-day average. Sells to cash when it closes more than 2% below.";
 const t=funds?.trend,last=t?.changes?.at(-1),g=Practice.trendGap(funds);
 if(!last||!g.gaps.length)return section(title,sub,`<p class="muted">The first signal arrives with the next price update.</p>`);
 const p=state.fundPapers.trend,gap=g.gaps.at(-1),from=Math.max(0,g.dates.length-253),dates=g.dates.slice(from),fresh=last.signal===funds.dates.at(-1);
 const now=`<p class="big">${last.hold?fresh?"Buy":"Hold":fresh?"Sell":"Stay in cash"} <span>${fresh?"New signal at the":"Since the signal on"} ${dateLabel(last.signal,true)}${fresh?" close":""}. The fund is ${pct(Math.abs(gap))} ${gap<0?"below":"above"} its average, and ${last.hold?"the rule sells at 2% below":"the rule buys at 2% above"}.</span></p>
 <div class="keys"><span><i class="stroke" style="background:var(--me)"></i>Distance from the 200-day average</span><span><i class="stroke dash"></i>Buy above +2%, sell below −2%</span></div>${chart(el=>line(el,{dates,series:[{name:"from the average",color:"var(--me)",values:g.gaps.slice(from)}],refs:[{value:.02},{value:-.02}],zero:true,height:220,fmt:spct,tickFmt:v=>pct(v,0),label:"S&P 500 fund's distance from its 200-day average over the past year"}))}
 <details><summary>Past signals</summary><div class="scroll"><table class="short"><thead><tr><th>Date</th><th>Signal</th></tr></thead><tbody>${[...t.changes].reverse().slice(0,20).map(c=>`<tr><td>${dateLabel(c.signal,true)}</td><td>${c.hold?"Buy":"Sell"}</td></tr>`).join("")}</tbody></table></div></details>`;
 return section(title,sub,`${now}${p?`<h3>Paper portfolio</h3>${paperResult(p,"Trend rule","Fund",fundCell)}`:startForm("trend")}
 <p class="note">In my test from 2008 to 2025, this returned 9.9% a year after fees, against 10.9% for holding the fund. Its worst fall was 24% instead of 52%. ${FUND_NOTE}</p>`,p?stopButton("trend"):"");
}
function rotationSection(){
 const title="Fund rotation",sub="Holds up to four of ten European funds. At each month end it picks the four with the best 3, 6 and 12-month returns, and leaves out any below its 200-day average.";
 const m=funds?.months?.at(-1),now=funds?.now;
 if(!m||!now)return section(title,sub,`<p class="muted">The first ranking arrives with the next price update.</p>`);
 const p=state.fundPapers.rotation,yes=t=>m.picks.includes(t),next=t=>now.picks.includes(t),empty=4-m.picks.length,buys=now.picks.filter(t=>!yes(t)),sells=m.picks.filter(t=>!next(t)&&!now.missing.includes(t)),names=a=>a.map(fundName).map(esc).join(", ");
 const table=`<p class="read"><b>From the ${dateLabel(m.signal,true)} signal:</b> ${m.picks.length?names(m.picks):"no funds"}${empty?`, with ${empty} of 4 places in cash`:""}.</p>
 <p class="read"><b>If the month ended now:</b> ${buys.length||sells.length?[buys.length?"buy "+names(buys):"",sells.length?"sell "+names(sells):""].filter(Boolean).join("; "):"no change"}.</p>
 <details ${p?"":"open"}><summary>Ranking on ${dateLabel(now.signal,true)}</summary><div class="scroll"><table class="short"><thead><tr><th>Fund</th><th>Held this month</th><th>3 months</th><th>6 months</th><th>12 months</th><th>Above average</th></tr></thead><tbody>${now.ranks.map(r=>`<tr><td>${fundCell(r.fund)}</td><td>${yes(r.fund)?"Yes":"No"}</td>${["r3","r6","r12"].map(k=>`<td class="${tone(r[k])}">${spct(r[k])}</td>`).join("")}<td>${r.above?"Yes":"No"}</td></tr>`).join("")}</tbody></table></div>${now.missing.length?`<p class="note">No recent prices for ${names(now.missing)}.</p>`:""}</details>`;
 return section(title,sub,`${p?paperResult(p,"Fund rotation","Fund",fundCell):startForm("rotation")}${table}
 <p class="note">This is an experiment. In my test from 2008 to 2025 it returned 7.0% a year after fees, against 10.9% for holding the S&amp;P 500, with a worst fall of 22% instead of 52%. ${FUND_NOTE}</p>`,p?stopButton("rotation"):"");
}
function paperSection(){
 const p=state.paper,m=momentum?.months?.at(-1),title="Momentum paper portfolio",sub="Holds 10 S&amp;P 500 stocks with the best 12-month return, not counting the latest month. Once a month it sells what has dropped out of the top 20 and refills from the top 10.";
 if(!m)return section(title,sub,`<p class="muted">The first ranking arrives with the next price update.</p>`);
 const stockCell=t=>link(t,`<b>${esc(t)}</b><small>${esc(nameOf(t))}</small>`);
 const ranks=`<details ${p?"":"open"}><summary>Ranking for ${longMonth(m.trade)}</summary><div class="scroll"><table class="short"><thead><tr><th>Stock</th><th>Place</th><th>12-month return</th></tr></thead><tbody>${m.ranks.slice(0,Practice.SLOTS).map((r,i)=>`<tr data-stock="${esc(r.ticker)}"><td>${stockCell(r.ticker)}</td><td>${i+1}</td><td class="${tone(r.ret)}">${spct(r.ret,0)}</td></tr>`).join("")}</tbody></table></div></details>`;
 if(!p)return section(title,sub,`${startForm("momentum")}
 <p class="note">In past tests this strategy fell by more than half at its worst, and a few big winners made most of the profit. It is not a buy list.</p>${ranks}`);
 return section(title,sub,`${paperResult(p,"Momentum portfolio","Stock",stockCell)}${ranks}
 <p class="note">Changes happen on the first trading day of each month, at that day's close. Open the site at least once a year so no prices are missed. Dividends are left out on both sides.</p>`,stopButton("momentum"));
}
function setPaper(k,p){if(k==="momentum")state.paper=p;else state.fundPapers[k]=p}
function startPaper(f){
 const k=f.dataset.kind,amount=parseNumber(f.amount.value)/fx[currency()];
 if(!(amount>0))return toast("Enter how much pretend money to start with.");
 const p=k==="momentum"?Practice.start(amount,momentum,prices,orderFee()):Practice.startFunds(k,amount,funds,orderFee());
 if(!p)return toast("That is too little to buy anything after the minimum fee. Try a larger amount.");
 setPaper(k,p);changed();toast("Paper portfolio started");
}
function stopPaper(k){const old=k==="momentum"?state.paper:state.fundPapers[k];setPaper(k,null);changed();toast("Paper portfolio cleared","Undo",()=>{setPaper(k,old);changed()})}
function feeSection(){
 const f=state.fees,box=(k,label,unit)=>`<label>${label}<span class="pctin"><input type="number" min="0" step="any" value="${f[k]}" data-fee="${k}">${unit}</span></label>`;
 return section("Fee check","What one trade costs, and how far the price must rise before you break even.",`<div class="amount"><label for="feeAmount">Size of the trade</label><span><input id="feeAmount" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(ui.feeAmount)}"><b>${currency()}</b></span></div><div id="fee"></div>
 <details><summary>Fee settings</summary><div class="feeset">${box("pct","Commission","%")}${box("min","Smallest commission","Ft")}${box("spread","Estimated price gap","%")}</div><p class="note">The defaults are Revolut's fees in Hungary on most plans. They ignore the free orders you get each month and any currency exchange fee. The price gap is the small difference between buying and selling prices. The paper portfolios and journal use these settings too.</p></details>`);
}
function drawFee(){
 const el=$("#fee");if(!el)return;
 const v=Math.max(0,parseNumber(ui.feeAmount))/fx[currency()],fee=orderFee(),b=Practice.breakEven(v,fee),edge=state.fees.pct>0?state.fees.min/state.fees.pct*100:0;
 const rule=edge?`<p class="note">The smallest commission applies to orders under ${forint(edge)}.</p>`:"";
 el.innerHTML=b?`<dl class="figures">${figure("Buying costs",money(b.buy),pct(b.buy/v,2))}${figure("Selling costs",money(b.sell),"At the break-even price")}${figure("Price must rise",pct(b.rise,2),"Just to get your money back",b.rise>.02?"down":"")}</dl>${rule}`:rule;
}
/* Finished real trades held up to 90 days, and every pretend trade. */
const SWING_DAYS=90;
function journalRows(){
 const spy=points("SPY"),fee=orderFee();
 const real=Practice.roundTrips(state.transactions).filter(r=>!r.open&&Calc.daysBetween(r.from,r.to)<=SWING_DAYS).map(r=>({...r,kind:"Real",note:""}));
 const fake=state.journal.map(j=>{const r=Practice.pretend(j,points(j.ticker)?.closes.at(-1),fee);return{id:j.id,ticker:j.ticker,from:j.buyDate,to:j.sellDate||null,cost:r.cost,value:r.value,open:!j.sellPrice,kind:"Pretend",note:j.note||""}});
 return[...real,...fake].map(r=>{const ret=r.value==null?NaN:r.value/r.cost-1,index=(spy&&Practice.indexMove(spy,r.from,r.to))??NaN;return{...r,ret,index,gap:ret-index}}).sort((a,b)=>a.from<b.from?1:-1);
}
function journalSection(){
 const rows=journalRows(),done=rows.filter(r=>!r.open&&Number.isFinite(r.gap)),avg=k=>done.reduce((s,r)=>s+r[k],0)/done.length,won=done.filter(r=>r.gap>0).length;
 const add=`<button class="btn" data-do="addpretend">Add a pretend trade</button>`,sub=`Pretend trades, and real ones you sold within ${SWING_DAYS} days, next to what the S&amp;P 500 did over the same dates.`;
 if(!rows.length)return section("Trade journal",sub,`<p class="muted">No trades yet. Write down why you would buy before you know how it turns out.</p>`,add);
 return section("Trade journal",sub,`${done.length?`<p class="read">${won} of ${plural(done.length,"finished trade")} beat the index. The average trade returned ${spct(avg("ret"))} after fees, and the index ${spct(avg("index"))} over the same dates.</p>`:""}
 <div class="scroll"><table class="journal"><thead><tr><th>Stock</th><th>Bought</th><th>Sold</th><th>Return after fees</th><th>S&amp;P 500</th><th>Difference</th><th>Reason</th></tr></thead><tbody>${rows.map(r=>`<tr ${r.id?`data-journal="${esc(r.id)}"`:`data-stock="${esc(r.ticker)}"`}><td>${r.id?`<button class="stock" data-journal="${esc(r.id)}"><b>${esc(r.ticker)}</b><small>Pretend</small></button>`:link(r.ticker,`<b>${esc(r.ticker)}</b><small>Real</small>`)}</td><td>${dateLabel(r.from,true)}</td><td>${r.open?"Still open":dateLabel(r.to,true)}</td><td class="${tone(r.ret)}">${spct(r.ret)}</td><td>${spct(r.index)}</td><td class="${tone(r.gap)}">${spct(r.gap)}</td><td class="why">${esc(r.note)}</td></tr>`).join("")}</tbody></table></div>
 ${rows.some(r=>!Number.isFinite(r.index))?`<p class="note">A dash means there is no price for the stock or the index on those dates.</p>`:""}`,add);
}
function openPretend(id){
 const x=state.journal.find(j=>j.id===id),v=x||{buyDate:today()};ui.edit=x?id:null;ui.sheet=null;
 openSheet(`<header><h1>${x?"Change this pretend trade":"Add a pretend trade"}</h1><button class="x" data-do="close" aria-label="Close">×</button></header>
 <form id="pretend" class="form" novalidate><label>Ticker<input name="ticker" list="tickers" autocomplete="off" autocapitalize="characters" value="${esc(v.ticker||"")}"></label>${tickerList()}
 <label>Date bought<input name="buyDate" type="date" max="${today()}" value="${esc(v.buyDate)}"></label><label>Price in USD<input name="buyPrice" type="number" min="0" step="any" value="${v.buyPrice??""}"></label><label>Amount in USD<input name="amount" type="number" min="0" step="any" value="${v.amount??""}"></label>
 <label>Why buy it?<input name="note" maxlength="200" autocomplete="off" value="${esc(v.note||"")}"></label>
 <label>Date sold, if sold<input name="sellDate" type="date" max="${today()}" value="${esc(v.sellDate||"")}"></label><label>Selling price in USD<input name="sellPrice" type="number" min="0" step="any" value="${v.sellPrice??""}"></label>
 <p class="error" role="alert"></p><div class="row end">${x?`<button type="button" class="btn danger" data-do="deletepretend">Delete</button>`:""}<button class="btn primary">${x?"Save changes":"Add pretend trade"}</button></div></form>`);
}
// Suggest that day's close while the price is still empty.
function suggestPrice(f){
 const p=points(cleanTicker(f.ticker.value));
 for(const[d,v]of[[f.buyDate,f.buyPrice],[f.sellDate,f.sellPrice]])if(!v.value&&d.value){const c=Calc.closeOn(p,d.value);if(c)v.value=c}
}
function savePretend(f){
 const x={ticker:cleanTicker(f.ticker.value),buyDate:f.buyDate.value,buyPrice:+f.buyPrice.value||0,amount:+f.amount.value||0,note:f.note.value.trim(),sellDate:f.sellDate.value,sellPrice:+f.sellPrice.value||0};
 const e=!x.ticker?"Enter a ticker.":!x.buyDate?"Choose the date bought.":!(x.buyPrice>0)?"Enter a price above 0.":!(x.amount>0)?"Enter an amount above 0.":!!x.sellDate!==x.sellPrice>0?"Enter both a selling date and a selling price, or neither.":x.sellDate&&x.sellDate<x.buyDate?"The selling date is before the date bought.":"";
 if(e){$(".error",f).textContent=e;return}
 if(!x.sellDate){delete x.sellDate;delete x.sellPrice}
 const i=state.journal.findIndex(j=>j.id===ui.edit);
 if(i>=0)state.journal[i]={id:ui.edit,...x};else state.journal.push({id:newId(),...x});
 closeSheet();changed();toast(i>=0?"Pretend trade changed":"Pretend trade added");
}
function deletePretend(){
 const i=state.journal.findIndex(j=>j.id===ui.edit);if(i<0)return;const[x]=state.journal.splice(i,1);
 closeSheet();changed();toast("Pretend trade deleted","Undo",()=>{state.journal.splice(i,0,x);changed()});
}

/* ---------- Stocks ---------- */
const STOCK_COLS={ticker:["Stock",x=>x.ticker],spark:["Past year",null],price:["Price",x=>x.price],d1:["Last day",x=>x.d1],m1:["1 month",x=>x.m1],y1:["1 year",x=>x.y1],fromHigh:["Below high",x=>x.fromHigh],cap:["Market value",x=>x.cap],pe:["Price to earnings",x=>x.pe],growth:["Sales growth",x=>x.growth],margin:["Operating margin",x=>x.margin]};
const SCOPES={watch:"Watchlist",all:"All","S&P 500":"S&P 500","Nasdaq-100":"Nasdaq-100"};
// Second share classes of companies already on the map.
const SECOND_CLASS=new Set(["GOOG","FOX","NWS"]);
function stockRows(){
 const q=ui.q.trim().toLowerCase(),src=ui.scope==="watch"?state.watchlist.map(w=>info(w.ticker)||w):universe.filter(u=>ui.scope==="all"||u.index.includes(ui.scope));
 return src.filter(u=>(!ui.sector||u.sector===ui.sector)&&(!q||u.ticker.toLowerCase().includes(q)||(u.name||"").toLowerCase().includes(q))).map(u=>facts(u.ticker));
}
function stocks(){
 const sectors=[...new Set(universe.map(x=>x.sector).filter(Boolean))].sort();
 return `<div class="lead"><h1>Find and follow stocks.</h1></div>
 <div class="controls"><input id="q" type="search" placeholder="Search by ticker or company" aria-label="Search stocks" value="${esc(ui.q)}">${seg("scope",SCOPES,"Which stocks")}<select data-set="sector" aria-label="Sector"><option value="">All sectors</option>${sectors.map(s=>`<option ${ui.sector===s?"selected":""}>${esc(s)}</option>`).join("")}</select>${seg("view",{table:"Table",map:"Map"},"Show as")}</div><div id="stocks"></div>`;
}
function updateStocks(){
 const el=$("#stocks");if(!el)return;
 const rows=stockRows(),get=(STOCK_COLS[ui.stockSort]||STOCK_COLS.cap)[1];
 if(!rows.length){el.innerHTML=`<p class="muted">${ui.scope==="watch"&&!ui.q&&!ui.sector?"Your watchlist is empty. Open any stock and select Follow.":"No stock matches. Try another name, or switch to All."}</p>`;return}
 if(ui.view==="map"){
  const sized=rows.filter(x=>x.cap>0&&Number.isFinite(x.d1)&&!SECOND_CLASS.has(x.ticker));
  el.innerHTML=`<p class="muted">${plural(sized.length,"stock")}. Size is market value, and colour is the move on the last trading day.${rows.length>sized.length?` ${rows.length-sized.length} without data or with a second share class are left out.`:""}</p><div class="chart map"></div>`;
  map($(".map",el),sized.map(x=>({ticker:x.ticker,size:x.cap,change:x.d1,text:spct(x.d1),group:ui.scope==="watch"?undefined:x.sector,tip:`${spct(x.d1,2)}\n${x.ticker} ${x.name}\n${usdCap(x.cap)}`})),{height:innerWidth<700?620:640,limit:.04});return;
 }
 rows.sort((a,b)=>cmp(get(a),get(b))*ui.stockDir);
 // Stocks without a value always go last, whichever way the column is sorted.
 rows.sort((a,b)=>{const m=x=>typeof get(x)!=="string"&&!Number.isFinite(get(x));return m(a)-m(b)});
 el.innerHTML=`<div class="scroll"><table><thead><tr>${Object.entries(STOCK_COLS).map(([k,[n,f]])=>head(k,n,f,"stockSort","stockDir")).join("")}</tr></thead><tbody>${rows.slice(0,ui.limit).map(x=>`<tr data-stock="${esc(x.ticker)}"><td>${link(x.ticker,`<b>${esc(x.ticker)}</b><small>${esc(x.name)}</small>`)}</td><td>${spark(points(x.ticker)?.closes.filter((_,i,a)=>i%4===0||i===a.length-1))}</td><td>${Number.isFinite(x.price)?money(x.price,"price"):"—"}</td><td class="${tone(x.d1)}">${spct(x.d1)}</td><td class="${tone(x.m1)}">${spct(x.m1)}</td><td class="${tone(x.y1)}">${spct(x.y1,0)}</td><td>${Number.isFinite(x.fromHigh)?pct(Math.abs(x.fromHigh),0):"—"}</td><td>${usdCap(x.cap)}</td><td>${peText(x)}</td><td class="${tone(x.growth)}">${spct(x.growth,0)}</td><td class="${x.margin<0?"down":""}">${pct(x.margin,0)}</td></tr>`).join("")}</tbody></table></div>${rows.length>ui.limit?`<button class="btn more" data-do="more">Show ${Math.min(100,rows.length-ui.limit)} more of ${rows.length}</button>`:""}`;
}

/* ---------- One stock ---------- */
function openSheet(html){const d=$("#sheet");d.innerHTML=html;if(!d.open)d.showModal();drawAll(d)}
function closeSheet(){const d=$("#sheet");ui.sheet=null;if(d.open)d.close()}
const fin=(v,u)=>v==null||!Number.isFinite(Number(v))?"—":u==="$"?`$${Number(v).toFixed(2)}`:u==="B"?Math.abs(v)<1?`$${(v*1000).toFixed(0)}M`:`$${Number(v).toFixed(1)}B`:u==="M"?`${Number(v).toFixed(0)}M`:u==="%"?pct(Number(v)):u==="x"?`${Number(v).toFixed(2)}×`:Number(v).toFixed(2);
function openStock(t,tab="overview"){
 ui.sheet=t;ui.sheetTab=tab;
 const f=facts(t),p=book().open.find(x=>x.ticker===t),watched=state.watchlist.some(w=>w.ticker===t),fd=financials[t];
 openSheet(`<header><div><h1>${esc(t)}</h1><p>${esc([nameOf(t),info(t)?.sector].filter(Boolean).join(", "))}</p></div><div class="row"><button class="btn" data-do="follow" aria-pressed="${watched}">${watched?"Following":"Follow"}</button><button class="btn" data-do="addthis">Add a trade</button><button class="x" data-do="close" aria-label="Close">×</button></div></header>
 <div class="seg tabs" role="group" aria-label="Section"><button data-tab="overview" aria-pressed="${tab==="overview"}">Overview</button><button data-tab="financials" aria-pressed="${tab==="financials"}">Financials</button></div>
 ${tab==="overview"?stockOverview(t,f,p):stockFinancials(t,fd)}`);
}
function stockOverview(t,f,p){
 const pts=points(t),bm=bench();let out="";
 if(pts?.dates.length>1){
  const s=ui.sheetRange==="1Y"?0:Math.max(0,Calc.rangeStart(pts.dates,ui.sheetRange)),dates=pts.dates.slice(s),marks={};
  for(const x of state.transactions)if(x.ticker===t&&x.type!=="DIVIDEND"){const i=Calc.indexOnOrBefore(dates,x.date);if(i>=0)(marks[dates[i]]??=[]).push(`${x.type==="BUY"?"Bought":"Sold"} ${qty(x.qty)} at ${money(x.price,"price")}`)}
  const ret=pts.closes.at(-1)/pts.closes[s]-1,bRet=bm&&Calc.closeOn(bm,dates[0])?Calc.closeOn(bm,dates.at(-1))/Calc.closeOn(bm,dates[0])-1:NaN;
  out+=`<div class="price"><b>${money(f.price,"price")}</b><span class="${tone(ret)}">${spct(ret)}</span><span class="muted">${Number.isFinite(bRet)?`${esc(bm.name)} ${spct(bRet)}`:""}</span></div>
  <div class="controls">${seg("sheetRange",{"1M":"1M","3M":"3M","6M":"6M","1Y":"1Y"},"Period")}</div>
  ${p||Object.keys(marks).length?`<div class="keys">${p?`<span><i class="stroke dash"></i>Your average price ${money(p.avg,"price")}</span>`:""}${Object.keys(marks).length?`<span><i class="dot trade"></i>Your trades</span>`:""}</div>`:""}
  ${chart(el=>line(el,{dates,marks,height:240,label:t+" price",series:[{name:t,color:"var(--me)",values:pts.closes.slice(s),area:false}],refs:p?[{value:p.avg}]:[],fmt:v=>money(v,"price"),tickFmt:v=>money(v,"axis")}))}
  <div class="yr"><span>${money(f.lo,"price")}<small>1-year low</small></span><div data-tip="${pct((f.price-f.lo)/(f.hi-f.lo||1),0)} of the way from low to high"><i style="left:${(f.price-f.lo)/(f.hi-f.lo||1)*100}%"></i></div><span>${money(f.hi,"price")}<small>1-year high</small></span></div>
  <p class="note">Close on ${dateLabel(pts.dates.at(-1),true)}.</p>`;
 }else{
  const m=state.manualPrices[t];
  out+=`<div class="setprice"><p>No price feed covers ${esc(t)} yet.${p?` It is valued at ${m?"the price you typed in":"your last trade price"}, ${money(p.price,"price")}.`:""}</p>${p?`<form id="manual"><label>Current price in USD <input name="price" type="number" min="0" step="any" required value="${m?.price??""}"></label><button class="btn primary">Use this price</button></form>`:""}</div>`;
 }
 if(p){const t0=total();out+=section("Your position","",`<dl class="figures">${figure("Value",money(p.value),`${pct(p.value/t0)} of your portfolio`)}${figure("Profit",gain(p.pl),spct(p.ret/100),tone(p.pl))}${figure("Shares",qty(p.shares),`${money(p.avg,"price")} each on average`)}${p.dividends||p.realized?figure("Already banked",gain(p.realized+p.dividends),`Dividends ${money(p.dividends)}`,tone(p.realized+p.dividends)):""}</dl>`)}
 if(financials[t])out+=section("Valuation and quality","From SEC filings and the latest close.",`<dl class="figures">${figure("Market value",usdCap(f.cap))}${figure("Price to earnings",peText(f))}${figure("Price to sales",Number.isFinite(f.ps)?f.ps.toFixed(1):"—")}${figure("Free cash flow yield",pct(f.fcfYield))}${figure("Sales growth",spct(f.growth,0),"Last fiscal year",tone(f.growth))}${figure("Operating margin",pct(f.margin,0))}</dl>`);
 const note=window.COMPANY_NOTES?.[t],r=window.COMPANY_RESEARCH?.[t];
 if(note)out+=section("What they do","",`<p class="read">${esc(r?.business||note)}</p>`);
 if(r)out+=[["Business segments",r.segments.map(a=>`${a[0]}: ${a[1]}`)],["Investment thesis",r.thesis],["Key risks",r.risks]].map(([n,a])=>`<details><summary>${n}</summary><ul>${a.map(x=>`<li>${esc(x)}</li>`).join("")}</ul></details>`).join("");
 return out;
}
function stockFinancials(t,fd){
 if(!fd?.years?.length)return `<p class="muted">${finLoaded?`No SEC figures for ${esc(t)} yet.`:"Loading company figures…"}</p>`;
 const ms=fd.metrics.filter(m=>m.values?.some(v=>v!=null)),m=ms.find(x=>x.name===ui.metric)||ms[0],n=Math.min(ui.years,fd.years.length),cur=fd.currency==="USD"?"":` Reported in ${esc(fd.currency)}, shown with a $ sign.`;
 const table=(cat)=>{const rows=fd.metrics.filter(x=>(x.category||"income_statement")===cat);if(!rows.length)return"";const ys=fd.years.slice(-6),o=fd.years.length-ys.length;
  return `<div class="scroll"><table><thead><tr><th>Figure</th>${ys.map(y=>`<th>${esc(y)}</th>`).join("")}</tr></thead><tbody>${rows.map(x=>`<tr><td>${esc(x.name)}</td>${ys.map((_,i)=>`<td class="${x.values[o+i]<0?"down":""}">${fin(x.values[o+i],x.unit)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`};
 const l=fd.latest_reported||{},ttm={revenue:"Sales",operating_income:"Operating income",net_income:"Net income",cfo:"Operating cash flow",fcf:"Free cash flow",rnd:"R&D"},rat={debt_equity:"Debt to equity",net_debt:"Net debt",roic_ttm:"Return on invested capital",roe_ttm:"Return on equity"};
 const ttmRows=Object.entries(ttm).filter(([k])=>l.ttm?.[k]?.value!=null).map(([k,name])=>`<tr><td>${name}</td><td>${fin(l.ttm[k].value,l.ttm[k].unit)}</td><td>${dateLabel(l.ttm[k].period_end||l.ttm.period_end,true)}</td></tr>`).join("");
 return `<div class="controls"><label class="pick">Figure <select data-set="metric">${ms.map(x=>`<option ${x===m?"selected":""}>${esc(x.name)}</option>`).join("")}</select></label>${fd.years.length>5?seg("years",{5:"5 years",10:"10 years"},"Years shown"):""}</div>
 ${chart(el=>columns(el,fd.years.slice(-n),m.values.slice(-n).map(v=>v==null?NaN:Number(v)),v=>fin(v,m.unit),`${m.name} by fiscal year`))}
 ${[["Income statement","income_statement"],["Cash flow","cash_flow"],["Balance sheet","balance_sheet"],["Ratios and growth","ratios"]].map(([n,c])=>{const b=table(c);return b?`<details><summary>${n}</summary>${b}</details>`:""}).join("")}
 ${ttmRows?`<details><summary>Last twelve months</summary><div class="scroll"><table><thead><tr><th>Figure</th><th>Amount</th><th>Up to</th></tr></thead><tbody>${ttmRows}</tbody></table></div></details>`:""}
 ${Object.keys(rat).some(k=>l.ratios?.[k]?.value!=null)?`<details><summary>Latest ratios</summary><div class="scroll"><table><tbody>${Object.entries(rat).filter(([k])=>l.ratios?.[k]?.value!=null).map(([k,name])=>`<tr><td>${name}<small>${esc(l.ratios[k].method||"")}</small></td><td>${fin(l.ratios[k].value,l.ratios[k].unit)}</td></tr>`).join("")}</tbody></table></div></details>`:""}
 <p class="note">Source: SEC filings${l.filed?`, latest filed ${dateLabel(l.filed,true)}`:""}. Earnings per share are adjusted for later stock splits. Company spin-offs can be mistaken for splits, so check older figures before relying on them.${cur}</p>`;
}

/* ---------- Trades: add, edit, import, back up ---------- */
function openTrade(id,ticker=""){
 const x=state.transactions.find(t=>t.id===id);ui.edit=x?id:null;ui.sheet=null;
 const v=x||{ticker,type:"BUY",date:today()};
 openSheet(`<header><h1>${x?"Change this trade":"Add a trade"}</h1><button class="x" data-do="close" aria-label="Close">×</button></header>
 <form id="trade" class="form" novalidate><fieldset class="seg"><legend class="sr">Type</legend>${[["BUY","Buy"],["SELL","Sell"],["DIVIDEND","Dividend"]].map(([k,n])=>`<label><input type="radio" name="type" value="${k}" ${v.type===k?"checked":""}><span>${n}</span></label>`).join("")}</fieldset>
 <label>Ticker<input name="ticker" list="tickers" required autocomplete="off" autocapitalize="characters" value="${esc(v.ticker)}"></label>${tickerList()}<label>Date<input name="date" type="date" required max="${today()}" value="${esc(v.date)}"></label>
 <label class="q">Quantity<input name="qty" type="number" min="0" step="any" value="${v.qty??""}"></label><label><span id="priceLabel">Price in USD</span><input name="price" type="number" min="0" step="any" value="${v.price??""}"></label><label class="q">Fee in USD<input name="commission" type="number" min="0" step="any" value="${v.commission||""}"></label>
 <p class="error" role="alert"></p><div class="row end">${x?`<button type="button" class="btn danger" data-do="delete">Delete</button>`:""}<button class="btn primary">${x?"Save changes":"Add trade"}</button></div></form>`);
 tradeFields();
}
function tradeFields(){const f=$("#trade");if(!f)return;const d=f.type.value==="DIVIDEND";$$(".q",f).forEach(e=>e.hidden=d);$("#priceLabel").textContent=d?"Amount received in USD":"Price in USD";
 if(d&&ui.edit){const x=state.transactions.find(t=>t.id===ui.edit);if(x?.type==="DIVIDEND")f.price.value=Calc.dividendAmount(x)}}
const cleanTicker=s=>String(s||"").trim().toUpperCase().replace(/[^A-Z0-9.\-]/g,"");
function saveTrade(f){
 const type=f.type.value,div=type==="DIVIDEND",x={ticker:cleanTicker(f.ticker.value),type,qty:div?1:+f.qty.value||0,price:+f.price.value||0,commission:div?0:+f.commission.value||0,date:f.date.value};
 const e=!x.ticker?"Enter a ticker.":!x.date?"Choose a date.":!(x.qty>0)?"Enter a quantity above 0.":!(x.price>0)?`Enter ${div?"an amount":"a price"} above 0.`:"";
 const others=state.transactions.filter(t=>t.id!==ui.edit&&t.ticker===x.ticker);
 const had=type==="SELL"?others.filter(t=>t.date<=x.date).reduce((s,t)=>s+(t.type==="BUY"?t.qty:t.type==="SELL"?-t.qty:0),0):0;
 if(e||(type==="SELL"&&x.qty>had+1e-6)){$(".error",f).textContent=e||`You held ${qty(Math.max(0,had))} ${x.ticker} on that date. Check the quantity or add the missing purchase first.`;return}
 const i=state.transactions.findIndex(t=>t.id===ui.edit);
 // A changed date or price no longer matches the time and currency from the broker file.
 if(i>=0){const o={...state.transactions[i]};if(o.date!==x.date)delete o.time;if(o.price!==x.price){delete o.origPrice;delete o.currency}state.transactions[i]={...o,...x}}
 else state.transactions.push({id:newId(),...x});
 closeSheet();changed();toast(i>=0?"Trade changed":"Trade added");
}
function deleteTrade(){
 const i=state.transactions.findIndex(t=>t.id===ui.edit);if(i<0)return;const[x]=state.transactions.splice(i,1);
 closeSheet();changed();toast("Trade deleted","Undo",()=>{state.transactions.splice(i,0,x);changed()});
}
function pickFile(accept,use){const i=document.createElement("input");i.type="file";i.accept=accept;i.onchange=async()=>{const f=i.files?.[0];if(f)try{await use(await f.text())}catch(e){console.error(e);toast("That file could not be read. Check that it is the right one and try again.")}};i.click()}
function parseNumber(v){
 let s=String(v??"").replace(/[^0-9.,-]/g,"");
 // "1.234,56" and "0,25" use a decimal comma; "1,234.56" and "1,234" do not.
 if(s.lastIndexOf(",")>s.lastIndexOf(".")&&(s.includes(".")||!/^-?[1-9]\d{0,2}(,\d{3})+$/.test(s)))s=s.replace(/\./g,"").replace(",",".");
 return Number(s.replace(/,/g,""))||0;
}
// Reads Revolut stock statements and the older Symbol / Transaction Type / Purchase Price layout.
function readRow(row){
 const get=(...names)=>{for(const n of names)if(row[n])return String(row[n]).trim();return""};
 const raw=get("ticker","symbol"),ticker=cleanTicker(raw);
 const type=(get("type","transaction type","transaction_type").toUpperCase().match(/^(BUY|SELL|DIVIDEND)(?=$| - )/)||[])[1];
 const rawDate=get("date","open date","date opened"),when=new Date(rawDate);
 if(!type||!ticker||raw==="$$CASH_TX"||!rawDate||isNaN(when))return null;
 const iso=/^\d{4}-\d{2}-\d{2}/.test(rawDate);
 const date=iso?rawDate.slice(0,10):`${when.getFullYear()}-${String(when.getMonth()+1).padStart(2,"0")}-${String(when.getDate()).padStart(2,"0")}`;
 const sum=Math.abs(parseNumber(get("total amount")));
 let n=Math.abs(parseNumber(get("quantity"))),price=parseNumber(get("price per share","purchase price","purchase_price")),commission=Math.abs(parseNumber(get("commission")));
 if(type==="DIVIDEND"){if(sum){n=1;price=sum}}
 else if(!commission&&sum){
  // Revolut has no fee column. Any gap larger than price rounding is the fee.
  const gap=type==="BUY"?sum-n*price:n*price-sum;
  if(gap>n*0.005+0.02)commission=Math.round(gap*100)/100;
 }
 if(!n||!price)return null;
 const x={ticker,type,qty:n,price,commission,date};
 if(iso&&rawDate.length>10)x.time=rawDate;
 return{x,currency:get("currency").toUpperCase()||"USD"};
}
async function importRows(rows){
 const found=rows.map(readRow).filter(Boolean),rates={};
 for(const r of found)if(r.currency!=="USD")rates[r.currency+r.x.date]=null;
 await Promise.all(Object.keys(rates).map(async k=>{try{rates[k]=(await getJson(`https://api.frankfurter.dev/v1/${k.slice(3)}?from=${k.slice(0,3)}&to=USD`)).rates?.USD||null}catch{}}));
 // Count matching rows on both sides, so re-importing a file adds nothing
 // but two genuinely identical trades in one file are both kept.
 const key=x=>[x.date,x.ticker,x.type,x.qty,x.origPrice??x.price].join("|"),have={};
 for(const x of state.transactions)have[key(x)]=(have[key(x)]||0)+1;
 let added=0,known=0,noRate=0;
 for(const {x,currency:c} of found){
  const k=key(x);
  if(have[k]>0){have[k]--;known++;continue}
  if(c!=="USD"){const rate=rates[c+x.date];if(!rate){noRate++;continue}x.origPrice=x.price;x.currency=c;x.price*=rate;x.commission*=rate}
  state.transactions.push({id:newId(),...x});added++;
 }
 changed();
 const other=rows.length-found.length,bits=[`${plural(added,"trade")} imported`];
 if(known)bits.push(`${known} already there`);if(noRate)bits.push(`${noRate} skipped without an exchange rate`);if(other)bits.push(`${plural(other,"other row")} ignored`);
 return bits.join(", ")+".";
}
function parseCSV(text){
 const lines=text.replace(/^\uFEFF/,"").split(/\r?\n/).filter(l=>l.trim());if(!lines.length)return[];
 const sep=lines[0].split(";").length>lines[0].split(",").length?";":",";
 const parse=l=>{const out=[];let cur="",q=false;for(let i=0;i<l.length;i++){const c=l[i];if(c==='"'){if(q&&l[i+1]==='"'){cur+='"';i++}else q=!q}else if(c===sep&&!q){out.push(cur);cur=""}else cur+=c}out.push(cur);return out};
 const h=parse(lines[0]).map(k=>k.trim().toLowerCase());
 return lines.slice(1).map(l=>{const v=parse(l);return Object.fromEntries(h.map((k,i)=>[k,v[i]??""]))});
}
function backup(){
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify({app:"portfolio-os",saved:new Date().toISOString(),state},null,1)],{type:"application/json"}));
 a.download=`portfolio-backup-${today()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);toast("Backup saved to your downloads");
}
function restore(text){
 const d=JSON.parse(text);if(d.app!=="portfolio-os"||!Array.isArray(d.state?.transactions))throw new Error("Not a Portfolio OS backup");
 const before=state;state=normalize(d.state);
 for(const x of state.transactions){x.ticker=cleanTicker(x.ticker);x.qty=Number(x.qty)||0;x.price=Number(x.price)||0}
 advancePaper();changed();toast(`${plural(state.transactions.length,"trade")} restored`,"Undo",()=>{state=before;changed()});
}

/* ---------- Example portfolio: made-up trades that are never saved ---------- */
function startDemo(){
 const picks=SEED.allocation.filter(x=>points(x.ticker)?.dates.length>200);
 if(!picks.length)return toast("The example needs price data, which has not loaded.");
 demo=true;const tx=[],add=(t,type,back,cash,share)=>{const p=points(t),i=p.dates.length-1-back;tx.push({id:newId(),ticker:t,type,date:p.dates[i],price:p.closes[i],qty:+(cash?cash/p.closes[i]:share).toFixed(4),commission:type==="BUY"?1:0})};
 picks.forEach(x=>[210,140,60].forEach((back,k)=>add(x.ticker,"BUY",back+(x.pct%5),x.pct*[60,35,25][k])));
 const big=picks[0].ticker,held=tx.filter(x=>x.ticker===big).reduce((s,x)=>s+x.qty,0);add(big,"SELL",20,0,held*.25);
 tx.push({id:newId(),ticker:big,type:"DIVIDEND",date:points(big).dates.at(-45),qty:1,price:6.4,commission:0});
 state=normalize({...structuredClone(state),transactions:tx,manualPrices:{}});cache.clear();ui.range="ALL";render();
}
function endDemo(){if(!demo)return;demo=false;state=loadState();advancePaper();cache.clear();render()}

/* ---------- Events ---------- */
let toastTimer;
function toast(text,action,run){
 const el=$("#toast");el.replaceChildren(document.createTextNode(text));
 if(action){const b=document.createElement("button");b.textContent=action;b.onclick=()=>{el.hidden=true;run()};el.append(b)}
 ($("dialog[open]")||document.body).append(el);el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,action?9000:6000);
}
const isDark=()=>{const t=read(THEME_KEY)||document.documentElement.dataset.theme;return t?t==="dark":matchMedia("(prefers-color-scheme: dark)").matches};
function theme(t){if(t){write(THEME_KEY,t);document.documentElement.dataset.theme=t}
 const m=$('meta[name="theme-color"]');if(m)m.content=isDark()?"#10182a":"#ffffff";$("#theme").textContent=isDark()?"Light":"Dark"}
const actions={
 import:()=>{endDemo();pickFile(".csv,text/csv",async t=>toast(await importRows(parseCSV(t))))},
 add:()=>openTrade(),addthis:()=>openTrade(null,ui.sheet),demo:startDemo,enddemo:endDemo,backup,
 restore:()=>{endDemo();pickFile(".json,application/json",restore)},
 watchlist:()=>{ui.scope="watch";ui.q="";ui.sector="";go("stocks")},more:()=>{ui.limit+=100;updateStocks()},moretx:()=>{ui.txLimit=Infinity;render()},
 addpretend:()=>openPretend(),deletepretend:deletePretend,stopmomentum:()=>stopPaper("momentum"),stoptrend:()=>stopPaper("trend"),stoprotation:()=>stopPaper("rotation"),
 close:closeSheet,delete:deleteTrade,theme:()=>{theme(isDark()?"light":"dark");render();if(ui.sheet)openStock(ui.sheet,ui.sheetTab)},
 follow:()=>{const t=ui.sheet,on=state.watchlist.some(w=>w.ticker===t);state.watchlist=on?state.watchlist.filter(w=>w.ticker!==t):[...state.watchlist,{ticker:t,name:nameOf(t)||t}];changed();openStock(t,ui.sheetTab)}
};
function setUi(k,v){
 ui[k]=k==="years"?Number(v):v;if(["scope","sector","view"].includes(k))ui.limit=60;
 if(["sheetRange","metric","years"].includes(k)){openStock(ui.sheet,ui.sheetTab);return}
 render();if(k==="view"||k==="scope")Charts.hideTip();
 const f=$(`[data-set="${k}"][data-value="${CSS.escape(String(v))}"]`)||$(`select[data-set="${k}"]`);f?.focus({preventScroll:true});
}
document.addEventListener("click",e=>{
 const d=$("#sheet");if(e.target===d)return closeSheet();
 const b=e.target.closest("[data-do],[data-page],[data-set][data-value],[data-tab],[data-sort],[data-untarget],[data-trade],[data-journal],[data-stock]");if(!b)return;
 const s=b.dataset;
 if(s.do)actions[s.do]?.();
 else if(s.page)go(s.page);
 else if(s.set)setUi(s.set,s.value);
 else if(s.tab)openStock(ui.sheet,s.tab);
 else if(s.sort){const dir=s.kind==="sort"?"dir":"stockDir";ui[dir]=ui[s.kind]===s.sort?-ui[dir]:-1;ui[s.kind]=s.sort;s.kind==="sort"?render():updateStocks();$(`[data-sort="${s.sort}"]`)?.focus()}
 else if(s.untarget){state.allocation.splice(+s.untarget,1);changed()}
 else if(s.trade)openTrade(s.trade);
 else if(s.journal)openPretend(s.journal);
 else if(s.stock)openStock(s.stock);
});
document.addEventListener("change",e=>{const t=e.target;
 if(t.id==="currency"){write(CURRENCY_KEY,t.value);render();if(currency()!==t.value)toast(`No ${t.value} exchange rate right now, so amounts are in USD.`)}
 else if(t.matches("select[data-set]"))setUi(t.dataset.set,t.value);
 else if(t.dataset.target){state.allocation[+t.dataset.target].pct=Math.max(0,Number(t.value)||0);changed()}
 else if(t.dataset.fee){state.fees[t.dataset.fee]=Math.max(0,Number(t.value)||0);save();drawFee()}
 else if(t.form?.id==="pretend")suggestPrice(t.form);
 else if(t.name==="type")tradeFields();
});
document.addEventListener("input",e=>{const t=e.target;
 if(t.id==="q"){ui.q=t.value;ui.limit=60;updateStocks()}
 else if(t.id==="amount"){ui.amount=t.value;drawBuy()}
 else if(t.id==="feeAmount"){ui.feeAmount=t.value;drawFee()}
 else if(t.id==="move"){ui.move=Number(t.value);drawWhatIf()}
});
document.addEventListener("submit",e=>{e.preventDefault();const f=e.target;
 if(f.id==="trade")saveTrade(f);
 else if(f.id==="pretend")savePretend(f);
 else if(f.matches(".startpaper"))startPaper(f);
 else if(f.id==="manual"){const v=Number(f.price.value);if(v>0){state.manualPrices[ui.sheet]={price:v,date:today()};const t=ui.sheet;changed();openStock(t)}}
 else if(f.id==="addTarget"){const t=cleanTicker(f.t.value);if(!t)return;if(state.allocation.some(x=>x.ticker===t))return toast(`${t} is already in the plan.`);state.allocation.push({ticker:t,pct:0});changed();$$("[data-target]").at(-1)?.select()}
});
$("#sheet").addEventListener("close",()=>{ui.sheet=null;Charts.hideTip()});
addEventListener("hashchange",()=>go(location.hash.slice(1)));
matchMedia("(prefers-color-scheme: dark)").addEventListener("change",()=>{theme();render()});
let width=innerWidth,sizing;addEventListener("resize",()=>{if(innerWidth===width)return;width=innerWidth;clearTimeout(sizing);sizing=setTimeout(()=>{drawAll();if(page==="stocks"&&ui.view==="map")updateStocks()},120)});

$("#currency").innerHTML=CURRENCIES.map(c=>`<option>${c}</option>`).join("");
if(read(THEME_KEY))document.documentElement.dataset.theme=read(THEME_KEY);
if(PAGES[location.hash.slice(1)])page=location.hash.slice(1);
theme();save();render();loadData();
})();
