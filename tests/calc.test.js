// Run with: node --test tests/
const test=require("node:test"),assert=require("node:assert/strict"),C=require("../calc.js");
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,`${a} is not close to ${b}`);
const prices={tickers:{
 AAA:{dates:["2026-01-01","2026-01-02","2026-01-05","2026-02-02"],closes:[10,10,12,15]},
 BBB:{dates:["2026-01-01","2026-01-02","2026-01-05","2026-02-02"],closes:[20,20,20,10]}}};
const buy=(ticker,date,qty,price,commission=0)=>({ticker,date,qty,price,commission,type:"BUY"});
const sell=(...a)=>({...buy(...a),type:"SELL"});

test("adding money at an unchanged price is not a gain",()=>{
 const h=C.history([buy("AAA","2026-01-01",1,10),buy("AAA","2026-01-02",9,10)],prices);
 near(h.index[1],1);near(C.period(h,"ALL").pl,60-10);near(h.index.at(-1),1.5);
});
test("contributions add up to the total profit",()=>{
 const h=C.history([buy("AAA","2026-01-01",10,10,1),buy("BBB","2026-01-02",5,20),sell("AAA","2026-01-05",5,12,1),
  {ticker:"BBB",date:"2026-01-05",type:"DIVIDEND",qty:1,price:3}],prices);
 for(const r of ["ALL","1D","1M"]){const p=C.period(h,r);near(p.contribution.reduce((s,c)=>s+c.pl,0),p.pl)}
 near(C.period(h,"ALL").pl,(5*15-10*10-1+60-1)+(5*10-100+3));
});
test("total profit equals unrealised, realised and dividends",()=>{
 const tx=[buy("AAA","2026-01-01",10,10,1),buy("AAA","2026-01-02",10,10),sell("AAA","2026-01-05",5,12,1),{ticker:"AAA",date:"2026-01-05",type:"DIVIDEND",qty:1,price:3}];
 const p=C.positions(tx,prices),h=C.history(tx,prices);
 near(p.open.reduce((s,x)=>s+x.pl,0)+p.realized+p.dividends,C.period(h,"ALL").pl);
 near(p.open[0].value,h.value.at(-1));
});
test("a ticker with no price feed uses the typed price, else the last trade",()=>{
 const tx=[buy("ZZZ","2026-01-01",2,50)];
 assert.equal(C.positions(tx,prices).open[0].priceKind,"trade");
 const m=C.positions(tx,prices,{ZZZ:{price:60,date:"2026-02-01"}}).open[0];
 assert.equal(m.priceKind,"manual");near(m.pl,20);
});
test("money-weighted return",()=>{
 near(C.xirr([{date:"2025-01-01",amount:-100},{date:"2026-01-01",amount:110}]),0.1);
 near(C.xirr([{date:"2025-01-01",amount:-100},{date:"2026-01-01",amount:50}]),-0.5);
});
test("same money in a benchmark",()=>{
 const h=C.history([buy("AAA","2026-01-01",10,10),buy("AAA","2026-01-05",10,12)],prices);
 near(C.sameMoneyIn(h,{dates:prices.tickers.BBB.dates,closes:[20,20,20,10]}).at(-1),50+60);
});
test("drawdown and monthly returns",()=>{
 const d=C.drawdown([1,2,1,1.5,3,2.4]);near(d.worst,-0.5);assert.deepEqual([d.from,d.to],[1,2]);near(d.now,-0.2);
 assert.deepEqual(C.monthly(["2026-01-05","2026-01-30","2026-02-02"],[1.1,1.2,1.5]).map(m=>[m.month,+m.ret.toFixed(4)]),[["2026-01",.2],["2026-02",.25]]);
});
test("buy plan spends exactly the amount and never sells",()=>{
 const plan=C.buyPlan([{ticker:"AAA",value:900},{ticker:"BBB",value:100}],[{ticker:"AAA",pct:50},{ticker:"BBB",pct:50}],400);
 near(plan.reduce((s,r)=>s+r.buy,0),400);near(plan[0].buy,0);near(plan[1].buy,400);
});
test("risk: a holding identical to the benchmark has beta 1, and shares of risk sum to 1",()=>{
 const dates=Array.from({length:120},(_,i)=>C.shiftDate("2026-01-01",i)),walk=k=>{let v=100;return dates.map((_,i)=>v*=1+Math.sin(i*k)/50)};
 const p={tickers:{X:{dates,closes:walk(1.3)},Y:{dates,closes:walk(2.1)}}},bench={dates,closes:p.tickers.X.closes};
 near(C.risk([{ticker:"X",value:1}],p,bench).beta,1);
 const r=C.risk([{ticker:"X",value:3},{ticker:"Y",value:1},{ticker:"NEW",value:4}],p,bench);
 near(r.items.reduce((s,i)=>s+i.share,0),1);near(r.corr[0][0],1);near(r.coverage,.5);assert.deepEqual(r.missing,["NEW"]);
});
test("treemap areas match sizes and stay inside the box",()=>{
 const r=C.treemap([{size:5},{size:3},{size:1},{size:1}],0,0,100,50);
 near(r.reduce((s,x)=>s+x.w*x.h,0),5000);near(r[0].w*r[0].h,2500);
 r.forEach(x=>assert.ok(x.x>=-1e-9&&x.y>=-1e-9&&x.x+x.w<=100.001&&x.y+x.h<=50.001));
});
