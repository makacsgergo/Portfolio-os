// Portfolio maths. No page access here, so tests/calc.test.js can run it in Node.
(function(root){
"use strict";
const DAY=864e5, YEAR_DAYS=252;
const TRADE_TYPES=["BUY","SELL","DIVIDEND"];
const byTime=(a,b)=>{const x=a.time||a.date,y=b.time||b.date;return x<y?-1:x>y?1:0};
const dividendAmount=x=>(Number(x.qty)||1)*(Number(x.price)||0);
const daysBetween=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/DAY);
const shiftDate=(iso,days)=>new Date(Date.parse(iso)+days*DAY).toISOString().slice(0,10);
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;

// Last position in a sorted date list that is on or before the given date, or -1.
function indexOnOrBefore(dates,d){
 let lo=0,hi=dates.length-1,at=-1;
 while(lo<=hi){const m=(lo+hi)>>1;if(dates[m]<=d){at=m;lo=m+1}else hi=m-1}
 return at;
}
// Price points for one ticker. A price the person typed in is only used when there is no feed.
function pricePoints(prices,t,manual){
 const s=prices?.tickers?.[t];
 if(s?.closes?.some(c=>c!=null))return{dates:s.dates.filter((_,i)=>s.closes[i]!=null),closes:s.closes.filter(c=>c!=null),manual:false};
 const m=manual?.[t];
 return m?{dates:[m.date],closes:[m.price],manual:true}:null;
}
function closeOn(points,d){const i=points?indexOnOrBefore(points.dates,d):-1;return i<0?null:points.closes[i]}

// Average-cost positions, with realised profit and dividends kept per ticker.
function positions(txs,prices,manual){
 const all={};
 for(const x of (txs||[]).filter(x=>TRADE_TYPES.includes(x.type)&&x.ticker&&x.date).sort(byTime)){
  const p=all[x.ticker]??={ticker:x.ticker,shares:0,cost:0,lastTrade:0,realized:0,dividends:0,firstDate:x.date};
  if(x.type==="DIVIDEND"){p.dividends+=dividendAmount(x);continue}
  if(!(x.qty>0))continue;
  const fee=Number(x.commission)||0;
  if(x.price)p.lastTrade=x.price;
  if(x.type==="BUY"){p.shares+=x.qty;p.cost+=x.qty*x.price+fee}
  else if(p.shares>0){
   const sold=Math.min(x.qty,p.shares),avg=p.cost/p.shares;
   p.realized+=sold*x.price-fee-sold*avg;
   p.shares-=sold;p.cost=Math.max(0,p.cost-sold*avg);
   if(p.shares<1e-9){p.shares=0;p.cost=0}
  }
 }
 const list=Object.values(all).map(p=>{
  const pts=pricePoints(prices,p.ticker,manual),n=pts?.closes.length||0;
  const price=n?pts.closes[n-1]:p.lastTrade,value=p.shares*price,pl=value-p.cost;
  return{...p,price,priceDate:n?pts.dates[n-1]:null,priceKind:!n?"trade":pts.manual?"manual":"close",
   value,pl,ret:p.cost?pl/p.cost*100:0,avg:p.shares?p.cost/p.shares:0};
 });
 return{open:list.filter(p=>p.shares>0).sort((a,b)=>b.value-a.value),closed:list.filter(p=>!(p.shares>0)),
  realized:list.reduce((s,p)=>s+p.realized,0),dividends:list.reduce((s,p)=>s+p.dividends,0)};
}

// One row per day: value, net money paid in, and a time-weighted index that ignores deposits.
// tv and tf hold the same value and net flow for each ticker, which gives contribution.
function history(txs,prices,manual){
 txs=(txs||[]).filter(x=>TRADE_TYPES.includes(x.type)&&x.date&&x.ticker).sort(byTime);
 const first=txs.find(x=>x.type==="BUY");
 if(!first||!prices)return null;
 const tickers=[...new Set(txs.map(x=>x.ticker))],maps={},days=new Set(txs.map(x=>x.date)),lateStart=[];
 for(const t of tickers){
  const pts=pricePoints(prices,t,manual);maps[t]=new Map();
  pts?.dates.forEach((d,i)=>{maps[t].set(d,pts.closes[i]);days.add(d)});
  const f=txs.find(x=>x.ticker===t);
  if(pts&&!pts.manual&&daysBetween(f.date,pts.dates[0])>5)lateStart.push(t);
 }
 const dates=[...days].filter(d=>d>=first.date).sort();
 const shares={},last={},feed={},flow={},tv={},tf={},value=[],invested=[],index=[];
 for(const t of tickers){
  tv[t]=[];tf[t]=[];flow[t]=0;
  const p=closeOn(pricePoints(prices,t,manual),first.date);
  if(p!=null){last[t]=p;feed[t]=true}
 }
 let ti=0,prev=0,growth=1;
 for(const d of dates){
  let paidIn=0,takenOut=0;
  while(ti<txs.length&&txs[ti].date<=d){
   const x=txs[ti++],t=x.ticker,fee=Number(x.commission)||0;
   if(x.type==="BUY"){const c=x.qty*x.price+fee;shares[t]=(shares[t]||0)+x.qty;paidIn+=c;flow[t]+=c;if(!feed[t])last[t]=x.price}
   else if(x.type==="SELL"){
    const sold=Math.min(x.qty,shares[t]||0);
    if(sold>0){const c=sold*x.price-fee;shares[t]-=sold;takenOut+=c;flow[t]-=c;if(!feed[t])last[t]=x.price}
   }else{const c=dividendAmount(x);takenOut+=c;flow[t]-=c}
  }
  let v=0;
  for(const t of tickers){
   const p=maps[t].get(d);
   if(p!=null){last[t]=p;feed[t]=true}
   const w=(shares[t]||0)*(last[t]||0);
   v+=w;tv[t].push(w);tf[t].push(flow[t]);
  }
  if(prev+paidIn>0)growth*=(v+takenOut)/(prev+paidIn);
  prev=v;value.push(v);index.push(growth);
  invested.push(tickers.reduce((s,t)=>s+flow[t],0));
 }
 return{dates,value,invested,index,tickers,tv,tf,lateStart};
}

const RANGES={"1D":1,"1W":7,"1M":30,"3M":91,"6M":182,"1Y":365};
// Where a range begins. -1 means before the first purchase, when everything was zero.
function rangeStart(dates,range){
 const end=dates[dates.length-1];
 if(range==="ALL")return -1;
 if(range==="1D")return dates.length-2;
 return indexOnOrBefore(dates,range==="YTD"?`${Number(end.slice(0,4))-1}-12-31`:shiftDate(end,-RANGES[range]));
}
function period(h,range){
 const s=rangeStart(h.dates,range),e=h.dates.length-1,at=(a,i)=>i<0?0:a[i];
 const gain=(v,f)=>(v[e]-f[e])-(at(v,s)-at(f,s));
 return{start:s,from:h.dates[Math.max(0,s)],to:h.dates[e],pl:gain(h.value,h.invested),
  ret:h.index[e]/(s<0?1:h.index[s])-1,
  contribution:h.tickers.map(t=>({ticker:t,pl:gain(h.tv[t],h.tf[t])})).filter(x=>Math.abs(x.pl)>1e-9).sort((a,b)=>b.pl-a.pl)};
}

// Yearly money-weighted return (IRR). flows: {date, amount}, paid in is negative.
function xirr(flows){
 if(flows.length<2||!flows.some(f=>f.amount<0)||!flows.some(f=>f.amount>0))return null;
 const t0=flows[0].date,npv=r=>flows.reduce((s,f)=>s+f.amount/Math.pow(1+r,daysBetween(t0,f.date)/365),0);
 let lo=-0.9999,hi=10;
 while(npv(hi)>0&&hi<1e9)hi*=10;
 if(npv(lo)*npv(hi)>0)return null;
 for(let i=0;i<200;i++){const m=(lo+hi)/2;if(npv(lo)*npv(m)<=0)hi=m;else lo=m}
 return (lo+hi)/2;
}
// Money-weighted return over the time held, so a few weeks are not blown up to a yearly figure.
function moneyWeighted(h){
 const flows=h.dates.map((date,i)=>({date,amount:-(h.invested[i]-(i?h.invested[i-1]:0))})).filter(f=>f.amount);
 const end=h.dates.at(-1),days=daysBetween(h.dates[0],end);
 flows.push({date:end,amount:h.value.at(-1)});
 const yearly=xirr(flows);
 return yearly==null||days<1?null:{yearly,total:Math.pow(1+yearly,days/365)-1,days};
}
// What the same payments on the same days would be worth in a benchmark.
function sameMoneyIn(h,bench){
 let units=0;const out=[];
 for(let i=0;i<h.dates.length;i++){
  const p=closeOn(bench,h.dates[i])??bench.closes[0];
  units+=(h.invested[i]-(i?h.invested[i-1]:0))/p;out.push(units*p);
 }
 return out;
}

function drawdown(index){
 let peak=-Infinity,peakAt=0,worst=0,from=0,to=0;
 const line=index.map((v,i)=>{if(v>=peak){peak=v;peakAt=i}const d=v/peak-1;if(d<worst){worst=d;from=peakAt;to=i}return d});
 return{line,worst,from,to,now:line.at(-1)};
}
// Return of each calendar month, chained from the daily index.
function monthly(dates,index,base=1){
 const out=[];let start=base;
 dates.forEach((d,i)=>{
  if(i===dates.length-1||dates[i+1].slice(0,7)!==d.slice(0,7)){out.push({month:d.slice(0,7),ret:index[i]/start-1});start=index[i]}
 });
 return out;
}

// Average of many stocks, rebalanced daily. Stands in for an index until its own prices arrive.
function equalWeight(prices,tickers){
 const series=tickers.map(t=>pricePoints(prices,t)).filter(p=>p&&p.dates.length>100);
 if(!series.length)return null;
 const cal=series.reduce((a,b)=>b.dates.length>a.dates.length?b:a).dates;
 const maps=series.map(s=>new Map(s.dates.map((d,i)=>[d,s.closes[i]])));
 const closes=[100];
 for(let i=1;i<cal.length;i++){
  let sum=0,n=0;
  for(const m of maps){const a=m.get(cal[i-1]),b=m.get(cal[i]);if(a&&b){sum+=b/a-1;n++}}
  closes.push(closes[i-1]*(1+(n?sum/n:0)));
 }
 return{dates:cal,closes};
}

function covariance(a,b){const x=mean(a),y=mean(b);return a.reduce((s,v,i)=>s+(v-x)*(b[i]-y),0)/(a.length-1)}
// Risk of today's mix, using up to a year of daily moves. Weights stay at today's level throughout.
// Tickers with too little price history are listed in "missing" and left out.
function risk(open,prices,bench,minDays=60){
 if(!bench)return null;
 const used=[],missing=[];
 for(const p of open){
  const pts=pricePoints(prices,p.ticker);
  (pts&&pts.dates.length>minDays&&p.value>0?used:missing).push({ticker:p.ticker,value:p.value,pts});
 }
 if(!used.length)return{missing:missing.map(m=>m.ticker),coverage:0};
 const start=used.reduce((d,u)=>u.pts.dates[0]>d?u.pts.dates[0]:d,bench.dates[0]);
 const cal=bench.dates.filter(d=>d>=start);
 if(cal.length<=minDays)return{missing:open.map(p=>p.ticker),coverage:0};
 const returns=pts=>cal.slice(1).map((d,i)=>closeOn(pts,d)/closeOn(pts,cal[i])-1);
 const b=returns(bench),varB=covariance(b,b),sum=used.reduce((s,u)=>s+u.value,0);
 const all=sum+missing.reduce((s,m)=>s+m.value,0);
 const rs=used.map(u=>returns(u.pts)),w=used.map(u=>u.value/sum);
 const cov=rs.map(x=>rs.map(y=>covariance(x,y)));
 const port=b.map((_,i)=>rs.reduce((s,r,k)=>s+r[i]*w[k],0)),varP=covariance(port,port);
 const curve=r=>{let g=1;return[1,...r.map(x=>g*=1+x)]};
 const items=used.map((u,i)=>{
  const c=curve(rs[i]);
  return{ticker:u.ticker,weight:w[i],vol:Math.sqrt(cov[i][i]*YEAR_DAYS),beta:covariance(rs[i],b)/varB,ret:c.at(-1)-1,
   drawdown:drawdown(c).worst,share:varP?w[i]*cov[i].reduce((s,v,k)=>s+v*w[k],0)/varP:0};
 });
 const pc=curve(port),bc=curve(b);
 return{items,corr:cov.map((row,i)=>row.map((v,k)=>v/Math.sqrt(cov[i][i]*cov[k][k]))),
  vol:Math.sqrt(varP*YEAR_DAYS),beta:covariance(port,b)/varB,corrBench:covariance(port,b)/Math.sqrt(varP*varB),
  ret:pc.at(-1)-1,drawdown:drawdown(pc),worstDay:Math.min(...port),bestDay:Math.max(...port),
  bench:{vol:Math.sqrt(varB*YEAR_DAYS),ret:bc.at(-1)-1,drawdown:drawdown(bc)},
  dates:cal,curve:pc,benchCurve:bc,missing:missing.map(m=>m.ticker),coverage:all?sum/all:0};
}
// 1 divided by the sum of squared weights: how many equal-sized holdings this is worth.
function effectiveHoldings(open){
 const t=open.reduce((s,p)=>s+p.value,0);
 return t?1/open.reduce((s,p)=>s+(p.value/t)**2,0):0;
}

// Split new money so the portfolio moves towards its targets without selling anything.
function buyPlan(open,targets,amount){
 const sum=targets.reduce((s,t)=>s+(Number(t.pct)||0),0);
 if(!sum)return[];
 const held=Object.fromEntries(open.map(p=>[p.ticker,p.value]));
 const total=open.reduce((s,p)=>s+p.value,0)+amount;
 const rows=targets.map(t=>{const target=t.pct/sum,now=held[t.ticker]||0;return{ticker:t.ticker,target,now,gap:Math.max(0,total*target-now)}});
 const gaps=rows.reduce((s,r)=>s+r.gap,0);
 return rows.map(r=>{const buy=gaps?amount*r.gap/gaps:0;return{...r,buy,after:total?(r.now+buy)/total:0}});
}

// Squarified treemap: rectangles whose area matches each item's size.
function treemap(items,x,y,w,h){
 const out=[],list=items.filter(i=>i.size>0).sort((a,b)=>b.size-a.size);
 const total=list.reduce((s,i)=>s+i.size,0);
 if(!total||w<=0||h<=0)return out;
 const k=w*h/total,worst=(row,side)=>{const s=row.reduce((a,i)=>a+i.size*k,0);return Math.max(side*side*row[0].size*k/(s*s),s*s/(side*side*row.at(-1).size*k))};
 let i=0;
 while(i<list.length){
  const side=Math.min(w,h),row=[list[i++]];
  while(i<list.length&&worst([...row,list[i]],side)<=worst(row,side))row.push(list[i++]);
  const area=row.reduce((a,r)=>a+r.size*k,0),thick=area/side;let at=0;
  for(const r of row){
   const len=r.size*k/thick;
   out.push(w>=h?{...r,x,y:y+at,w:thick,h:len}:{...r,x:x+at,y,w:len,h:thick});at+=len;
  }
  if(w>=h){x+=thick;w-=thick}else{y+=thick;h-=thick}
 }
 return out;
}

const api={byTime,dividendAmount,daysBetween,shiftDate,indexOnOrBefore,pricePoints,closeOn,positions,history,rangeStart,period,
 xirr,moneyWeighted,sameMoneyIn,drawdown,monthly,equalWeight,risk,effectiveHoldings,buyPlan,treemap};
if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.Calc=api;
})(typeof window==="undefined"?globalThis:window);
