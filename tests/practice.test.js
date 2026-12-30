// Run with: node --test tests/*.test.js
const test=require("node:test"),assert=require("node:assert/strict"),P=require("../practice.js");
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,`${a} is not close to ${b}`);
const fee={pct:.0025,min:1,spread:.0005},free={pct:0,min:0,spread:0};
const D=["2026-01-30","2026-02-02","2026-02-27","2026-03-02","2026-03-03"];
const names=n=>Array.from({length:n},(_,i)=>"T"+i);
const feed=(over={})=>({tickers:Object.fromEntries(["SPY",...names(40)].map(t=>[t,{dates:D,closes:over[t]||[10,10,10,10,10]}]))});
const cut=(p,n)=>({tickers:Object.fromEntries(Object.entries(p.tickers).map(([t,s])=>[t,{dates:s.dates.slice(0,n),closes:s.closes.slice(0,n)}]))});
const month=(signal,trade,list,missing=[])=>({signal,trade,ranks:list.map(ticker=>({ticker,ret:1})),missing});
const jan=month("2026-01-30","2026-02-02",names(20)),both={months:[jan]};

test("minimum fee applies to small orders, percentage to large ones",()=>{
 near(P.orderCost(100,fee),1.05);near(P.orderCost(10000,fee),30);
});
test("breaking even returns exactly what the trade cost",()=>{
 for(const v of [50,390,401,5000]){const b=P.breakEven(v,fee),gross=v*(1+b.rise);near(gross-P.orderCost(gross,fee),v+b.buy)}
});
test("an affordable order never overspends",()=>{
 for(const c of [5,100,401,9000]){const v=P.affordable(c,fee);near(v+P.orderCost(v,fee),c)}
 assert.equal(P.affordable(.5,fee),0);
});
test("start buys ten equal places and spends the money",()=>{
 const p=P.start(1000,both,cut(feed(),2),fee);
 assert.equal(p.positions.length,10);assert.ok(p.cash>=0&&p.cash<1);
 near(P.worth(p)+p.trades.reduce((s,t)=>s+t.fee,0),1000);
});
test("monthly change keeps top 20, sells the rest and refills once",()=>{
 const p=P.start(1000,both,cut(feed(),2),free);
 const feb=month("2026-02-27","2026-03-02",[...names(30).slice(20,30),...names(9)]),m={months:[jan,feb]};
 const q=P.update(p,m,feed(),free);
 assert.deepEqual(q.positions.map(x=>x.ticker).sort(),["T0","T1","T2","T20","T3","T4","T5","T6","T7","T8"]);
 assert.equal(q.trades.filter(t=>t.type==="SELL").length,1);
 assert.equal(q.trades.at(-1).date,"2026-03-02");near(P.worth(q),1000);assert.equal(q.log.length,4);
 assert.equal(P.update(q,m,feed(),free),q);
 assert.equal(p.positions.length,10,"the saved copy is not changed");
});
test("a held stock whose data is missing is not sold",()=>{
 const p=P.start(1000,both,cut(feed(),2),free);
 const q=P.update(p,{months:[jan,month("2026-02-27","2026-03-02",names(9),["T9"])]},feed(),free);
 assert.equal(q.trades.filter(t=>t.type==="SELL").length,0);
});
test("updating daily or in one go gives the same result",()=>{
 const f=feed({T0:[10,11,12,13,14],T9:[10,9,8,7,6],SPY:[100,101,102,103,104]}),m={months:[jan,month("2026-02-27","2026-03-02",names(30).slice(1,9).concat("T25","T26"))]};
 const p=P.start(1000,both,cut(f,1),fee);let step=p;
 for(let n=2;n<=5;n++)step=P.update(step,n>3?m:both,cut(f,n),fee);
 assert.deepEqual(step,P.update(p,m,f,fee));
});
test("a stock split does not change the value",()=>{
 const p=P.start(1000,both,cut(feed(),2),free);
 const q=P.update(p,both,feed({T3:[1,1,1,1,1]}),free);
 near(P.worth(q),1000);near(q.positions.find(x=>x.ticker==="T3").qty,100);
});
test("sales are paired with the earliest shares, fees included",()=>{
 const t=(type,date,qty,price,commission=0)=>({ticker:"A",type,date,qty,price,commission});
 const r=P.roundTrips([t("BUY","2026-01-01",10,10,1),t("BUY","2026-01-05",10,20),t("SELL","2026-01-09",15,30,3)]);
 assert.equal(r.length,3);near(r[0].cost,101);near(r[0].value,298);near(r[1].cost,100);near(r[1].value,149);
 assert.ok(r[2].open);near(r[2].qty,5);
});
test("a pretend trade pays for both orders",()=>{
 near(P.pretend({amount:1000,buyPrice:10},10,fee).value-P.pretend({amount:1000,buyPrice:10},10,fee).cost,-6);
 assert.equal(P.pretend({amount:1000,buyPrice:10},null,fee).value,null);
});
test("index move is empty before its prices begin",()=>{
 const b={dates:D,closes:[10,11,12,13,14]};
 assert.equal(P.indexMove(b,"2025-01-01"),null);near(P.indexMove(b,"2026-01-31","2026-03-01"),.2);
});
