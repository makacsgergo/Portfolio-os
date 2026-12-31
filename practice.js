// Swing-trading practice maths: order fees, the paper portfolios and the trade journal.
// No page access here, so tests/practice.test.js can run it in Node. All amounts are in USD.
(function(root){
"use strict";
const Calc=root.Calc||require("./calc.js");
const SLOTS=10;
// fee: {pct, spread} as fractions of the order, and min, the smallest commission.
const orderCost=(value,fee)=>value>0?Math.max(value*fee.pct,fee.min)+value*fee.spread:0;
// Largest order that, with its own cost, fits in the cash given.
function affordable(cash,fee){
 const v=Math.min((cash-fee.min)/(1+fee.spread),cash/(1+fee.pct+fee.spread));
 return Math.max(0,v);
}
// How far the price must rise before selling returns what the trade cost in full.
function breakEven(value,fee){
 if(!(value>0))return null;
 const buy=orderCost(value,fee),need=value+buy;
 const gross=Math.max((need+fee.min)/(1-fee.spread),need/(1-fee.pct-fee.spread));
 return{buy,sell:orderCost(gross,fee),rise:gross/value-1};
}

const points=(prices,t)=>Calc.pricePoints(prices,t);
const latest=(p,date)=>{const v=Calc.closeOn(p,date);return v==null?null:v};
const worth=p=>p.cash+p.positions.reduce((s,x)=>s+x.qty*x.last,0);

// Sell what has left the top 20, then fill the free places from the top 10. The rest is left alone.
function follow(p,month,date,prices,fee){
 const listed=new Set(month.ranks.map(r=>r.ticker)),unknown=new Set(month.missing||[]);
 for(const x of p.positions.filter(x=>!listed.has(x.ticker)&&!unknown.has(x.ticker))){
  const value=x.qty*x.last,cost=orderCost(value,fee);
  p.cash+=value-cost;p.positions=p.positions.filter(y=>y!==x);
  p.trades.push({date,ticker:x.ticker,type:"SELL",qty:x.qty,price:x.last,fee:cost,profit:value-cost-x.cost});
 }
 const slot=worth(p)/SLOTS;
 for(const r of month.ranks.slice(0,SLOTS)){
  if(p.positions.length>=SLOTS)break;
  if(p.positions.some(x=>x.ticker===r.ticker))continue;
  const price=latest(points(prices,r.ticker),date),room=Math.min(slot,p.cash);
  if(!price||room<slot/2)continue;
  const value=affordable(room,fee);if(!value)continue;
  const cost=orderCost(value,fee);
  p.cash-=value+cost;p.positions.push({ticker:r.ticker,qty:value/price,last:price,cost:value+cost,since:date});
  p.trades.push({date,ticker:r.ticker,type:"BUY",qty:value/price,price,fee:cost});
 }
 p.signal=month.signal;
}
// A new paper portfolio buys the latest monthly top 10 at the latest close.
function start(capital,momentum,prices,fee){
 const cal=prices?.tickers?.SPY?.dates,month=momentum?.months?.at(-1);
 if(!cal?.length||!month||!(capital>0))return null;
 const date=cal.at(-1),p={capital,cash:capital,start:date,last:date,positions:[],trades:[],log:[]};
 follow(p,month,date,prices,fee);
 if(!p.positions.length)return null;
 // The index gets the same money and pays one buying cost, as a single fund would.
 p.benchUnits=affordable(capital,fee)/prices.tickers.SPY.closes.at(-1);
 p.log.push({date,value:worth(p),bench:p.benchUnits*prices.tickers.SPY.closes.at(-1)});
 return p;
}
// Bring a paper portfolio up to the latest prices, one trading day at a time.
function update(saved,momentum,prices,fee){
 const spy=points(prices,"SPY");if(!saved||!spy)return saved;
 const days=spy.dates.filter(d=>d>saved.last);if(!days.length)return saved;
 const p=structuredClone(saved);
 // Feeds restate old prices after a split. Compare the last price seen with what it is now.
 for(const x of p.positions){
  const now=latest(points(prices,x.ticker),p.last);
  if(now&&Math.abs(now/x.last-1)>.1){x.qty*=x.last/now;x.last=now}
 }
 for(const date of days){
  for(const x of p.positions)x.last=latest(points(prices,x.ticker),date)??x.last;
  const due=(momentum?.months||[]).filter(m=>m.signal>p.signal&&m.trade<=date).at(-1);
  if(due)follow(p,due,date,prices,fee);
  p.last=date;p.log.push({date,value:worth(p),bench:p.benchUnits*Calc.closeOn(spy,date)});
 }
 return p;
}

/* The trend rule and the fund rotation. Both follow signals made after a close and trade at the next one. */
const SP="CSSPX",PLACES={trend:1,rotation:4};
const fundPrices=f=>({tickers:Object.fromEntries(Object.entries(f.values).map(([t,closes])=>[t,{dates:f.dates,closes}]))});
const signals=(kind,f)=>kind==="trend"?(f.trend?.changes||[]).map(c=>({signal:c.signal,want:c.hold?[SP]:[],missing:[]})):(f.months||[]).map(m=>({signal:m.signal,want:m.picks,missing:m.missing}));
// Sell what is no longer wanted and buy what is new. Funds that stay are left alone.
function followFunds(p,s,places,date,prices,fee){
 for(const x of p.positions.filter(x=>!s.want.includes(x.ticker)&&!s.missing.includes(x.ticker))){
  const value=x.qty*x.last,cost=orderCost(value,fee);
  p.cash+=value-cost;p.positions=p.positions.filter(y=>y!==x);
  p.trades.push({date,ticker:x.ticker,type:"SELL",qty:x.qty,price:x.last,fee:cost,profit:value-cost-x.cost});
 }
 const slot=worth(p)/places;
 for(const ticker of s.want){
  if(p.positions.length>=places)break;
  if(p.positions.some(x=>x.ticker===ticker))continue;
  const price=latest(points(prices,ticker),date),room=Math.min(slot,p.cash);
  if(!price||room<slot/2)continue;
  const value=affordable(room,fee);if(!value)continue;
  const cost=orderCost(value,fee);
  p.cash-=value+cost;p.positions.push({ticker,qty:value/price,last:price,cost:value+cost,since:date});
  p.trades.push({date,ticker,type:"BUY",qty:value/price,price,fee:cost});
 }
 p.signal=s.signal;
}
// Starts from the signal in force today, which can mean waiting in cash.
function startFunds(kind,capital,funds,fee){
 const date=funds?.dates?.at(-1);if(!date||!(capital>0))return null;
 const s=signals(kind,funds).filter(s=>s.signal<date).at(-1),prices=fundPrices(funds),price=latest(points(prices,SP),date),units=affordable(capital,fee)/price;
 if(!s||!price||!affordable(capital/PLACES[kind],fee))return null;
 const p={kind,capital,cash:capital,start:date,last:date,positions:[],trades:[],log:[],benchUnits:units};
 followFunds(p,s,PLACES[kind],date,prices,fee);
 p.log.push({date,value:worth(p),bench:units*price});
 return p;
}
function updateFunds(saved,funds,fee){
 const days=(saved&&funds?.dates||[]).filter(d=>d>saved.last);if(!days.length)return saved;
 const p=structuredClone(saved),prices=fundPrices(funds),all=signals(p.kind,funds),pts={};
 const at=(t,d)=>latest(pts[t]??=points(prices,t),d);
 for(const date of days){
  for(const x of p.positions)x.last=at(x.ticker,date)??x.last;
  const due=all.filter(s=>s.signal>p.signal&&s.signal<date).at(-1);
  if(due)followFunds(p,due,PLACES[p.kind],date,prices,fee);
  p.last=date;p.log.push({date,value:worth(p),bench:p.benchUnits*at(SP,date)});
 }
 return p;
}
// How far the S&P 500 fund closed from its 200-day average, for the days that have one.
function trendGap(funds){
 const v=funds?.values?.[SP]||[],out={dates:[],gaps:[]};let sum=0;
 v.forEach((x,i)=>{sum+=x-(i>=200?v[i-200]:0);if(i>=199){out.dates.push(funds.dates[i]);out.gaps.push(x/(sum/200)-1)}});
 return out;
}

// Pair each sale with the earliest shares still held, so every finished or open trade is one row.
function roundTrips(txs){
 const lots={},out=[];
 for(const x of (txs||[]).filter(x=>(x.type==="BUY"||x.type==="SELL")&&x.ticker&&x.date&&x.qty>0).sort(Calc.byTime)){
  const q=lots[x.ticker]??=[],fee=Number(x.commission)||0;
  if(x.type==="BUY"){q.push({qty:x.qty,cost:(x.qty*x.price+fee)/x.qty,date:x.date});continue}
  const total=Math.min(x.qty,q.reduce((s,l)=>s+l.qty,0)),each=x.price-fee/x.qty;let left=total;
  while(left>1e-9&&q.length){
   const l=q[0],n=Math.min(left,l.qty);
   out.push({ticker:x.ticker,from:l.date,to:x.date,cost:n*l.cost,value:n*each,open:false});
   l.qty-=n;left-=n;if(l.qty<1e-9)q.shift();
  }
 }
 for(const[ticker,q]of Object.entries(lots))for(const l of q)out.push({ticker,from:l.date,to:null,cost:l.qty*l.cost,qty:l.qty,open:true});
 return out;
}
// A pretend trade is an amount put into a stock at a price, with both orders paid for.
function pretend(j,price,fee){
 const cost=j.amount+orderCost(j.amount,fee),sell=j.sellPrice||price;
 if(!sell)return{cost,value:null};
 const gross=j.amount*sell/j.buyPrice;
 return{cost,value:gross-orderCost(gross,fee)};
}
// Index move between two dates, or null when its prices do not reach back that far.
function indexMove(bench,from,to){
 const a=Calc.closeOn(bench,from),b=to?Calc.closeOn(bench,to):bench?.closes.at(-1);
 return a&&b?b/a-1:null;
}

const api={SLOTS,SP,PLACES,startFunds,updateFunds,trendGap,orderCost,affordable,breakEven,start,update,worth,roundTrips,pretend,indexMove};
if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.Practice=api;
})(typeof window==="undefined"?globalThis:window);
