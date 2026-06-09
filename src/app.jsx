const { useState, useEffect, useRef, useCallback } = React;

const FF1="'Space Grotesk',sans-serif";
const FF2="'Space Mono',monospace";
const FF3="'Inter',sans-serif";

// ── Dark "BlackRock" theme: near-black canvas, orange/yellow accents ──
// The blueXXX ramp is repurposed as the orange→gold accent ramp; *Bg tokens
// become deep hue-tinted fills. Light text lives on `white`/`ink`.
const C = {
  white:"#F4EFE6",bg:"#0A0A0B",card:"#19171A",
  blue50:"#181410",blue100:"#221A12",blue200:"#3A2D1B",blue300:"#F5C566",
  blue400:"#FB923C",blue500:"#F97316",blue600:"#FF9D2E",blue700:"#C2570C",
  navy:"#121013",navyLight:"#2A2620",ink:"#F4EFE6",muted:"#9C9488",faint:"#6F6A60",border:"#2C2A26",
  green:"#34D399",greenBg:"#10271C",amber:"#FBBF24",amberBg:"#2A2009",
  red:"#FB6F84",redBg:"#2C1014",redDeep:"#F43F5E",cyan:"#34D6EC",cyanBg:"#082329",
  purple:"#A78BFA",purpleBg:"#1B1430",
};

// ════════════════════════════════════════════════════════════════════
//  DEAL REGISTRY — three asset classes, each fully self-contained.
//  The simulation engine is generic; per-deal `terms` relabel the display.
// ════════════════════════════════════════════════════════════════════

// shared offtaker revenue-share matrix (4 obligors × 6 facilities, columns sum→1)


function oblNotchDown(r,n){
  if(r==="NR")return "NR";
  const i=OBL_SCALE.indexOf(r);
  if(i<0)return r;
  return OBL_SCALE[Math.max(1,i-n)];
}

function initObligor(def){
  return{
    ...def,
    issueRating:def.creditRating,
    currentRating:def.creditRating,
    regime:"healthy",      // healthy | stressed | defaulted
    payFactor:1,           // fraction of contracted revenue actually collected
    daysStressed:0,
    revenue:0,pct:0,
  };
}

function tickObligor(o,tick){
  let c={...o};
  const script=o.script||[];
  for(const ev of script){ if(ev.tick===tick&&ev.action==="regime") c.regime=ev.value; }
  // stochastic migration driven by the rating's default hazard
  if(c.regime!=="defaulted"){
    const hz=OBLIGOR_HAZARD[c.currentRating]??0.006;
    if(c.regime==="healthy"){
      if(Math.random()<hz*6) c.regime="stressed";
    }else if(c.regime==="stressed"){
      if(Math.random()<hz*5) c.regime="defaulted";
      else if(c.daysStressed>5&&Math.random()<0.07) c.regime="healthy"; // cure
    }
  }
  if(c.regime==="defaulted"){
    c.payFactor=0; c.currentRating="D"; c.daysStressed+=1;
  }else if(c.regime==="stressed"){
    c.daysStressed+=1;
    c.payFactor=0.48+Math.random()*0.14;            // partial payment ~48–62%
    c.currentRating=oblNotchDown(c.issueRating,2);    // distressed → down ~2 notches
  }else{
    c.payFactor=1; c.currentRating=c.issueRating; c.daysStressed=0;
  }
  return c;
}

const CLUSTER_DEFS=DEALS.gpu.facilities;

const REGIME_PARAMS={
  healthy:   {utilDrift:0.05, utilStd:3,  failProb:0.001},
  stressed:  {utilDrift:-0.6, utilStd:7,  failProb:0.012},
  distressed:{utilDrift:-1.4, utilStd:11, failProb:0.07},
  offline:   {utilDrift:0,    utilStd:0,  failProb:0},
};
const regimeDiscount={healthy:1.0,stressed:0.91,distressed:0.77,offline:0};

const INITIAL_GPU_PRICE=2.49;

function initCluster(def,deal){
  const mp=(deal&&deal.marketPrice)||INITIAL_GPU_PRICE;
  const val=def.valuePerUnit ?? (deal&&deal.valuePerUnit) ?? 145000;
  return{
    ...def,regime:"healthy",
    utilisation:83+Math.random()*7,
    gpusOffline:Math.floor(Math.random()*3),
    uptime:99.9-Math.random()*0.15,
    revenuePerGPUHour:mp*0.78,
    thermalHeadroom:28+Math.random()*5,
    powerDrawKW:1200+Math.random()*80,
    utilisationHistory:Array(30).fill(0).map(()=>83+Math.random()*6),
    revenueHistory:Array(30).fill(mp*0.78),
    eligible:true,eligibilityFlags:[],
    gpuValuePerUnit:val,trail7Util:84,marketPrice:mp,
  };
}

function randn(std){
  const u1=Math.max(1e-10,Math.random()),u2=Math.random();
  return std*Math.sqrt(-2*Math.log(u1))*Math.cos(2*Math.PI*u2);
}

function tickCluster(cluster,tick,marketPrice){
  const script=cluster.script||[];
  let c={...cluster,utilisationHistory:[...cluster.utilisationHistory],revenueHistory:[...cluster.revenueHistory]};
  for(const ev of script){
    if(ev.tick===tick){
      if(ev.action==="regime") c.regime=ev.value;
      if(ev.action==="offline"){c.gpusOffline=Math.min(c.gpusOffline+ev.gpus,c.gpuCount);c.regime="distressed";}
    }
  }
  const p=REGIME_PARAMS[c.regime];
  if(c.regime==="offline"){c.utilisation=0;c.uptime=0;c.revenuePerGPUHour=0;}
  else{
    c.utilisation=Math.max(0,Math.min(100,c.utilisation+p.utilDrift+randn(p.utilStd*0.28)));
    if(Math.random()<p.failProb) c.gpusOffline=Math.min(c.gpusOffline+Math.ceil(Math.random()*6),c.gpuCount-10);
    c.uptime=((c.gpuCount-c.gpusOffline)/c.gpuCount)*100;
    c.revenuePerGPUHour=marketPrice*(c.utilisation/100)*regimeDiscount[c.regime];
    c.thermalHeadroom=Math.max(5,Math.min(40,100-c.utilisation*0.62+randn(2)));
    c.powerDrawKW=800+c.utilisation*5.2+randn(15);
  }
  c.gpuValuePerUnit*=(1-0.0002);
  c.utilisationHistory.push(c.utilisation);
  if(c.utilisationHistory.length>60)c.utilisationHistory.shift();
  c.revenueHistory.push(c.revenuePerGPUHour);
  if(c.revenueHistory.length>60)c.revenueHistory.shift();
  const flags=[];
  const trail7Util=c.utilisationHistory.slice(-7).reduce((a,b)=>a+b,0)/7;
  if(trail7Util<40)flags.push("UTIL_BREACH");
  if(c.utilisationHistory.slice(-30).reduce((a,b)=>a+(b>0?99.8:0),0)/30<99.0)flags.push("UPTIME_BREACH");
  if(c.gpusOffline/c.gpuCount>0.15)flags.push("OFFLINE_BREACH");
  c.eligible=flags.length===0;c.eligibilityFlags=flags;c.trail7Util=trail7Util;
  return c;
}

function computePoolMetrics(clusters,covenants,obligors,deal){
  const cv=covenants||DEAL_DEFAULT.covenants;
  const dl=deal||DEAL_DEFAULT;
  const obls=obligors||OBLIGORS;
  const eligible=clusters.filter(c=>c.eligible);
  const eligibleValue=eligible.reduce((s,c)=>s+(c.gpuCount-c.gpusOffline)*c.gpuValuePerUnit,0);
  const totalValue=clusters.reduce((s,c)=>s+(c.gpuCount-c.gpusOffline)*c.gpuValuePerUnit,0);
  const totalGPUs=clusters.reduce((s,c)=>s+c.gpuCount,0);
  const onlineGPUs=clusters.reduce((s,c)=>s+(c.gpuCount-c.gpusOffline),0);
  const waUtil=clusters.reduce((s,c)=>s+c.utilisation*c.gpuCount,0)/totalGPUs;

  // per-cluster collection factor: Σ obligor revShare × payFactor (= 1 when all obligors current)
  const collFactor=ci=>obls.reduce((s,o)=>s+(o.revShare[ci]||0)*(o.payFactor??1),0);
  const grossOf=c=>c.revenuePerGPUHour*(c.gpuCount-c.gpusOffline)*8760;
  // contracted (gross) revenue and collected revenue after obligor pay-factors
  const grossAnnualRevenue=eligible.reduce((s,c)=>s+grossOf(c),0);
  const annualRevenue=eligible.reduce((s,c)=>s+grossOf(c)*collFactor(clusters.indexOf(c)),0);
  const annualInterest=dl.tranches.slice(0,3).reduce((s,t)=>s+t.balance*(dl.sofr+t.spread/10000),0);
  const scheduledPrincipal=dl.tranches.slice(0,3).reduce((s,t)=>s+t.balance*0.005*12,0); // annual scheduled amortisation

  // obligor revenue — contracted vs collected
  const contractedRev=obls.map(o=>clusters.reduce((s,c)=>s+grossOf(c)*(o.revShare[clusters.indexOf(c)]||0),0));
  const contractedTotal=contractedRev.reduce((a,b)=>a+b,0)||1;
  const obligorRevenue=obls.map((obl,oi)=>{
    const collected=contractedRev[oi]*(obl.payFactor??1);
    return{...obl,revenue:collected,contractedRevenue:contractedRev[oi],
      contractedPct:contractedRev[oi]/contractedTotal};
  });
  const collectedTotal=obligorRevenue.reduce((s,o)=>s+o.revenue,0)||1;
  obligorRevenue.forEach(o=>{o.pct=o.revenue/collectedTotal;});
  const maxObligorPct=Math.max(...obligorRevenue.map(o=>o.contractedPct)); // exposure basis
  const hhi=obligorRevenue.reduce((s,o)=>s+o.contractedPct*o.contractedPct,0); // Herfindahl index

  // weighted-average obligor credit spread, by contracted exposure
  const RS=OBLIGOR_RATING_SPREAD;
  const obligorCreditSpread=obligorRevenue.reduce((s,o)=>s+o.contractedPct*(RS[o.currentRating]??RS.NR),0);
  const obligorBaseSpread =obligorRevenue.reduce((s,o)=>s+o.contractedPct*(RS[o.issueRating]??RS.NR),0);
  const obligorSpreadPrem=Math.max(0,obligorCreditSpread-obligorBaseSpread);
  const defaultedObligors=obligorRevenue.filter(o=>o.regime==="defaulted");
  const stressedObligors =obligorRevenue.filter(o=>o.regime==="stressed");
  const revLossPct=grossAnnualRevenue>0?1-annualRevenue/grossAnnualRevenue:0; // share of contracted rev not collected

  return{
    eligibleValue,totalValue,eligibleCount:eligible.length,totalCount:clusters.length,
    waUtil,annualRevenue,grossAnnualRevenue,annualInterest,scheduledPrincipal,
    ocRatio:eligibleValue/dl.notesOutstanding,
    icRatio:(annualRevenue-cv.seniorFees*12)/annualInterest,
    dscr:(annualRevenue-cv.seniorFees*12)/(annualInterest+scheduledPrincipal),
    obsAdjOCRatio:eligibleValue/dl.notesOutstanding,
    onlineGPUs,totalGPUs,obligorRevenue,maxObligorPct,hhi,
    obligorCreditSpread,obligorBaseSpread,obligorSpreadPrem,
    defaultedObligors,stressedObligors,
    defaultedCount:defaultedObligors.length,revLossPct,
  };
}

function evaluateTriggers(clusters,pool,covenants,revPeak){
  const cv=covenants||DEAL_DEFAULT.covenants;
  const triggers=[];
  for(const c of clusters){
    const recent=c.utilisationHistory.slice(-cv.utilisationTriggerDays);
    if(recent.length>=cv.utilisationTriggerDays&&recent.every(u=>u<cv.utilisationTrigger))
      triggers.push({id:`PERF_${c.id}`,type:"PERFORMANCE",severity:"HIGH",cluster:c.id,label:c.label,
        message:`${c.label} util ${c.utilisation.toFixed(1)}% < ${cv.utilisationTrigger}% for ${cv.utilisationTriggerDays}+ days`,
        structuralResponse:"CASH_TRAP"});
    if(c.gpusOffline/c.gpuCount>cv.offlineTriggerPct)
      triggers.push({id:`SUB_${c.id}`,type:"SUBSTITUTION",severity:"CRITICAL",cluster:c.id,label:c.label,
        message:`${c.label}: ${c.gpusOffline} GPUs down (${((c.gpusOffline/c.gpuCount)*100).toFixed(1)}%)`,
        structuralResponse:"REMOVE_FROM_POOL",curePeriod:"10 BD"});
  }
  if(pool.ocRatio<cv.ocThreshold)
    triggers.push({id:"OC_BREACH",type:"OC_CURE",severity:"CRITICAL",
      message:`OC ${pool.ocRatio.toFixed(3)}x < ${cv.ocThreshold}x floor`,structuralResponse:"REDIRECT_PRINCIPAL"});
  if(pool.icRatio<cv.icThreshold)
    triggers.push({id:"IC_BREACH",type:"IC_CURE",severity:"HIGH",
      message:`IC ${pool.icRatio.toFixed(2)}x < ${cv.icThreshold}x floor`,structuralResponse:"SUSPEND_JUNIOR_INTEREST"});
  if(pool.dscr<(cv.dscrThreshold??1.08))
    triggers.push({id:"DSCR_BREACH",type:"DSCR_CURE",severity:"HIGH",
      message:`DSCR ${pool.dscr.toFixed(2)}x < ${(cv.dscrThreshold??1.08)}x floor`,structuralResponse:"CASH_TRAP"});
  if(pool.maxObligorPct>cv.maxSingleObligorPct)
    triggers.push({id:"CONC_BREACH",type:"CONCENTRATION",severity:"HIGH",
      message:`Single obligor ${(pool.maxObligorPct*100).toFixed(1)}% > ${cv.maxSingleObligorPct*100}% limit`,
      structuralResponse:"ELIGIBILITY_REVIEW"});

  // ── Obligor / tenant credit events ──
  for(const o of (pool.obligorRevenue||[])){
    if(o.regime==="defaulted")
      triggers.push({id:`DFLT_${o.id}`,type:"OBLIGOR_DEFAULT",severity:"CRITICAL",obligor:o.id,label:o.name,
        message:`${o.name} (was ${o.issueRating}) in DEFAULT — ${(o.contractedPct*100).toFixed(0)}% of contracted revenue lost`,
        structuralResponse:"RESERVE_DRAW",curePeriod:"—"});
    else if(o.regime==="stressed")
      triggers.push({id:`STR_${o.id}`,type:"OBLIGOR_STRESS",severity:"HIGH",obligor:o.id,label:o.name,
        message:`${o.name} downgraded to ${o.currentRating} · paying ${(o.payFactor*100).toFixed(0)}% of contracted revenue`,
        structuralResponse:"CASH_TRAP"});
  }
  // ── Revenue decline trigger (vs trailing peak) ──
  if(revPeak>0&&pool.annualRevenue<revPeak*(1-cv.revDeclineTrigger))
    triggers.push({id:"REV_DECLINE",type:"PERFORMANCE",severity:"HIGH",
      message:`Pool revenue down ${(((revPeak-pool.annualRevenue)/revPeak)*100).toFixed(0)}% from peak > ${(cv.revDeclineTrigger*100).toFixed(0)}% limit`,
      structuralResponse:"CASH_TRAP"});
  return triggers;
}

function computeWaterfall(pool,triggers,covenants,deal){
  const cv=covenants||DEAL_DEFAULT.covenants;
  const dl=deal||DEAL_DEFAULT;
  const cashTrapActive=triggers.some(t=>t.structuralResponse==="CASH_TRAP");
  const ocBreached=triggers.some(t=>t.id==="OC_BREACH");
  const icBreached=triggers.some(t=>t.id==="IC_BREACH");
  const monthlyRevenue=pool.annualRevenue/12;
  let remaining=monthlyRevenue;
  const steps=[];
  const alloc=(name,amount,note="",blocked=false)=>{
    if(blocked){steps.push({name,amount:0,note,remaining,blocked:true});return 0;}
    const a=Math.min(remaining,Math.max(0,amount));
    remaining=Math.max(0,remaining-a);
    steps.push({name,amount:a,note,remaining});return a;
  };
  alloc("Senior Fees",cv.seniorFees,"Trustee · Servicer · Admin");
  alloc("Class A Interest",dl.tranches[0].balance*(dl.sofr+dl.tranches[0].spread/10000)/12,"Priority payment");
  const bInt=dl.tranches[1].balance*(dl.sofr+dl.tranches[1].spread/10000)/12;
  icBreached?alloc("Class B Interest",0,"SUSPENDED — IC breach",true):alloc("Class B Interest",bInt);
  const cInt=dl.tranches[2].balance*(dl.sofr+dl.tranches[2].spread/10000)/12;
  (icBreached||ocBreached)?alloc("Class C Interest",0,"SUSPENDED — coverage breach",true):alloc("Class C Interest",cInt);
  if(ocBreached||icBreached)alloc("Coverage Cure → Cl. A Principal",Math.min(remaining,dl.tranches[0].balance*0.02),"Cure redirect");
  alloc("Class A Principal",dl.tranches[0].balance*0.005,"Scheduled");
  alloc("Class B Principal",dl.tranches[1].balance*0.005);
  alloc("Class C Principal",dl.tranches[2].balance*0.005);
  if(cashTrapActive)
    alloc("Cash Trap → Class A Principal",remaining,
      remaining>0?"CASH TRAP — equity blocked, diverted to senior":"CASH TRAP active — no excess cash this period (all absorbed by senior obligations)");
  else
    alloc("Equity / Residual",remaining,"Excess spread");
  return{steps,cashTrapActive,ocBreached,icBreached,monthlyRevenue};
}

function computeSecondaryPricing(pool,triggers,tick,covenants,deal){
  if(!pool)return null;
  const dl=deal||DEAL_DEFAULT;
  const cashTrapActive=triggers.some(t=>t.structuralResponse==="CASH_TRAP");
  const substitutionActive=triggers.some(t=>t.type==="SUBSTITUTION");
  const ocBreached=triggers.some(t=>t.id==="OC_BREACH");
  const icBreached=triggers.some(t=>t.id==="IC_BREACH");
  const concBreach=triggers.some(t=>t.id==="CONC_BREACH");

  const util=pool.waUtil;
  const ocRatio=pool.ocRatio;
  const hhi=pool.hhi||0;
  const obligorSpreadPrem=pool.obligorSpreadPrem||0; // weighted obligor credit-quality widening

  const rawHealth =
    Math.min(45, Math.max(0,(util-20)*0.56)) +    // util: 0→45 as util goes 20→100
    Math.min(25, Math.max(0,(ocRatio-1.0)*50)) +  // OC:   0→25 as OC goes 1.0→1.5
    Math.min(12, Math.max(0,((pool.icRatio||1.5)-1.0)*12)) + // IC: 0→12
    (cashTrapActive?-10:0) +
    (ocBreached?-14:0) +
    (icBreached?-8:0) +
    (substitutionActive?-5:0) +
    (concBreach?-3:0) -
    Math.min(6, tick*0.08);                       // slow obsolescence

  const healthScore = Math.max(5, Math.min(100, rawHealth));

  function trancheFairSpread(issueSpread, ceBuffer, wal, liqPrem){
    const stress = Math.max(0, (100 - healthScore) / 100);

    const ceProtection = ceBuffer > 0.25 ? 0.70 : ceBuffer > 0.12 ? 0.35 : 0.15;
    const trancheStress = Math.max(0, stress - ceProtection) / Math.max(0.01, 1 - ceProtection);

    const severity = ceBuffer > 0.25 ? 280 : ceBuffer > 0.12 ? 480 : 820;
    const creditPrem = Math.round(Math.pow(trancheStress, 1.3) * severity);

    const eventPrem =
      (cashTrapActive ? (ceBuffer>0.25?4:ceBuffer>0.12?22:65) : 0) +
      (ocBreached     ? (ceBuffer>0.25?6:ceBuffer>0.12?32:85) : 0) +
      (icBreached     ? (ceBuffer>0.25?2:ceBuffer>0.12?16:48) : 0) +
      (substitutionActive?(ceBuffer>0.25?3:ceBuffer>0.12?15:40):0);

    const obsPrem = Math.round(Math.min(tick*0.2,18)*(ceBuffer>0.25?0.08:ceBuffer>0.12?0.35:0.90));

    const concPrem = Math.round(Math.max(0,hhi-0.25)*150*(ceBuffer>0.25?0.08:ceBuffer>0.12?0.40:1.0));

    // obligor credit-quality premium — juniors bear more of tenant credit deterioration
    const obligorPrem = Math.round(obligorSpreadPrem*(ceBuffer>0.25?0.14:ceBuffer>0.12?0.42:0.85));

    return issueSpread + creditPrem + liqPrem + eventPrem + obsPrem + concPrem + obligorPrem;
  }

  function bondPrice(couponSpread, fairSpread, wal){
    const couponRate = dl.sofr + couponSpread/10000;
    const yieldRate  = dl.sofr + fairSpread/10000;
    if(Math.abs(yieldRate)<0.0001) return 100;
    const df = Math.pow(1+yieldRate, -wal);
    const annuity = (1-df)/yieldRate;
    return (couponRate*100*annuity + 100*df);
  }

  const trancheConfigs=dl.tranches.slice(0,3).map((t,i)=>({
    issueSpread:t.spread, ceBuffer:t.ceBuffer, wal:t.wal,
    liqPrem:[4,20,48][i], name:t.name,
  }));

  return dl.tranches.slice(0,3).map((tranche,i)=>{
    const cfg=trancheConfigs[i];
    const fairSpread=trancheFairSpread(cfg.issueSpread,cfg.ceBuffer,cfg.wal,cfg.liqPrem);
    const spreadWiden=fairSpread-cfg.issueSpread;

    const rawPrice=bondPrice(cfg.issueSpread,fairSpread,cfg.wal);
    const dollarPrice=Math.max(60,Math.min(106,rawPrice));

    const yld=dl.sofr+fairSpread/10000;
    const modDur=cfg.wal/(1+yld);

    const obligorPremBps=Math.round(obligorSpreadPrem*(cfg.ceBuffer>0.25?0.14:cfg.ceBuffer>0.12?0.42:0.85));
    const creditPrem=fairSpread-cfg.issueSpread-cfg.liqPrem-
      (cashTrapActive?(cfg.ceBuffer>0.25?5:cfg.ceBuffer>0.12?25:70):0)-
      (ocBreached?(cfg.ceBuffer>0.25?8:cfg.ceBuffer>0.12?35:90):0)-
      (icBreached?(cfg.ceBuffer>0.25?3:cfg.ceBuffer>0.12?20:55):0)-
      (substitutionActive?(cfg.ceBuffer>0.25?4:cfg.ceBuffer>0.12?18:45):0)-
      Math.round(Math.min(tick*0.3,25)*(cfg.ceBuffer>0.25?0.1:cfg.ceBuffer>0.12?0.4:1.0))-
      Math.round(Math.max(0,hhi-0.25)*200*(cfg.ceBuffer>0.25?0.1:cfg.ceBuffer>0.12?0.5:1.2))-
      obligorPremBps;

    const breakdown=[
      {label:"Pool Credit Risk", bps:Math.max(0,creditPrem),     color:"#FB923C"},
      {label:"Liquidity",        bps:cfg.liqPrem,                color:"#9A9488"},
      {label:"Obsolescence",     bps:Math.round(Math.min(tick*0.3,25)*(cfg.ceBuffer>0.25?0.1:cfg.ceBuffer>0.12?0.4:1.0)), color:"#F59E0B"},
      {label:"Conc. Risk",       bps:Math.round(Math.max(0,hhi-0.25)*200*(cfg.ceBuffer>0.25?0.1:cfg.ceBuffer>0.12?0.5:1.2)), color:C.purple},
      {label:"Obligor Credit",   bps:obligorPremBps,             color:"#C2570C"},
      {label:"Cash Trap",        bps:cashTrapActive?(cfg.ceBuffer>0.25?5:cfg.ceBuffer>0.12?25:70):0, color:"#F43F5E"},
      {label:"OC Breach",        bps:ocBreached?(cfg.ceBuffer>0.25?8:cfg.ceBuffer>0.12?35:90):0,    color:"#F43F5E"},
      {label:"IC Breach",        bps:icBreached?(cfg.ceBuffer>0.25?3:cfg.ceBuffer>0.12?20:55):0,    color:"#F59E0B"},
      {label:"Substitution",     bps:substitutionActive?(cfg.ceBuffer>0.25?4:cfg.ceBuffer>0.12?18:45):0, color:"#BE123C"},
    ].filter(b=>b.bps>0);

    const marketability=
      dollarPrice>=101?"PREMIUM":
      dollarPrice>=99?"PAR":
      dollarPrice>=95?"FAIR":
      dollarPrice>=88?"WIDE":"DISTRESSED";
    const marketColor=
      marketability==="PREMIUM"||marketability==="PAR"?C.green:
      marketability==="FAIR"?C.blue500:
      marketability==="WIDE"?C.amber:C.red;

    return{
      ...tranche,
      issueSpread:cfg.issueSpread,
      fairSpread,spreadWiden,dollarPrice,modDur,wal:cfg.wal,
      healthScore:Math.round(healthScore),
      marketability,marketColor,breakdown,liqPrem:cfg.liqPrem,
    };
  });
}

function computeDynamicRatings(pool,triggers,covenants,tick,deal){
  if(!pool)return null;
  const dl=deal||DEAL_DEFAULT;

  const cashTrapActive=triggers.some(t=>t.structuralResponse==="CASH_TRAP");
  const ocBreached=triggers.some(t=>t.id==="OC_BREACH");
  const icBreached=triggers.some(t=>t.id==="IC_BREACH");
  const substitutionActive=triggers.some(t=>t.type==="SUBSTITUTION");
  const concBreach=triggers.some(t=>t.id==="CONC_BREACH");
  const nTrig=triggers.length;

  const util=pool.waUtil;
  const ocRatio=pool.ocRatio;
  const icRatio=pool.icRatio||1.5;

  const ratingScale=["D","CCC","B","BB","BBB","A","AA","AAA"];
  const ratingColor={
    "AAA":C.green,"AA":C.green,"A":C.blue500,
    "BBB":C.amber,"BB":C.amber,"B":C.red,"CCC":C.redDeep,"D":C.redDeep,
  };
  const adj=(r,d)=>ratingScale[Math.max(1,Math.min(ratingScale.length-1,ratingScale.indexOf(r)+d))];

  const rawH=
    Math.min(52,Math.max(0,(util-20)*0.66))+
    Math.min(28,Math.max(0,(ocRatio-1.0)*56))+
    Math.min(14,Math.max(0,(icRatio-1.0)*14))+
    (cashTrapActive?-10:0)+(ocBreached?-14:0)+
    (icBreached?-7:0)+(substitutionActive?-5:0)+
    (nTrig>2?-8:0)-Math.min(4,tick*0.05)+
    ((pool.defaultedCount||0)>0?-9*(pool.defaultedCount):0)+ // tenant defaults erode credit
    (pool.stressedObligors?.length?-3*pool.stressedObligors.length:0);
  const pH=Math.max(0,Math.min(100,rawH));

  const hA=Math.max(0,Math.min(100,pH*0.38+ocRatio*40-nTrig*2));
  const hB=Math.max(0,Math.min(100,pH*0.72+ocRatio*15-nTrig*8));
  const hC=Math.max(0,Math.min(100,pH*1.05+util*0.08-nTrig*12-tick*0.04));
  const scores=[Math.round(hA),Math.round(hB),Math.round(hC)];

  const ratingA=
    hA>=56?"AAA": hA>=44?"AA": hA>=30?"A": hA>=16?"BBB": hA>=8?"BB": "B";

  const ratingB=
    hB>=68?"A": hB>=55?"BBB": hB>=40?"BB": hB>=24?"B": "CCC";

  const ratingC=
    hC>=68?"BBB": hC>=52?"BB": hC>=34?"B": "CCC";

  const configs=[
    {rating:ratingA, issue:"AAA", mAdj:hA<44?-1:0,        fAdj:concBreach?-1:0},
    {rating:ratingB, issue:"A",   mAdj:cashTrapActive?-1:0, fAdj:icBreached?-1:0},
    {rating:ratingC, issue:"BBB", mAdj:cashTrapActive?-1:0, fAdj:(substitutionActive||concBreach)?-1:0},
  ];

  const outlookSignal=
    nTrig>=2||ocBreached||icBreached?"NEGATIVE":
    cashTrapActive||substitutionActive||hC<68?"WATCH":
    "STABLE";

  return configs.map((cfg,i)=>{
    const cur=cfg.rating;
    const moodys=adj(cur,cfg.mAdj);
    const sandp=cur;
    const fitch=adj(cur,cfg.fAdj);
    const worst=[moodys,sandp,fitch].reduce((w,r)=>ratingScale.indexOf(r)<ratingScale.indexOf(w)?r:w,"AAA");
    const trend=
      ratingScale.indexOf(worst)<ratingScale.indexOf(cfg.issue)-1?"NEGATIVE":
      ratingScale.indexOf(worst)<ratingScale.indexOf(cfg.issue)?"WATCH":
      outlookSignal;
    return{
      tranche:dl.tranches[i],
      issueRating:cfg.issue,
      currentRating:cur,
      moodys,sandp,fitch,
      upgraded:ratingScale.indexOf(cur)>ratingScale.indexOf(cfg.issue),
      downgraded:ratingScale.indexOf(cur)<ratingScale.indexOf(cfg.issue),
      trend,
      trendColor:trend==="STABLE"?C.green:trend==="WATCH"?C.amber:C.red,
      poolScore:scores[i],
      color:ratingColor[cur]||C.muted,
    };
  });
}

const fmt$=n=>n>=1e9?`$${(n/1e9).toFixed(2)}B`:n>=1e6?`$${(n/1e6).toFixed(1)}M`:`$${(n/1e3).toFixed(0)}K`;
const fmtX=n=>`${n.toFixed(3)}x`;
const fmtPct=n=>`${n.toFixed(1)}%`;
const ratingTextColor=r=>({AAA:C.green,AA:C.green,A:C.blue500,BBB:C.amber,BB:C.amber,B:C.red,CCC:C.redDeep,D:C.redDeep,NR:C.faint}[r]||C.muted);

// Regex pass over the full document to find EVERY tranche/class line with its
// notional — a safety net so all classes appear even if the model misses some.
function localExtractTranches(txt){
  const t=String(txt||"").replace(/\s+/g," ");
  const toNum=(amt,unit)=>{
    let v=parseFloat(String(amt).replace(/,/g,""));
    if(isNaN(v))return null;
    const u=(unit||"").toLowerCase();
    if(/b|bn|billion/.test(u))v*=1e9;
    else if(/m|mm|mn|million/.test(u))v*=1e6;
    else if(/k|thousand/.test(u))v*=1e3;
    return Math.round(v);
  };
  const out=[];
  const byKey={};
  const add=(name,size,rating,spread,wal,adv)=>{
    let k=name.toLowerCase().replace(/[^a-z0-9]/g,"");
    if(k.startsWith("equity")||k.startsWith("residual"))k="equity";
    if(byKey[k]){
      const e=byKey[k];
      if(e.size==null&&size!=null)e.size=size;
      if(!e.rating&&rating)e.rating=rating;
      if(e.spread==null&&spread!=null)e.spread=spread;
      if(e.wal==null&&wal!=null)e.wal=wal;
      if(e.advanceRate==null&&adv!=null)e.advanceRate=adv;
      return;
    }
    const e={name,size:size??null,rating:rating||null,spread:spread??null,wal:wal??null,advanceRate:adv??null};
    byKey[k]=e;out.push(e);
  };
  // "Class A Notes ... $150,000,000 ... rated AAA ... SOFR + 180 bps"
  const re=/\b(class\s+[a-f](?:-\d)?\s*notes?|senior\s+notes?|mezzanine\s+notes?|subordinated\s+notes?|junior\s+notes?|equity(?:\s*\/\s*residual)?(?:\s+certificates?)?|residual\s+certificates?)\b([\s\S]{0,200}?)(?=\bclass\s+[a-f]\b|\bsenior\s+notes?\b|\bmezzanine\b|\bsubordinated\b|\bjunior\s+notes?\b|\bequity\b|\bresidual\b|\bsection\s+\d|\bschedule\b|\barticle\b|$)/gi;
  let m;
  while((m=re.exec(t))!==null){
    const name=m[1].replace(/\s+/g," ").replace(/\b\w/g,c=>c.toUpperCase()).replace(/Sofr/i,"SOFR").trim();
    const tail=m[2]||"";
    const money=tail.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(billion|million|bn|mm|mn|m|k)?/i);
    const size=money?toNum(money[1],money[2]):null;
    const rat=tail.match(/\brated\s+(AAA|AA|A|BBB|BB|B|CCC|NR|unrated)\b/i)||tail.match(/\b(AAA|AA|A|BBB|BB|B|CCC)\b/);
    const rating=rat?rat[1].toUpperCase():null;
    const sp=tail.match(/(\d+(?:\.\d+)?)\s*(?:bps|basis points)/i);
    const spread=sp?Math.round(parseFloat(sp[1])):null;
    const wl=tail.match(/wal\s*(?:of\s*)?(\d+(?:\.\d+)?)/i);
    const wal=wl?parseFloat(wl[1]):null;
    const ar=tail.match(/advance\s+rate\s*(?:of\s*)?(\d+(?:\.\d+)?)\s*%/i);
    const adv=ar?parseFloat(ar[1])/100:null;
    if(size!=null||rating||spread!=null||wal!=null||adv!=null)add(name,size,rating,spread,wal,adv);
  }
  return out;
}

// Offline / fallback deal extractor — regex heuristics over the document text.
function localExtractDeal(txt){
  const t=" "+txt.replace(/\s+/g," ")+" ";
  const num=s=>s==null?null:parseFloat(String(s).replace(/,/g,""));
  const money=re=>{
    const m=t.match(re); if(!m)return null;
    let v=num(m[1]); if(v==null)return null;
    const unit=(m[2]||"").toLowerCase();
    if(/b|bn|billion/.test(unit))v*=1e9;
    else if(/m|mm|mn|million/.test(unit))v*=1e6;
    else if(/k|thousand/.test(unit))v*=1e3;
    return Math.round(v);
  };
  const pct=re=>{const m=t.match(re);return m?num(m[1]):null;};
  const ratio=re=>{const m=t.match(re);return m?num(m[1]):null;};
  const first=(...vals)=>vals.find(v=>v!=null&&!isNaN(v));

  const notes=first(
    money(/(?:rated notes?|notes? outstanding|aggregate (?:principal|note) (?:balance|amount)|deal size)[^$]{0,40}\$?\s*([\d,]+(?:\.\d+)?)\s*(billion|million|bn|mm|mn|m|k)?/i),
    money(/\$\s*([\d,]+(?:\.\d+)?)\s*(billion|million|bn|mm|mn|m|k)?\s*(?:of\s+)?(?:rated\s+)?notes?/i),
  );
  const pool=first(
    money(/(?:collateral pool|pool value|aggregate collateral)[^$]{0,30}\$?\s*([\d,]+(?:\.\d+)?)\s*(billion|million|bn|mm|mn|m|k)?/i),
    money(/\$\s*([\d,]+(?:\.\d+)?)\s*(billion|million|bn|mm|mn|m|k)?\s*collateral/i),
  );
  const dates=[...t.matchAll(/(\d{4}-\d{2}-\d{2})/g)].map(m=>m[1]);
  const closing=first(
    (t.match(/clos(?:ing|e)[^.]{0,30}?(\d{4}-\d{2}-\d{2})/i)||[])[1],
    dates[0]
  );
  const maturity=first(
    (t.match(/matur(?:ity|es?|e)[^.]{0,30}?(\d{4}-\d{2}-\d{2})/i)||[])[1],
    dates[1]
  );
  const sofrPct=pct(/sofr[^%\d]{0,12}(\d+(?:\.\d+)?)\s*%/i);
  const oc=ratio(/(?:overcollateralisation|overcollateralization|oc test)[^.]{0,60}?(\d\.\d+)\s*x/i)
        || ratio(/oc[^.]{0,30}?at least\s*(\d\.\d+)\s*x/i);
  const ic=ratio(/(?:interest coverage|ic test)[^.]{0,60}?(\d\.\d+)\s*x/i);
  const utilFloor=pct(/utilis?ation[^.]{0,40}?(?:not fall below|floor[^.]{0,10}?|at least)\s*(\d+(?:\.\d+)?)\s*%/i);
  const utilTrig=pct(/(?:below|under)\s*(\d+(?:\.\d+)?)\s*%[^.]{0,40}?(?:consecutive|sustained|days)/i);
  const trigDaysM=t.match(/(\d+)\s*(?:or more\s*)?(?:consecutive\s*)?days/i);
  const trigDays=trigDaysM?num(trigDaysM[1]):null;
  const obligor=(()=>{const v=pct(/(?:single )?obligor[^.]{0,50}?(?:more than|exceed|up to|of)\s*(\d+(?:\.\d+)?)\s*%/i)
        ||pct(/concentration[^.]{0,20}?(?:is|of)\s*(\d+(?:\.\d+)?)\s*%/i);return v==null?null:v/100;})();
  const cluster=(()=>{const v=pct(/(?:single )?cluster[^.]{0,40}?(\d+(?:\.\d+)?)\s*%/i);return v==null?null:v/100;})();
  const offline=(()=>{const v=pct(/offline trigger[^.]{0,30}?(\d+(?:\.\d+)?)\s*%/i);return v==null?null:v/100;})();
  const fees=money(/(?:administration|senior|admin)[^.$]{0,30}fees?[^.$]{0,30}\$\s*([\d,]+(?:\.\d+)?)\s*(million|mm|m|k)?\s*(?:per month|monthly|\/\s*mo)/i)
        || money(/\$\s*([\d,]+(?:\.\d+)?)\s*(million|mm|m|k)?\s*per month/i);
  // deal name: leading "Word YYYY-N" / "Project Word" / capitalised token before first comma
  let dealName=null;
  const nm=t.match(/\b([A-Z][A-Za-z]+\s?\d{4}-\d+)\b/)||t.match(/\b(Project\s+[A-Z][A-Za-z]+)\b/);
  if(nm)dealName=nm[1].trim();

  return{
    dealName,
    notesOutstanding:notes,totalPool:pool,
    closingDate:closing||null,maturityDate:maturity||null,
    sofr:sofrPct!=null?+(sofrPct/100).toFixed(4):null,
    ocThreshold:oc,icThreshold:ic,
    utilisationFloor:utilFloor,utilisationTrigger:utilTrig,utilisationTriggerDays:trigDays,
    maxSingleObligorPct:obligor,maxSingleClusterPct:cluster,
    minUptime:null,offlineTriggerPct:offline,revDeclineTrigger:null,
    seniorFees:fees,
    summary:dealName?`${dealName} — parsed locally from the document.`:"Deal parsed locally from the document.",
  };
}
const regimeGlow={healthy:C.green,stressed:C.amber,distressed:C.red,offline:C.redDeep};
const regimeBadgeBg={healthy:C.greenBg,stressed:C.amberBg,distressed:C.redBg,offline:C.redBg};
const severityColor=s=>({HIGH:C.amber,CRITICAL:C.red}[s]||C.blue400);

// Plain-language explanation of each trigger type — what it means and what the
// structure does about it. Shown when a user expands an Active Trigger card.
const TRIGGER_INFO={
  OC_CURE:{title:"Overcollateralisation breach",
    what:"The appraised value of the collateral has fallen too close to the notes outstanding — the OC ratio dropped below its covenant floor.",
    does:"Cash that would have paid junior interest is redirected to pay down senior (Class A) principal until the ratio is restored. Equity distributions stop."},
  IC_CURE:{title:"Interest coverage breach",
    what:"Net pool cash flow no longer comfortably covers the interest owed on the notes — the IC ratio fell below its floor.",
    does:"Class B and Class C interest payments are suspended and diverted into a cure waterfall until coverage recovers."},
  DSCR_CURE:{title:"Debt-service coverage breach",
    what:"Cash available no longer covers full debt service (interest plus scheduled principal) — the DSCR fell below its floor. This bites before IC because it includes amortisation.",
    does:"A cash trap is activated: excess cash is held back and steered toward senior principal instead of flowing to junior classes and equity."},
  CONCENTRATION:{title:"Obligor concentration breach",
    what:"A single offtaker now represents more of the pool's revenue than the concentration limit allows, raising single-name risk.",
    does:"The over-limit exposure is flagged for an eligibility review; affected revenue may be treated as ineligible for coverage-test purposes."},
  OBLIGOR_STRESS:{title:"Offtaker downgrade",
    what:"A counterparty has been downgraded and is paying only a fraction of its contracted revenue, shrinking the cash reaching the waterfall.",
    does:"A cash trap is triggered to preserve cash for senior obligations while the situation is monitored."},
  OBLIGOR_DEFAULT:{title:"Offtaker default",
    what:"A counterparty has defaulted and its share of contracted revenue is lost — a direct, permanent hit to pool cash flow.",
    does:"The liquidity reserve is drawn to cover the immediate shortfall while the servicer seeks a replacement offtaker."},
  PERFORMANCE:{title:"Operational / revenue underperformance",
    what:"A facility (or the pool overall) is underperforming — utilisation below trigger for several days, or revenue down sharply from its peak — so contracted output and cash are falling.",
    does:"A cash trap is activated and the servicer is required to remediate the affected assets."},
  SUBSTITUTION:{title:"Offline / substitution trigger",
    what:"Too large a share of a facility's units are offline, so it can't deliver contracted output.",
    does:"The affected facility is removed from the eligible pool and must be repaired or substituted within the cure period."},
};
const triggerInfo=t=>TRIGGER_INFO[t.type]||{title:t.type?.replace(/_/g," ")||"Trigger",
  what:t.message||"A covenant or operational threshold has been breached.",
  does:(t.structuralResponse||"").replace(/_/g," ")||"Structural protections engaged."};

function Spark({data,color,w=100,h=28,threshold}){
  if(!data||data.length<2)return null;
  const allV=[...data,threshold].filter(x=>x!=null);
  const min=Math.min(...allV)*0.9,max=Math.max(...allV)*1.05,range=max-min||1;
  const px=(v,i)=>[(i/(data.length-1))*w,h-((v-min)/range)*h];
  const pts=data.map((v,i)=>px(v,i).join(",")).join(" ");
  const[lx,ly]=px(data[data.length-1],data.length-1);
  const thY=threshold!=null?h-((threshold-min)/range)*h:null;
  return(
    <svg width={w} height={h} style={{overflow:"visible"}}>
      {thY!=null&&<line x1={0} y1={thY} x2={w} y2={thY} stroke={C.red} strokeWidth={1} strokeDasharray="3,2" opacity={0.5}/>}
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"/>
      <circle cx={lx} cy={ly} r={3} fill={color}/>
    </svg>
  );
}

function ArcGauge({value,threshold,label,format,size=110}){
  const passing=value>=threshold;
  const col=passing?(value>threshold*1.1?C.green:C.amber):C.red;
  const pct=Math.min(value/(threshold*1.6),1);
  const r=36,cx=size/2,cy=size/2+8;
  const toRad=d=>(d*Math.PI)/180;
  const describeArc=(startDeg,endDeg)=>{
    const s=toRad(startDeg),e=toRad(endDeg);
    const x1=cx+r*Math.cos(s),y1=cy+r*Math.sin(s);
    const x2=cx+r*Math.cos(e),y2=cy+r*Math.sin(e);
    const large=((endDeg-startDeg+360)%360)>180?1:0;
    return`M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
  };
  const arcLen=(240/360)*2*Math.PI*r; // fixed-geometry track length
  return(
    <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:4}}>
      <svg width={size} height={Math.round(size*0.78)}>
        <path d={describeArc(-210,30)} fill="none" stroke={C.border} strokeWidth={6} strokeLinecap="round"/>
        <path d={describeArc(-210,30)} fill="none" stroke={col} strokeWidth={6} strokeLinecap="round"
          strokeDasharray={arcLen} strokeDashoffset={arcLen*(1-pct)}
          style={{filter:`drop-shadow(0 0 5px ${col}99)`,transition:"stroke-dashoffset 0.6s ease, stroke 0.4s ease"}}/>
        <text x={cx} y={cy+5} textAnchor="middle" fontSize={13} fontWeight={700} fill={col}
          style={{fontFamily:FF2}}>{format(value)}</text>
        <text x={cx} y={cy+17} textAnchor="middle" fontSize={8} fill={C.faint}
          style={{fontFamily:FF2}}>/{format(threshold)}</text>
      </svg>
      <div style={{display:"flex",alignItems:"center",gap:4}}>
        <div style={{fontSize:9,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",fontFamily:FF1}}>{label}</div>
        <InfoTooltip label={label}/>
      </div>
      <div style={{fontSize:9,fontWeight:800,letterSpacing:"0.12em",color:passing?C.green:C.red,
        background:passing?C.greenBg:C.redBg,padding:"2px 8px",borderRadius:20,fontFamily:FF2}}>
        {passing?"PASS":"FAIL"}
      </div>
    </div>
  );
}

const METRIC_INFO={
  "Utilisation":      "Percentage of available GPU-hours being sold or used. The primary revenue driver. Below 55% breaches the pool utilisation floor; below 45% for 5+ days fires the cash trap trigger.",
  "Uptime":           "Percentage of GPUs that are online and operational over the trailing 30-day window. Below 99.0% breaches the eligibility criterion and removes the cluster from the eligible pool.",
  "Rev / GPU-Hr":     "Revenue generated per GPU per hour, derived from spot market pricing × utilisation rate × a regime discount. This is the core cash-flow signal — directly feeds the Interest Coverage (IC) ratio.",
  "GPUs Offline":     "Count of GPUs currently unavailable (hardware failure, maintenance, thermal shutdown). If offline GPUs exceed 15% of cluster capacity, a Substitution Event is triggered with a 10 business-day cure period.",
  "Thermal Hdroom":   "How far the cluster is from its thermal ceiling, as a percentage. Low headroom (<10%) means GPUs are near maximum operating temperature — sustained thermal stress accelerates hardware degradation and failure rates.",
  "Power Draw":       "Current power consumption in kilowatts. Directly determines operating cost (electricity is the largest opex line). Abnormal power draw relative to utilisation can indicate hardware inefficiency or failure.",
  "GPU Value/Unit":   "Fully-loaded collateral value advanced per GPU — hardware plus the capitalised value of its contracted revenue backlog — adjusted for depreciation (0.02%/day). This is the key input to the Overcollateralisation (OC) ratio. Declining values erode the OC cushion even when utilisation is healthy.",
  "7d Avg Util":      "Trailing 7-day average utilisation. Used as the lookback window for trigger evaluation — smoother than point-in-time utilisation and harder to game. The cash trap trigger tests this metric, not the instantaneous reading.",
  "OC Ratio":         "Overcollateralisation Ratio: eligible pool value divided by notes outstanding. Must stay above the covenant floor (default 1.30x). If breached, excess spread is redirected to cure the ratio before junior interest is paid.",
  "IC Ratio":         "Interest Coverage Ratio: net pool revenue divided by total interest due across all tranches. Must stay above the floor (default 1.50x). A breach suspends Class B and C interest payments and triggers a cure waterfall.",
  "DSCR":             "Debt Service Coverage Ratio: net pool revenue divided by TOTAL debt service — interest plus scheduled principal — across the rated tranches. Unlike IC (interest only), DSCR tests whether cash flow also covers scheduled amortisation. Must stay above the floor (default 1.08x); a sustained breach traps cash to protect senior principal.",
  "WA Util %":        "Weighted Average Utilisation across all eligible clusters, weighted by GPU count. The pool-level floor is 55%. Falling below this level without a trigger breach yet signals deteriorating pool health to rating agencies.",
  "Obs-Adj OC":       "Obsolescence-Adjusted OC Ratio. Same as the standard OC but uses GPU values adjusted for hardware age and depreciation. This metric declines over time even in a healthy pool — it captures the hidden erosion from technology obsolescence that the standard OC misses.",
  "Pool Value":       "Total market value of all GPUs in the eligible pool, net of offline units, adjusted for hardware depreciation. This is the numerator of the OC ratio.",
  "Notes Out":        "Total outstanding principal balance across all rated tranches (Class A + B + C). This is the denominator of the OC ratio.",
  "Ann. Revenue":     "Projected annual revenue from the eligible pool, calculated as: revenue/GPU/hr × online GPUs × 8,760 hours. Used to compute the IC ratio and drive waterfall cash flows.",
  "Online GPUs":      "Total count of GPUs across all clusters that are currently operational. Offline GPUs are excluded from revenue and eligible pool value calculations.",
  "Max Obligor":      "The revenue concentration of the single largest obligor (tenant) as a percentage of total pool revenue. Breaching the covenant limit (default 30%) triggers an eligibility review and a spread premium in secondary pricing.",
  "Spot Price":       "Current H100 SXM5 GPU spot market price per hour, used as the reference input for revenue-per-GPU-hour calculations across the pool. In a live deployment this would stream from marketplace APIs.",
  "Issue Spread":     "The credit spread above SOFR at which this tranche was originally issued, in basis points. This is the contractual coupon spread locked in at deal pricing.",
  "Fair Spread":      "The model's estimate of the spread a buyer would demand today to purchase this tranche in the secondary market, given current pool performance. Wider than issue spread = price discount.",
  "Widening":         "Spread widening since issuance in basis points. Each basis point of widening reduces the dollar price by approximately (modified duration / 100) cents. Negative widening means the tranche has tightened — price above par.",
  "Mod. Dur":         "Modified duration in years — the price sensitivity of the tranche to a 1% change in yield. Class A has the longest duration (highest WAL, most senior) so paradoxically has the largest absolute price move per basis point of widening, offset by its smaller spread premium.",
  "All-in yield":     "The total annualised yield at the current fair value spread: SOFR + fair spread. This is what a secondary market buyer would earn if they purchased at the estimated dollar price and held to maturity.",
  "Pool Health Score":"Composite score (0–100) driving dynamic rating assignments. Weighted: utilisation 30%, OC ratio 30%, IC ratio 20%, obligor concentration 10%, trigger state 10%. Scores above 85 support AAA; below 40 risks sub-investment-grade.",
  "Cash Trap":        "A structural protection that diverts excess cash away from equity/residual holders and toward senior principal when performance deteriorates. It activates when trailing utilisation falls below the cash-trap trigger (default 45% for 5+ days). While active, equity distributions are blocked and trapped cash de-levers the deal.",
};

const InfoTooltip=({label})=>{
  const[open,setOpen]=useState(false);
  const info=METRIC_INFO[label];
  if(!info)return null;
  return(
    <div style={{position:"relative",display:"inline-block"}}>
      <button
        onClick={e=>{e.stopPropagation();setOpen(o=>!o);}}
        style={{
          width:16,height:16,borderRadius:"50%",
          background:open?C.blue500:C.blue100,
          border:`1px solid ${open?C.blue500:C.blue300}`,
          color:open?C.white:C.blue600,
          fontSize:9,fontWeight:700,lineHeight:"14px",
          cursor:"pointer",padding:0,
          display:"inline-flex",alignItems:"center",justifyContent:"center",
          flexShrink:0,transition:"all .15s",
          fontFamily:"serif",
        }}>i</button>
      {open&&(
        <div style={{
          position:"absolute",
          bottom:"calc(100% + 6px)",
          left:"50%",
          transform:"translateX(-50%)",
          width:240,
          background:C.navy,
          border:`1px solid ${C.blue500}`,
          borderRadius:10,
          padding:"10px 12px",
          fontSize:11,
          color:"#D8D2C6",
          lineHeight:1.55,
          zIndex:999,
          boxShadow:"0 8px 24px rgba(0,0,0,0.3)",
          pointerEvents:"none",
        }}>
          <div style={{fontWeight:700,color:C.blue300,marginBottom:5,fontSize:10,
            letterSpacing:"0.08em",fontFamily:FF2}}>{label.toUpperCase()}</div>
          {info}
          {/* Arrow */}
          <div style={{
            position:"absolute",bottom:-5,left:"50%",transform:"translateX(-50%)",
            width:8,height:8,background:C.navy,
            border:`1px solid ${C.blue500}`,
            borderTop:"none",borderLeft:"none",
            transform:"translateX(-50%) rotate(45deg)",
          }}/>
        </div>
      )}
    </div>
  );
};

const LocationTab=({clusters,covenants,setSelectedCluster,setTab,terms})=>{
  const T=terms||{};
  const mapRef=useRef(null);
  const mapObjRef=useRef(null);
  const markersRef=useRef({});
  const [ready,setReady]=useState(typeof window!=="undefined"&&!!window.L);

  // wait for Leaflet to be available (CDN may still be loading)
  useEffect(()=>{
    if(ready)return;
    let n=0;
    const t=setInterval(()=>{
      if(window.L){setReady(true);clearInterval(t);}
      else if(++n>60)clearInterval(t);
    },100);
    return()=>clearInterval(t);
  },[ready]);

  const dotColor=(c)=>{
    const off=c.gpusOffline/(c.gpuCount||400);
    if(c.regime==="offline"||off>0.1)return C.redDeep;
    return regimeGlow[c.regime]||C.green;
  };

  // init map once
  useEffect(()=>{
    if(!ready||!mapRef.current||mapObjRef.current)return;
    const L=window.L;
    const map=L.map(mapRef.current,{
      center:[44,-40],zoom:3,minZoom:2,maxZoom:7,worldCopyJump:false,
      scrollWheelZoom:true,attributionControl:true,
    });
    // base WITHOUT labels — keeps the basemap clean so labels can sit on top of borders
    L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png",{
      attribution:'© OpenStreetMap · © CARTO',subdomains:"abcd",maxZoom:19,
    }).addTo(map);
    // white country + US-state boundary overlays
    const addBorders=(url,style)=>fetch(url).then(r=>r.json()).then(d=>{
      if(mapObjRef.current)L.geoJSON(d,{style:()=>style,interactive:false}).addTo(mapObjRef.current);
    }).catch(()=>{});
    addBorders("https://raw.githubusercontent.com/johan/world.geo.json/master/countries.geo.json",
      {color:"#FFFFFF",weight:0.8,opacity:0.6,fill:false});
    addBorders("https://raw.githubusercontent.com/PublicaMundi/MappingAPI/master/data/geojson/us-states.json",
      {color:"#FFFFFF",weight:0.6,opacity:0.4,fill:false});
    // labels overlay LAST so place names render crisply on top of the white borders
    L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png",{
      attribution:"",subdomains:"abcd",maxZoom:19,pane:"markerPane",
    }).addTo(map);
    mapObjRef.current=map;
    const fit=()=>{
      map.invalidateSize();
      const pts=clusters.filter(c=>typeof c.lat==="number").map(c=>[c.lat,c.lng]);
      if(pts.length){
        const b=window.L.latLngBounds(pts).pad(0.22);
        map.fitBounds(b,{paddingTopLeft:[0,8],paddingBottomRight:[0,8]});
        // keep panning within the framed region (+ a little slack) so there's no empty void
        map.setMaxBounds(window.L.latLngBounds(pts).pad(0.9));
        map.__fitted=true;
      }
    };
    setTimeout(fit,180);
    setTimeout(fit,600);
    return()=>{map.remove();mapObjRef.current=null;markersRef.current={};};
  },[ready]);

  // (re)build markers when clusters change
  useEffect(()=>{
    const L=window.L, map=mapObjRef.current;
    if(!L||!map)return;
    const seen=new Set();
    clusters.forEach(c=>{
      if(typeof c.lat!=="number"||typeof c.lng!=="number")return;
      seen.add(c.id);
      const col=dotColor(c);
      const off=c.gpusOffline||0;
      const online=(c.gpuCount||400)-off;
      const html=`<div class="gh-marker"><span class="gh-pulse" style="background:${col}"></span><span class="gh-dot" style="background:${col}"></span></div>`;
      const popup=`<div style="font-family:'Space Grotesk',sans-serif;min-width:170px">
        <div style="font-size:13px;font-weight:700;color:#F4EFE6">${c.id} · ${c.label}</div>
        <div style="font-size:11px;color:#9A9488;margin:2px 0 8px;font-family:'Space Mono',monospace">${c.city||c.region||""}</div>
        <div style="display:flex;justify-content:space-between;font-size:11px;color:#9A9488;font-family:'Space Mono',monospace"><span>Status</span><b style="color:${col};text-transform:uppercase">${c.regime||"healthy"}</b></div>
        <div style="display:flex;justify-content:space-between;font-size:11px;color:#9A9488;font-family:'Space Mono',monospace"><span>${T.util||"Utilisation"}</span><b style="color:#F4EFE6">${(c.utilisation||0).toFixed(1)}%</b></div>
        <div style="display:flex;justify-content:space-between;font-size:11px;color:#9A9488;font-family:'Space Mono',monospace"><span>${T.unitPlural||"GPUs"} online</span><b style="color:#F4EFE6">${online}/${c.gpuCount||400}</b></div>
      </div>`;
      let m=markersRef.current[c.id];
      if(!m){
        m=L.marker([c.lat,c.lng],{icon:L.divIcon({className:"",html,iconSize:[14,14],iconAnchor:[7,7]})});
        m.bindPopup(popup);
        m.on("click",()=>{ if(setSelectedCluster)setSelectedCluster(c.id); });
        m.addTo(map);
        markersRef.current[c.id]=m;
      }else{
        m.setIcon(L.divIcon({className:"",html,iconSize:[14,14],iconAnchor:[7,7]}));
        m.setPopupContent(popup);
      }
    });
    // remove markers for facilities not in the current deal
    Object.keys(markersRef.current).forEach(id=>{
      if(!seen.has(id)){
        try{map.removeLayer(markersRef.current[id]);}catch(e){}
        delete markersRef.current[id];
      }
    });
    // refit whenever the set of facilities changes (e.g. deal switch)
    const sig=[...seen].sort().join("|");
    const ids=Object.keys(markersRef.current);
    if(ids.length&&map.__sig!==sig){
      const grp=L.featureGroup(ids.map(id=>markersRef.current[id]));
      const gb=grp.getBounds();
      map.fitBounds(gb.pad(0.22),{paddingTopLeft:[0,8],paddingBottomRight:[0,8]});
      map.setMaxBounds(gb.pad(0.9));
      map.__sig=sig;
    }
  },[clusters,ready]);

  const totalGPU=clusters.reduce((s,c)=>s+(c.gpuCount||0),0);
  const onlineGPU=clusters.reduce((s,c)=>s+((c.gpuCount||0)-(c.gpusOffline||0)),0);
  const avgUtil=totalGPU>0?clusters.reduce((s,c)=>s+(c.utilisation||0)*(c.gpuCount||0),0)/totalGPU:0;
  const statusCount={healthy:0,stressed:0,distressed:0};
  clusters.forEach(c=>{
    const off=(c.gpusOffline||0)/(c.gpuCount||400);
    const r=(c.regime==="offline"||off>0.1)?"distressed":(c.regime||"healthy");
    statusCount[r]=(statusCount[r]||0)+1;
  });
  const flyTo=(c)=>{
    const map=mapObjRef.current;
    if(map&&typeof c.lat==="number"){map.flyTo([c.lat,c.lng],4,{duration:0.8});
      const m=markersRef.current[c.id];if(m)setTimeout(()=>m.openPopup(),700);}
    if(setSelectedCluster)setSelectedCluster(c.id);
  };

  return(
    <div style={{display:"grid",gridTemplateColumns:"300px 1fr",gap:20}}>
      {/* facility list */}
      <div style={{display:"flex",flexDirection:"column",gap:12}}>
        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:18}}>
          <div style={{fontSize:11,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
            fontFamily:FF1,marginBottom:10}}>Facility Footprint</div>
          <div style={{display:"flex",gap:18,marginBottom:14}}>
            <div>
              <div style={{fontSize:24,fontWeight:700,color:C.white,fontFamily:FF1}}>{clusters.length}</div>
              <div style={{fontSize:10,color:C.faint,fontFamily:FF2}}>SITES</div>
            </div>
            <div>
              <div style={{fontSize:24,fontWeight:700,color:avgUtil<covenants.utilisationTrigger?C.red:C.white,fontFamily:FF1}}>{avgUtil.toFixed(0)}%</div>
              <div style={{fontSize:10,color:C.faint,fontFamily:FF2}}>AVG UTIL</div>
            </div>
            <div>
              <div style={{fontSize:24,fontWeight:700,color:C.white,fontFamily:FF1}}>{onlineGPU>=1000?`${(onlineGPU/1000).toFixed(1)}k`:onlineGPU}</div>
              <div style={{fontSize:10,color:C.faint,fontFamily:FF2}}>{(T.unitPlural||"GPUs").toUpperCase()} ONLINE</div>
            </div>
          </div>
          <div style={{display:"flex",gap:6}}>
            {[["Healthy",statusCount.healthy,C.green],["Stressed",statusCount.stressed,C.amber],["Distressed",statusCount.distressed,C.redDeep]].map(([l,n,col])=>(
              <div key={l} style={{flex:1,background:C.bg,border:`1px solid ${n>0?col:C.border}`,borderRadius:8,
                padding:"6px 4px",textAlign:"center"}}>
                <div style={{fontSize:16,fontWeight:700,color:n>0?col:C.faint,fontFamily:FF1}}>{n}</div>
                <div style={{fontSize:8.5,color:C.faint,fontFamily:FF2,letterSpacing:"0.04em"}}>{l.toUpperCase()}</div>
              </div>
            ))}
          </div>
        </div>
        <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:10,
          display:"flex",flexDirection:"column",gap:6}}>
          {clusters.map(c=>{
            const col=dotColor(c);
            const off=c.gpusOffline||0;
            return(
              <button key={c.id} onClick={()=>flyTo(c)}
                style={{display:"flex",alignItems:"center",gap:10,padding:"9px 12px",borderRadius:10,
                  background:C.bg,border:`1px solid ${C.border}`,cursor:"pointer",textAlign:"left",width:"100%"}}>
                <span style={{width:11,height:11,borderRadius:"50%",background:col,flexShrink:0,
                  boxShadow:`0 0 8px ${col}`}}/>
                <div style={{minWidth:0,flex:1}}>
                  <div style={{fontSize:12,fontWeight:700,color:C.ink,fontFamily:FF1,whiteSpace:"nowrap",
                    overflow:"hidden",textOverflow:"ellipsis"}}>{c.label}</div>
                  <div style={{fontSize:10,color:C.faint,fontFamily:FF2,whiteSpace:"nowrap",
                    overflow:"hidden",textOverflow:"ellipsis"}}>{c.city||c.region}</div>
                </div>
                <div style={{fontSize:10,color:col,fontFamily:FF2,fontWeight:700,textTransform:"uppercase",flexShrink:0}}>
                  {(c.regime||"healthy").slice(0,4)}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* map */}
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,overflow:"hidden",
        position:"relative",minHeight:560,zIndex:0,isolation:"isolate"}}>
        <div ref={mapRef} style={{position:"absolute",inset:0}}/>
        {!ready&&(
          <div style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",
            color:C.faint,fontFamily:FF2,fontSize:12}}>Loading map…</div>
        )}
        {/* legend */}
        <div style={{position:"absolute",left:14,bottom:14,zIndex:500,background:"rgba(10,10,11,0.82)",
          border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 12px",display:"flex",gap:14,
          fontFamily:FF2,fontSize:10,color:C.muted}}>
          {[["Healthy",C.green],["Stressed",C.amber],["Distressed",C.redDeep]].map(([l,col])=>(
            <div key={l} style={{display:"flex",alignItems:"center",gap:5}}>
              <span style={{width:9,height:9,borderRadius:"50%",background:col}}/>{l}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const ClusterTab=({selCluster,clusters,selectedCluster,setSelectedCluster,covenants,terms,obligors})=>{
  const sc=selCluster;
  const safeNum=(v,fb=0)=>(typeof v==="number"&&!isNaN(v)?v:fb);
  const util   =safeNum(sc.utilisation);
  const uptime =safeNum(sc.uptime,100);
  const revGPU =safeNum(sc.revenuePerGPUHour);
  const offline=safeNum(sc.gpusOffline);
  const thermal=safeNum(sc.thermalHeadroom,30);
  const power  =safeNum(sc.powerDrawKW,1200);
  const gpuVal =safeNum(sc.gpuValuePerUnit,30000);
  const trail7 =safeNum(sc.trail7Util,util);
  const regime =sc.regime||"healthy";
  const glow   =regimeGlow[regime]||C.green;
  const eligible=sc.eligible!==false;
  const flags  =Array.isArray(sc.eligibilityFlags)?sc.eligibilityFlags:[];
  const utilHist=Array.isArray(sc.utilisationHistory)&&sc.utilisationHistory.length>1?sc.utilisationHistory:null;
  const revHist =Array.isArray(sc.revenueHistory)&&sc.revenueHistory.length>1?sc.revenueHistory:null;
  const ci     =clusters.findIndex(d=>d.id===sc.id);
  const oblCols=[C.blue500,C.amber,C.cyan,C.faint];
  const T=terms||{};
  const OBLS=(obligors&&obligors.length)?obligors:OBLIGORS;
  const unitCount=sc.gpuCount||0;
  // deal-specific secondary metric (m1): GPU = thermal headroom %, solar/wind = loss/curtailment %
  const m1Val = T.m1mode==="loss"
    ? Math.max(0.5,Math.min(45,(100-util)*0.14+(regime==="stressed"?3:regime==="distressed"?9:0)))
    : thermal;
  const m1Alert = T.m1mode==="loss" ? m1Val>15 : m1Val<10;
  // deal-specific output metric (m2): GPU = power draw kW, solar/wind = MW output
  const m2Val = T.m2mode==="output"
    ? (unitCount-offline)*(T.mwPerUnit||1)*(util/100)
    : power;
  const m2Disp = `${m2Val.toFixed(0)} ${T.m2unit||"kW"}`;
  const revDisp = `$${revGPU.toFixed(revGPU<10?3:2)}`;

  return(
    <div style={{display:"grid",gridTemplateColumns:"180px 1fr",gap:16}}>
      {/* Sidebar */}
      <div style={{display:"flex",flexDirection:"column",gap:6}}>
        {clusters.map(c=>(
          <button key={c.id} onClick={()=>setSelectedCluster(c.id)} style={{
            background:selectedCluster===c.id?C.navy:C.card,
            border:`1.5px solid ${selectedCluster===c.id?C.blue500:C.border}`,
            borderRadius:10,padding:"10px 14px",cursor:"pointer",textAlign:"left",
            display:"flex",alignItems:"center",gap:10,
            boxShadow:selectedCluster===c.id?`0 0 12px ${C.blue500}33`:"none",transition:"all .15s"}}>
            <div style={{width:8,height:8,borderRadius:"50%",
              background:regimeGlow[c.regime||"healthy"]||C.green,
              boxShadow:`0 0 6px ${regimeGlow[c.regime||"healthy"]||C.green}`}}/>
            <div>
              <div style={{fontSize:11,fontWeight:700,fontFamily:FF2,
                color:selectedCluster===c.id?C.blue300:C.ink}}>{c.id}</div>
              <div style={{fontSize:10,color:C.faint}}>{c.label}</div>
            </div>
          </button>
        ))}
      </div>

      {/* Detail panel */}
      <div style={{display:"flex",flexDirection:"column",gap:14}}>
        {/* Header */}
        <div style={{background:C.navy,borderRadius:14,padding:"20px 24px",
          display:"flex",justifyContent:"space-between",alignItems:"center"}}>
          <div>
            <div style={{fontSize:22,fontWeight:700,fontFamily:FF1,color:C.white}}>{sc.id}</div>
            <div style={{fontSize:12,color:"#F5C566",marginTop:2}}>{sc.label} · {sc.region||""}</div>
          </div>
          <div style={{display:"flex",gap:8}}>
            {[
              {label:regime.toUpperCase(),color:glow},
              {label:eligible?"✓ ELIGIBLE":"✗ INELIGIBLE",color:eligible?C.green:C.red},
            ].map(b=>(
              <div key={b.label} style={{background:"rgba(0,0,0,0.3)",border:`1px solid ${b.color}`,
                borderRadius:20,padding:"5px 14px",fontSize:11,fontWeight:700,color:b.color,
                fontFamily:FF2,letterSpacing:"0.06em",
                boxShadow:`0 0 8px ${b.color}44`}}>{b.label}</div>
            ))}
          </div>
        </div>

        {/* Metrics grid */}
        <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:10}}>
          {[
            {label:T.util||"Utilisation",  value:fmtPct(util),            alert:util<covenants.utilisationTrigger},
            {label:"Uptime",               value:fmtPct(uptime),          alert:uptime<99},
            {label:T.rev||"Rev / GPU-Hr",  value:revDisp,                 alert:false},
            {label:T.offline||"GPUs Offline",value:`${offline}/${unitCount}`,alert:offline>(T.m2mode==="output"?unitCount*0.1:20)},
            {label:T.m1||"Thermal Hdroom", value:fmtPct(m1Val),           alert:m1Alert},
            {label:T.m2||"Power Draw",     value:m2Disp,                  alert:false},
            {label:T.value||"GPU Value/Unit",value:`$${Math.round(gpuVal).toLocaleString()}`, alert:false},
            {label:`7d Avg ${T.utilShort||"Util"}`, value:fmtPct(trail7), alert:trail7<covenants.utilisationTrigger},
          ].map(({label,value,alert})=>(
            <div key={label} style={{background:alert?C.redBg:C.card,
              border:`1px solid ${alert?C.red:C.border}`,borderRadius:12,padding:"14px 16px",
              boxShadow:alert?`0 0 10px ${C.red}22`:"0 1px 2px rgba(0,0,0,0.04)"}}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:6}}>
                <div style={{fontSize:9,color:alert?C.red:C.faint,letterSpacing:"0.1em",textTransform:"uppercase",
                  fontFamily:FF2}}>{label}</div>
                <InfoTooltip label={label}/>
              </div>
              <div style={{fontSize:20,fontWeight:700,fontFamily:FF1,
                color:alert?C.red:C.ink}}>{value}</div>
            </div>
          ))}
        </div>

        {/* Obligor split */}
        {ci>=0&&(
          <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:18}}>
            <div style={{fontSize:10,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
              fontFamily:FF1,marginBottom:12}}>Obligor Revenue Split</div>
            <div style={{display:"flex",height:16,borderRadius:4,overflow:"hidden",marginBottom:8}}>
              {OBLS.map((obl,oi)=>{
                const pct=obl.revShare[ci]||0;
                return <div key={obl.id} style={{width:`${pct*100}%`,background:oblCols[oi]}}/>;
              })}
            </div>
            <div style={{display:"flex",gap:16,flexWrap:"wrap"}}>
              {OBLS.map((obl,oi)=>(
                <div key={obl.id} style={{display:"flex",alignItems:"center",gap:5,fontSize:11}}>
                  <div style={{width:8,height:8,borderRadius:2,background:oblCols[oi]}}/>
                  <span style={{color:C.muted}}>{obl.name}</span>
                  <span style={{fontFamily:FF2,color:C.ink,fontWeight:600}}>
                    {((obl.revShare[ci]||0)*100).toFixed(0)}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Sparkline charts */}
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
          {[
            {label:`${T.util||"Utilisation"} History`,   data:utilHist,color:glow,     threshold:covenants.utilisationTrigger},
            {label:`${T.rev||"Revenue"} ($)`,  data:revHist, color:C.blue500, threshold:null},
          ].map(({label,data,color,threshold})=>(
            <div key={label} style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:18}}>
              <div style={{fontSize:10,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
                fontFamily:FF1,marginBottom:12}}>{label}</div>
              {data
                ? <Spark data={data} color={color} w={300} h={60} threshold={threshold}/>
                : <div style={{height:60,display:"flex",alignItems:"center",justifyContent:"center",
                    color:C.faint,fontSize:12}}>Collecting data…</div>
              }
            </div>
          ))}
        </div>

        {/* Eligibility flags */}
        {flags.length>0&&(
          <div style={{background:C.redBg,border:`1px solid ${C.red}`,borderRadius:12,padding:16}}>
            <div style={{fontSize:11,fontWeight:700,color:C.red,letterSpacing:"0.08em",
              fontFamily:FF2,marginBottom:8}}>ELIGIBILITY BREACHES</div>
            {flags.map(f=>(
              <div key={f} style={{fontSize:12,color:C.redDeep,padding:"3px 0"}}>▸ {f.replace(/_/g," ")}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const CoverageChart=({poolHistory,covenants})=>{
  if(!poolHistory||poolHistory.length<4)return null;
  const W=900,H=150,d=poolHistory;
  const cov=covenants||{};
  const series=[
    {key:"dscr",   floor:cov.dscrThreshold??1.08,  col:C.amber,  label:"DSCR",     unit:"x"},
    {key:"ocRatio",floor:cov.ocThreshold??1.30,    col:C.blue500, label:"OC Ratio", unit:"x"},
    {key:"icRatio",floor:cov.icThreshold??1.50,    col:C.cyan,    label:"IC Ratio", unit:"x"},
    {key:"waUtil", floor:cov.utilisationFloor??55, col:C.green,   label:"WA Util %",unit:"%"},
  ];
  const CW=900,CH=92;
  const lastRow=d[d.length-1];
  const fmtV=(v,u)=>v==null?"–":u==="%"?`${v.toFixed(0)}%`:`${v.toFixed(2)}x`;
  return(
    <div style={{display:"flex",flexDirection:"column",gap:14}}>
      {series.map(s=>{
        const vals=d.map(x=>x[s.key]).filter(v=>v!=null);
        if(!vals.length)return null;
        // Each chart is scaled to its OWN series, with the covenant floor always visible.
        const lo=Math.min(s.floor,Math.min(...vals)), hi=Math.max(s.floor,Math.max(...vals));
        const pad=(hi-lo)*0.18||(s.unit==="%"?5:0.1);
        const mn=lo-pad, mx=hi+pad, rng=mx-mn||1;
        const y=v=>CH-((v-mn)/rng)*CH;
        const last=lastRow[s.key];
        const breached=last!=null&&last<s.floor;
        let started=false;
        const path=d.map((x,i)=>{
          const v=x[s.key]; if(v==null)return"";
          const px=(i/(d.length-1))*CW, py=y(v);
          const cmd=started?"L":"M"; started=true;
          return`${cmd}${px.toFixed(1)},${py.toFixed(1)}`;
        }).filter(Boolean).join(" ");
        const flY=y(s.floor);
        return(
          <div key={s.key} style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:14,
            padding:"12px 16px"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",marginBottom:8}}>
              <div style={{display:"flex",alignItems:"center",gap:8}}>
                <div style={{width:16,height:3,background:s.col,borderRadius:2}}/>
                <span style={{fontSize:12,fontWeight:700,color:C.ink,fontFamily:FF1}}>{s.label}</span>
              </div>
              <div style={{display:"flex",gap:12,alignItems:"baseline"}}>
                <span style={{fontSize:10,color:C.faint,fontFamily:FF2}}>floor {fmtV(s.floor,s.unit)}</span>
                <span style={{fontSize:14,fontWeight:700,fontFamily:FF2,
                  color:breached?C.red:s.col}}>{fmtV(last,s.unit)}</span>
                <span style={{fontSize:10,fontWeight:700,fontFamily:FF2,
                  color:breached?C.red:C.green}}>{breached?"BREACH":"PASS"}</span>
              </div>
            </div>
            <svg width="100%" viewBox={`0 0 ${CW} ${CH}`} preserveAspectRatio="none"
              style={{display:"block",height:60}}>
              <rect width={CW} height={CH} fill={C.blue50} rx={6} opacity={0.5}/>
              <line x1={0} y1={flY} x2={CW} y2={flY} stroke={C.red} strokeWidth={1.2}
                strokeDasharray="6,4" opacity={0.6} vectorEffect="non-scaling-stroke"/>
              <path d={path} fill="none" stroke={s.col} strokeWidth={2.2}
                strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
            </svg>
          </div>
        );
      })}
    </div>
  );
};

const PriceHistoryChart=({priceHistory,pricing})=>{
  if(!priceHistory||priceHistory.length<4)return null;
  const W=900,H=130,d=priceHistory;
  const allV=d.flatMap(x=>[x.a,x.b,x.c]);
  const mn=Math.min(Math.min(...allV)-1,92),mx=Math.max(Math.max(...allV)+0.5,101.5),rng=mx-mn||1;
  const toPath=key=>d.map((x,i)=>{
    const px=(i/Math.max(d.length-1,1))*W,py=H-((x[key]-mn)/rng)*H;
    return`${i===0?"M":"L"}${px},${py}`;
  }).join(" ");
  const parY=H-((100-mn)/rng)*H;
  return(
    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:"20px 24px"}}>
      <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
        fontFamily:FF1,marginBottom:16}}>Dollar Price History (par=100)</div>
      <svg width="100%" viewBox={`0 0 ${W} ${H+20}`} style={{display:"block"}}>
        <rect width={W} height={H} fill={C.blue50} rx={8} opacity={0.4}/>
        <line x1={0} y1={parY} x2={W} y2={parY} stroke={C.green} strokeWidth={1} strokeDasharray="6,3" opacity={0.5}/>
        <text x={6} y={parY-4} fontSize={9} fill={C.green} opacity={0.7} fontFamily="'Space Mono',monospace">PAR 100</text>
        <path d={toPath("a")} fill="none" stroke={C.blue600} strokeWidth={2.5} strokeLinejoin="round"/>
        <path d={toPath("b")} fill="none" stroke={C.blue400} strokeWidth={2} strokeLinejoin="round"/>
        <path d={toPath("c")} fill="none" stroke={C.cyan} strokeWidth={2} strokeLinejoin="round" strokeDasharray="5,2"/>
        {pricing&&[
          {col:C.blue600,val:pricing[0].dollarPrice,label:"Class A"},
          {col:C.blue400,val:pricing[1].dollarPrice,label:"Class B"},
          {col:C.cyan,   val:pricing[2].dollarPrice,label:"Class C"},
        ].map(({col,val,label})=>{
          const py=H-((val-mn)/rng)*H;
          return(
            <g key={label}>
              <circle cx={W} cy={py} r={3} fill={col}/>
              <text x={W-6} y={py-5} fontSize={9} fill={col} textAnchor="end"
                fontFamily="'Space Mono',monospace" fontWeight={700}>{val.toFixed(1)}</text>
            </g>
          );
        })}
      </svg>
      <div style={{display:"flex",gap:20,marginTop:8}}>
        {[{color:C.blue600,label:"Class A"},{color:C.blue400,label:"Class B"},{color:C.cyan,label:"Class C"}].map(l=>(
          <div key={l.label} style={{display:"flex",alignItems:"center",gap:6,fontSize:11,color:C.muted}}>
            <div style={{width:16,height:2,background:l.color,borderRadius:1}}/>{l.label}
          </div>
        ))}
      </div>
    </div>
  );
};

const RatingHistoryChart=({ratingHistory,ratings})=>{
  if(!ratingHistory||ratingHistory.length<4)return null;
  const rs=["D","CCC","B","BB","BBB","A","AA","AAA"];
  const W=900,H=110;
  const d=ratingHistory.filter(x=>x.a&&x.b&&x.c);
  if(d.length<2)return null;
  const toY=r=>H-((rs.indexOf(r||"BBB")/(rs.length-1))*(H*0.88))-H*0.06;
  const toPath=key=>d.map((x,i)=>`${i===0?"M":"L"}${(i/Math.max(d.length-1,1))*W},${toY(x[key])}`).join(" ");
  return(
    <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:14,padding:"18px 24px"}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
        <div style={{fontSize:11,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
          fontFamily:FF1}}>Rating History</div>
        <div style={{display:"flex",gap:16}}>
          {[{col:C.blue600,l:"Class A"},{col:C.blue400,l:"Class B"},{col:C.cyan,l:"Class C"}].map(lg=>(
            <div key={lg.l} style={{display:"flex",alignItems:"center",gap:5,fontSize:10,color:C.muted}}>
              <div style={{width:14,height:2,background:lg.col,borderRadius:1}}/>{lg.l}
            </div>
          ))}
        </div>
      </div>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{display:"block"}}>
        <rect width={W} height={H} fill={C.blue50} rx={6} opacity={0.4}/>
        {["BBB","A","AA","AAA"].map(r=>{
          const y=toY(r);
          return(
            <g key={r}>
              <line x1={0} y1={y} x2={W} y2={y} stroke={C.border} strokeWidth={1} strokeDasharray="3,3"/>
              <text x={4} y={y-3} fontSize={8} fill={C.faint} fontFamily="'Space Mono',monospace">{r}</text>
            </g>
          );
        })}
        <path d={toPath("a")} fill="none" stroke={C.blue600} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round"/>
        <path d={toPath("b")} fill="none" stroke={C.blue400} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"/>
        <path d={toPath("c")} fill="none" stroke={C.cyan} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray="5,2"/>
        {ratings&&[{ki:0,col:C.blue600},{ki:1,col:C.blue400},{ki:2,col:C.cyan}].map(({ki,col})=>{
          const cr=ratings[ki]?.currentRating;
          if(!cr)return null;
          return(
            <g key={ki}>
              <circle cx={W} cy={toY(cr)} r={3} fill={col}/>
              <text x={W-6} y={toY(cr)-5} fontSize={9} fill={col} textAnchor="end"
                fontFamily="'Space Mono',monospace" fontWeight={700}>{cr}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

const DEAL_SPEC_FIELDS=[
  {key:"dealName",        label:"Deal Name",        fmt:v=>v,                       grp:"deal"},
  {key:"notesOutstanding",label:"Deal Size (Notes)",fmt:v=>fmt$(v),                 grp:"deal"},
  {key:"totalPool",       label:"Collateral Pool",  fmt:v=>fmt$(v),                 grp:"deal"},
  {key:"closingDate",     label:"Closing Date",     fmt:v=>v,                       grp:"deal"},
  {key:"maturityDate",    label:"Maturity Date",    fmt:v=>v,                       grp:"deal"},
  {key:"sofr",            label:"Benchmark (SOFR)", fmt:v=>`${(v*100).toFixed(2)}%`,grp:"deal"},
  {key:"ocThreshold",     label:"OC Test Floor",    fmt:v=>`${v}x`,                 grp:"cov"},
  {key:"icThreshold",     label:"IC Test Floor",    fmt:v=>`${v}x`,                 grp:"cov"},
  {key:"dscrThreshold",   label:"DSCR Floor",       fmt:v=>`${v}x`,                 grp:"cov"},
  {key:"utilisationFloor",label:"Utilisation Floor",fmt:v=>`${v}%`,                 grp:"cov"},
  {key:"utilisationTrigger",label:"Cash Trap Trigger",fmt:v=>`${v}%`,               grp:"cov"},
  {key:"utilisationTriggerDays",label:"Trigger Lookback",fmt:v=>`${v}d`,            grp:"cov"},
  {key:"maxSingleObligorPct",label:"Max Single Obligor",fmt:v=>`${(v*100).toFixed(0)}%`,grp:"cov"},
  {key:"maxSingleClusterPct",label:"Max Single Cluster",fmt:v=>`${(v*100).toFixed(0)}%`,grp:"cov"},
  {key:"offlineTriggerPct",label:"Offline Trigger", fmt:v=>`${(v*100).toFixed(0)}%`,grp:"cov"},
  {key:"seniorFees",      label:"Senior Fees / mo", fmt:v=>fmt$(v),                 grp:"cov"},
];
// map a spec key to the current deal's value (for confirmation comparison)
function currentDealValue(key,deal,covenants){
  if(key==="dealName")return deal.name;
  if(["notesOutstanding","totalPool","closingDate","maturityDate","sofr"].includes(key))return deal[key];
  return covenants[key];
}

// Pull the headline figure (money / percent / bps / multiple / duration / rating)
// out of a piece of text, trying the most specific patterns first.
function extractFigure(text){
  if(text==null)return "";
  const s=String(text);
  let m=s.match(/\$\s?[\d,]+(?:\.\d+)?\s?(?:million|billion|bn|mm|k)?/i); // money
  if(m)return m[0].replace(/\s+/g," ").trim();
  m=s.match(/\d+(?:\.\d+)?\s?(?:%|bps|bp|x|months?|mos?|days?|years?|yrs?)/i); // number + unit
  if(m)return m[0].trim();
  m=s.match(/\b(?:AAA|AA|BBB|BB|CCC|CC)[+\-]?\b|\b[ABCD][+\-]\b/); // credit rating (uppercase only)
  if(m)return m[0].trim();
  m=s.match(/\d+(?:\.\d+)?/); // bare number
  if(m)return m[0].trim();
  return "";
}

// Resolve the headline number/threshold for an additional term, tolerating
// different key names and falling back to the figure in name/description text.
// Condense a value string so each row stays on one line: drop filler words,
// abbreviate common phrases, and keep just the essential figure/phrase.
function conciseValue(v){
  if(v==null)return "";
  let s=String(v).trim();
  s=s.replace(/\s+/g," ");
  // drop filler / redundant words
  s=s.replace(/\b(?:required|minimum|maximum|at least|no less than|not less than|no more than|not more than|up to|of (?:outstanding )?notes?|aggregate|approximately|per the indenture|shall be|must be|is|of)\b/gi," ");
  // abbreviate common phrases
  s=s.replace(/\bper annum\b/gi,"p.a.")
     .replace(/\bper month\b/gi,"/mo")
     .replace(/\bbasis points\b/gi,"bps")
     .replace(/\bconsecutive days\b/gi,"days")
     .replace(/\bbusiness day\b/gi,"bus. day")
     .replace(/\s*\/\s*month\b/gi,"/mo");
  s=s.replace(/\s{2,}/g," ").replace(/\s+([%)\].,])/g,"$1").trim();
  return s;
}

// Reporting / deliverable / administrative items to hide from the covenant list
// (they're document-delivery requirements, not deal economics).
const DELIVERABLE_RE=/\b(report|reporting|audit|audited|financial statement|compliance|certificate|certification|opinion|confirmation|notice|deliverable|filing|disclosure|questionnaire|attestation|valuation report|appraisal|inspection|monitoring report|statement of)\b/i;
function isDeliverable(name){
  return DELIVERABLE_RE.test(String(name||""));
}

// Detect a capital-structure / tranche line by name (Class A Notes, Senior Notes, Equity, etc.)
const TRANCHE_RE=/\bclass\s+[a-f]\b|\b(senior|mezzanine|junior|subordinated|equity|residual)\b.*\bnotes?\b|\b(senior|mezzanine|junior|subordinated|equity|residual)\b|\btotal notes?\b|\btranche\b/i;
function isTrancheName(name){
  return TRANCHE_RE.test(String(name||""));
}

// Build the unified capital-structure rows: model tranches first, then any
// class/tranche lines that landed in additionalTerms, de-duplicated by name.
function buildCapitalStructure(aiResult){
  const rows=[];
  const seen=new Set();
  const key=s=>{let k=String(s||"").toLowerCase().replace(/[^a-z0-9]/g,"");return(k.startsWith("equity")||k.startsWith("residual"))?"equity":k;};
  const pool=aiResult.totalPool||aiResult.notesOutstanding||null;
  // Capital structure shows ONLY: notes principal · WAL · advance rate
  const mkVal=(size,wal,adv)=>{
    const parts=[];
    if(size!=null)parts.push(fmt$(size));
    if(wal!=null)parts.push(`WAL ${wal}y`);
    if(adv!=null)parts.push(`${Math.round(adv*100)}% adv`);
    return parts.join("  ·  ");
  };
  for(const tr of (aiResult.tranches||[])){
    const nm=tr.name||tr.class||"";
    if(!nm)continue;
    const k=key(nm);if(seen.has(k))continue;seen.add(k);
    const size=tr.size!=null?tr.size:null;
    const wal=tr.wal!=null?tr.wal:null;
    const adv=tr.advanceRate!=null?tr.advanceRate:(size!=null&&pool?size/pool:null);
    rows.push({nm,rating:tr.rating||"",val:mkVal(size,wal,adv)});
  }
  for(const it of (aiResult.additionalTerms||[])){
    const nm=it.name||it.term||"";
    if(!nm||!isTrancheName(nm))continue;
    const k=key(nm);if(seen.has(k))continue;seen.add(k);
    const size=it.size!=null?it.size:null;
    const adv=size!=null&&pool?size/pool:null;
    rows.push({nm,rating:it.rating||"",val:mkVal(size,it.wal!=null?it.wal:null,adv)});
  }
  // Drop any class/tranche line with no extracted value (e.g. a bare "Equity Interest"
  // definition with no figure) — only show rows that carry a principal/WAL/advance figure.
  return rows.filter(r=>r.val&&r.val.trim());
}

function termDisplayValue(it){
  if(it==null)return "";
  for(const k of ["value","threshold","figure","limit","amount","rate","level","percentage","ratio","days","minimum","maximum","cap","requirement"]){
    if(it[k]!=null&&it[k]!==""&&typeof it[k]!=="object")return String(it[k]).trim();
  }
  return extractFigure(`${it.detail||""} ${it.name||it.term||""}`);
}

// Hard-truncate a string with an ellipsis so rows never sprawl.
function truncv(s,max){
  s=String(s==null?"":s).trim();
  return s.length>max?s.slice(0,max-1).replace(/[\s,;:.\-]+$/,"")+"…":s;
}

// Coerce any additional-term item (string, or object with varied keys) into {category,name,value,detail}.
function normalizeTerm(it){
  if(it==null)return null;
  if(typeof it==="string"){
    const s=it.trim();
    if(!s)return null;
    return {category:"",name:s,value:extractFigure(s),detail:""};
  }
  if(typeof it!=="object")return {category:"",name:String(it),value:"",detail:""};
  const name=it.name||it.term||it.covenant||it.criterion||it.label||it.test||it.title||"";
  const detail=it.detail||it.description||it.note||it.summary||"";
  const category=it.category||it.type||it.group||"";
  let value="";
  for(const k of ["value","threshold","figure","limit","amount","rate","level","percentage","ratio","days","minimum","maximum","cap","requirement"]){
    if(it[k]!=null&&it[k]!==""&&typeof it[k]!=="object"){value=String(it[k]).trim();break;}
  }
  if(!value)value=extractFigure(`${detail} ${name}`);
  if(!name&&!value&&!detail)return null;
  return {category:String(category||""),name:String(name||""),value:String(value||""),detail:String(detail||"")};
}

// ════════════════════════════════════════════════════════════════════
//  STRUCTURE TAB — how the asset-backed financing is put together:
//  the transaction flow (offtakers → assets → SPV → noteholders), the
//  capital stack / subordination, and the transaction parties.
// ════════════════════════════════════════════════════════════════════
const StructureTab=({dealId,deal,terms})=>{
  const cfg=DEALS[dealId]||DEALS.gpu;
  const meta=deal||cfg.meta;
  const T=terms||cfg.terms;
  const facs=cfg.facilities;
  const obls=cfg.obligors;
  const tr=meta.tranches;
  const accent=T.mapAccent||C.blue500;
  const totalUnits=facs.reduce((s,f)=>s+(f.gpuCount||0),0);
  const ratedTr=tr.filter(t=>t.rating!=="NR");
  const notesIssued=ratedTr.reduce((s,t)=>s+t.balance,0);
  const equity=tr.filter(t=>t.rating==="NR").reduce((s,t)=>s+t.balance,0);
  const pool=meta.totalPool;
  const advancePct=notesIssued/pool;
  const trColors=[C.blue500,C.blue400,C.blue300,C.faint];
  const genWord=(T.unit==="MW"||T.unit==="turbine")?"generation":"compute";

  // attachment / detachment points (cumulative subordination from the junior end)
  let cum=0;
  const stackJr=[...tr].reverse().map(t=>{const lo=cum;cum+=t.balance;return {...t,lo,hi:cum};});
  const stackTop=[...stackJr].reverse(); // senior first (top of stack)

  const Eyebrow=({children,col})=>(
    <div style={{fontSize:9.5,letterSpacing:"0.16em",fontFamily:FF2,fontWeight:700,
      color:col||accent,marginBottom:5}}>{children}</div>
  );

  // ── flow diagram rows (top = investors, cash flows UP) ──
  const FlowConn=({label})=>(
    <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:1,padding:"3px 0"}}>
      <div style={{fontSize:10,color:C.muted,fontFamily:FF3,fontStyle:"italic"}}>{label}</div>
      <div style={{color:accent,fontSize:13,lineHeight:1}}>▲</div>
    </div>
  );

  return(
    <div style={{display:"flex",flexDirection:"column",gap:20}}>

      {/* ── Header band ── */}
      <div style={{background:C.navy,border:`1px solid ${C.border}`,borderRadius:16,
        padding:"20px 24px",display:"flex",alignItems:"center",justifyContent:"space-between",gap:24,flexWrap:"wrap"}}>
        <div>
          <div style={{fontSize:9.5,letterSpacing:"0.18em",fontFamily:FF2,color:accent,marginBottom:6}}>
            DEAL STRUCTURE · ASSET-BACKED FINANCING</div>
          <div style={{fontSize:24,fontWeight:700,color:C.white,fontFamily:FF1,lineHeight:1.1}}>{meta.name}</div>
          <div style={{fontSize:12.5,color:C.muted,fontFamily:FF3,marginTop:4}}>{meta.assetType}</div>
        </div>
        <div style={{display:"flex",gap:28,flexWrap:"wrap"}}>
          {[
            {l:"Collateral",v:fmt$(pool),s:T.capacityWord},
            {l:"Notes Issued",v:fmt$(notesIssued),s:`${(advancePct*100).toFixed(0)}% advance`},
            {l:"First-Loss Equity",v:fmt$(equity),s:`${(equity/pool*100).toFixed(0)}% retained`},
            {l:"Term",v:meta.term,s:`→ ${meta.maturityDate}`},
          ].map(x=>(
            <div key={x.l}>
              <div style={{fontSize:9.5,letterSpacing:"0.12em",fontFamily:FF2,color:C.faint}}>{x.l.toUpperCase()}</div>
              <div style={{fontSize:20,fontWeight:700,color:C.white,fontFamily:FF2,marginTop:3}}>{x.v}</div>
              <div style={{fontSize:10,color:C.muted,fontFamily:FF3,marginTop:1}}>{x.s}</div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Structure diagram: all parties + transaction flow ── */}
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:"22px 22px 18px"}}>
        <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:"0.1em",
          textTransform:"uppercase",fontFamily:FF1,marginBottom:4}}>Deal Structure &amp; Transaction Flow</div>
        <div style={{fontSize:11,color:C.faint,fontFamily:FF3,marginBottom:8}}>
          Every party in the financing and how cash, assets and security move between them.</div>

        {(()=>{
          const boxes=[
            {id:"invest", x:410,y:24, w:300,h:80, v:"spine", tag:"INVESTORS",   t:"Noteholders",       s:`${fmt$(notesIssued)} · ${ratedTr.length} rated classes`},
            {id:"spv",    x:390,y:214,w:340,h:104,v:"hub",   tag:"ISSUER · SPV", t:meta.name,           s:"Bankruptcy-remote issuer"},
            {id:"asset",  x:370,y:430,w:380,h:92, v:"spine", tag:"COLLATERAL",   t:`${facs.length} ${T.facilityPlural} · ${totalUnits.toLocaleString()} ${T.unitPlural}`, s:`Hard assets · appraised ${fmt$(pool)}`},
            {id:"offtake",x:370,y:618,w:380,h:78, v:"spine", tag:"OFFTAKERS",    t:`${obls.length} Counterparties`, s:"PPA / service contracts"},
            {id:"sponsor",x:60, y:226,w:236,h:80, v:"side",  tag:"SPONSOR",      t:"Originator",        s:`Retains ${fmt$(equity)} equity`},
            {id:"servicer",x:60,y:436,w:236,h:80, v:"side",  tag:"SERVICER",     t:"Asset Manager",     s:"Operates & maintains"},
            {id:"backup", x:80, y:556,w:196,h:58, v:"sideSm",t:"",               t2:"Backup Servicer",  s:"Standby operator"},
            {id:"trustee",x:824,y:167,w:236,h:74, v:"side",  tag:"TRUSTEE",      t:"Indenture Trustee", s:"Holds the security"},
            {id:"reserve",x:824,y:291,w:236,h:74, v:"side",  tag:"RESERVE",      t:"Liquidity Reserve", s:"Reserve account"},
          ];
          const links=[
            {d:"M560,618 L560,524", k:"cash",   lab:"Contracted revenue", lx:572,ly:576,la:"start"},
            {d:"M560,430 L560,322", k:"cash",   lab:"Net operating cash", lx:572,ly:380,la:"start"},
            {d:"M544,214 L544,106", k:"cash",   lab:"Principal & interest",lx:536,ly:166,la:"end"},
            {d:"M576,106 L576,214", k:"cash",   lab:"Note proceeds",      lx:584,ly:166,la:"start"},
            {d:"M296,266 L386,266", k:"struct", lab:"True sale",          lx:341,ly:258,la:"middle"},
            {d:"M296,476 L366,476", k:"struct", lab:"Operates",           lx:331,ly:468,la:"middle"},
            {d:"M178,556 L178,518", k:"struct"},
            {d:"M822,212 L734,254", k:"struct", lab:"Security",           lx:776,ly:218,la:"middle"},
            {d:"M822,320 L734,278", k:"struct", lab:"Liquidity",          lx:776,ly:316,la:"middle"},
          ];
          return(
            <svg viewBox="0 0 1120 712" style={{width:"100%",height:"auto",maxWidth:1120,display:"block",margin:"0 auto"}}>
              <defs>
                <marker id="arrCash" markerWidth="12" markerHeight="12" refX="8" refY="4" orient="auto" markerUnits="userSpaceOnUse">
                  <path d="M0,0 L9,4 L0,8 Z" fill={accent}/>
                </marker>
                <marker id="arrStruct" markerWidth="12" markerHeight="12" refX="8" refY="4" orient="auto" markerUnits="userSpaceOnUse">
                  <path d="M0,0 L9,4 L0,8 Z" fill={C.faint}/>
                </marker>
                <filter id="softshadow" x="-40%" y="-40%" width="180%" height="180%">
                  <feDropShadow dx="0" dy="0" stdDeviation="7" floodColor={accent} floodOpacity="0.4"/>
                </filter>
              </defs>

              {links.map((l,i)=>(
                <g key={i}>
                  <path d={l.d} fill="none" stroke={l.k==="cash"?accent:C.faint}
                    strokeWidth={l.k==="cash"?2.5:1.4} strokeDasharray={l.k==="cash"?undefined:"5 4"}
                    markerEnd={`url(#${l.k==="cash"?"arrCash":"arrStruct"})`}/>
                  {l.lab&&<text x={l.lx} y={l.ly} textAnchor={l.la}
                    style={{fontFamily:FF3,fontSize:"12px",fontStyle:"italic",
                      fill:l.k==="cash"?C.blue300:C.muted}}>{l.lab}</text>}
                </g>
              ))}

              {boxes.map(b=>{
                const cx=b.x+b.w/2;
                const hub=b.v==="hub";
                const hasTag=!!b.tag;
                let tagY,titleY,subY;
                if(hasTag){tagY=b.y+(hub?27:21);titleY=b.y+(hub?56:43);subY=b.y+(hub?80:62);}
                else{titleY=b.y+b.h/2-3;subY=b.y+b.h/2+15;}
                const fill=hub?C.navy:b.v==="spine"?C.card:"#221C17";
                const stroke=hub?accent:b.v==="spine"?accent:C.amber;
                const titleSize=hub?19:b.v==="spine"?16:b.v==="sideSm"?13:14.5;
                const subSize=hub?12.5:b.v==="spine"?12:b.v==="sideSm"?10.5:11;
                const tagCol=(b.v==="side"||b.v==="sideSm")?C.amber:accent;
                return(
                  <g key={b.id} filter={hub?"url(#softshadow)":undefined}>
                    <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="14"
                      fill={fill} stroke={stroke} strokeWidth={hub?2.5:b.v==="spine"?1.8:1.3}/>
                    {hasTag&&<text x={cx} y={tagY} textAnchor="middle"
                      style={{fontFamily:FF2,fontSize:"9.5px",fontWeight:700,letterSpacing:"1.6px",fill:tagCol}}>{b.tag}</text>}
                    <text x={cx} y={titleY} textAnchor="middle"
                      style={{fontFamily:FF1,fontSize:`${titleSize}px`,fontWeight:700,fill:C.white}}>{b.t2||b.t}</text>
                    {b.s&&<text x={cx} y={subY} textAnchor="middle"
                      style={{fontFamily:FF3,fontSize:`${subSize}px`,fill:C.muted}}>{b.s}</text>}
                  </g>
                );
              })}
            </svg>
          );
        })()}

        {/* legend */}
        <div style={{display:"flex",gap:24,marginTop:8,flexWrap:"wrap"}}>
          <span style={{display:"flex",alignItems:"center",gap:9,fontSize:11,color:C.muted,fontFamily:FF3}}>
            <span style={{width:24,height:0,borderTop:`2.5px solid ${accent}`}}></span> Cash flow — rises to noteholders</span>
          <span style={{display:"flex",alignItems:"center",gap:9,fontSize:11,color:C.muted,fontFamily:FF3}}>
            <span style={{width:24,height:0,borderTop:`1.5px dashed ${C.faint}`}}></span> Assets, security &amp; servicing</span>
        </div>
      </div>

      {/* ── How the transaction works (dotted list) ── */}
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:22}}>
        <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:"0.1em",
          textTransform:"uppercase",fontFamily:FF1,marginBottom:4}}>How the Transaction Works</div>
        <div style={{fontSize:11,color:C.faint,fontFamily:FF3,marginBottom:18}}>
          Step by step, from asset origination through to noteholder repayment.</div>
        <ul style={{listStyle:"none",margin:0,padding:0,display:"flex",flexDirection:"column",gap:14}}>
          {[
            {h:"Origination & true sale",t:`The sponsor develops the ${T.capacityWord} and sells the ${facs.length} ${T.facilityPlural.toLowerCase()} to a bankruptcy-remote issuer (SPV) in a true sale, retaining ${fmt$(equity)} of first-loss equity.`},
            {h:"Note issuance",t:`The SPV issues ${fmt$(notesIssued)} of rated notes across ${ratedTr.length} classes (${ratedTr.map(t=>t.name).join(", ")}). Investor proceeds fund the purchase of the assets.`},
            {h:"Contracted revenue",t:`${obls.length} offtakers pay for the assets' output under PPA / service contracts — the cash flow that ultimately repays the notes.`},
            {h:"Servicing",t:`A servicer / asset manager operates and maintains the ${T.facilityPlural.toLowerCase()} and collects revenue, with a backup servicer on standby if it is replaced.`},
            {h:"Collection & reserve",t:`Revenue is swept into the SPV's collection account; a liquidity reserve cushions temporary shortfalls in senior obligations.`},
            {h:"Monthly waterfall",t:`Cash is applied in strict priority: senior fees first, then interest and principal by seniority (${ratedTr.map(t=>t.name).join(" → ")}), with equity paid last.`},
            {h:"Security & enforcement",t:`The indenture trustee holds the collateral as security for noteholders and enforces the coverage tests, triggers and the waterfall.`},
            {h:"Credit protection",t:`The structure is over-collateralised: ${fmt$(pool)} of hard assets back ${fmt$(notesIssued)} of notes (${(advancePct*100).toFixed(0)}% advance), with ${(stackTop[0].lo/pool*100).toFixed(0)}% subordination sitting beneath the senior class.`},
          ].map(s=>(
            <li key={s.h} style={{display:"flex",gap:12,alignItems:"flex-start"}}>
              <span style={{width:7,height:7,borderRadius:"50%",background:accent,marginTop:7,flexShrink:0}}></span>
              <div style={{fontSize:13,color:C.muted,fontFamily:FF3,lineHeight:1.55}}>
                <b style={{color:C.white,fontWeight:700}}>{s.h}.</b> {s.t}</div>
            </li>
          ))}
        </ul>
      </div>

      {/* ── Key transaction risks (dotted list) ── */}
      <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:22}}>
        <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:"0.1em",
          textTransform:"uppercase",fontFamily:FF1,marginBottom:4}}>Key Transaction Risks</div>
        <div style={{fontSize:11,color:C.faint,fontFamily:FF3,marginBottom:18}}>
          What could impair the cash flow reaching noteholders — and who absorbs it first.</div>
        <ul style={{listStyle:"none",margin:0,padding:0,display:"flex",flexDirection:"column",gap:14}}>
          {[
            {h:"Asset performance",t:`Cash flow depends on the ${T.facilityPlural.toLowerCase()} actually producing. Falling ${(T.util||"utilisation").toLowerCase()}, downtime or ${T.unitPlural} going offline cut revenue directly — even when every obligor is solvent and paying.`},
            {h:"Collateral depreciation",t:genWord==="compute"
              ? `The notes are secured by hardware that can be made obsolete quickly by next-generation accelerators, eroding the over-collateralisation faster than the notes amortise.`
              : `The notes are secured by hard assets that degrade over time and may need costly repowering, eroding collateral value and the over-collateralisation cushion.`},
            {h:"Obligor concentration & credit",t:`Revenue relies on a small set of offtakers (${obls.slice(0,3).map(o=>o.name).join(", ")}…). A downgrade or default by a major counterparty shrinks the cash feeding the waterfall; the ${(meta.covenants.maxSingleObligorPct*100).toFixed(0)}% concentration limit caps but does not remove this.`},
            {h:"Servicer & operational",t:`Output relies on the servicer to operate and maintain the assets. Operational disruption — or a forced transfer to the backup servicer — can interrupt production and collections.`},
            {h:"Market & re-contracting",t:`Revenue is tied to ${(T.spot||"spot price").toLowerCase()} and the rates available when contracts roll. Merchant or spot-exposed cash flow falls if ${genWord==="compute"?"GPU rental rates":"power prices"} decline.`},
            {h:"Structural trigger timing",t:`If the OC / IC coverage tests or the ${(T.util||"utilisation").toLowerCase()} covenant breach, cash is trapped and junior interest is suspended — equity and junior noteholders bear the shortfall and timing risk first.`},
            {h:"Liquidity",t:`The reserve only covers temporary shortfalls. A prolonged revenue disruption can exhaust it and put pressure on even the senior interest payments.`},
          ].map(s=>(
            <li key={s.h} style={{display:"flex",gap:12,alignItems:"flex-start"}}>
              <span style={{width:7,height:7,borderRadius:"50%",background:C.amber,marginTop:7,flexShrink:0}}></span>
              <div style={{fontSize:13,color:C.muted,fontFamily:FF3,lineHeight:1.55}}>
                <b style={{color:C.white,fontWeight:700}}>{s.h}.</b> {s.t}</div>
            </li>
          ))}
        </ul>
      </div>

    </div>
  );
};

// Active Triggers panel — memoised so it only re-renders when the trigger set or the
// expanded card actually changes, NOT on every simulation tick. This is what stops the
// cards flickering / colours "tilting" while the sim is running.
const ActiveTriggersPanel=React.memo(function ActiveTriggersPanel({triggers,expandedTrigger,setExpandedTrigger}){
  if(!triggers||triggers.length===0){
    return(
      <div style={{background:C.greenBg,border:`1px solid ${C.green}`,borderRadius:14,padding:28,
        textAlign:"center",color:C.green,fontWeight:700,fontFamily:FF1}}>
        ✓ All tests passing — no active triggers
      </div>
    );
  }
  const sorted=[...triggers].sort((a,b)=>String(a.id).localeCompare(String(b.id)));
  const scroll=triggers.length>3;
  return(
    <div style={{display:"flex",flexDirection:"column",gap:10,
      maxHeight:scroll?330:"none",overflowY:scroll?"auto":"visible",paddingRight:scroll?6:0}}>
      {sorted.map(t=>{
        const open=expandedTrigger===t.id;
        const info=triggerInfo(t);
        const sc=severityColor(t.severity);
        return(
        <div key={t.id} onClick={()=>setExpandedTrigger(open?null:t.id)}
          style={{background:C.card,borderRadius:12,padding:16,cursor:"pointer",
          border:`1px solid ${C.border}`,borderLeft:`4px solid ${sc}`}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
            <div style={{display:"flex",gap:8,alignItems:"center"}}>
              <span style={{background:sc,color:C.white,fontSize:9,fontWeight:700,
                padding:"2px 8px",borderRadius:20,fontFamily:FF2,letterSpacing:"0.08em"}}>{t.severity}</span>
              <span style={{fontSize:11,fontWeight:700,color:C.ink,fontFamily:FF2}}>{t.type}</span>
            </div>
            <span style={{fontSize:10,color:C.faint,transform:open?"rotate(180deg)":"none",
              transition:"transform .18s"}}>▼</span>
          </div>
          <div style={{fontSize:12,color:C.muted,marginBottom:8}}>{t.message}</div>
          <div style={{display:"inline-block",background:sc===C.red?C.redBg:C.amberBg,
            border:`1px solid ${sc}`,borderRadius:20,padding:"3px 12px",
            fontSize:10,fontWeight:700,color:sc,
            fontFamily:FF2,letterSpacing:"0.06em"}}>
            ⚡ {t.structuralResponse?.replace(/_/g," ")}{t.curePeriod?` · ${t.curePeriod}`:""}
          </div>
          {open&&(
            <div style={{marginTop:12,paddingTop:12,borderTop:`1px solid ${C.border}`,
              display:"flex",flexDirection:"column",gap:10}}>
              <div style={{fontSize:13,fontWeight:700,color:C.ink,fontFamily:FF1}}>{info.title}</div>
              <div>
                <div style={{fontSize:9,fontWeight:700,color:C.faint,letterSpacing:"0.1em",
                  fontFamily:FF2,marginBottom:3}}>WHAT'S HAPPENING</div>
                <div style={{fontSize:12,color:C.muted,fontFamily:FF3,lineHeight:1.5}}>{info.what}</div>
              </div>
              <div>
                <div style={{fontSize:9,fontWeight:700,color:C.faint,letterSpacing:"0.1em",
                  fontFamily:FF2,marginBottom:3}}>STRUCTURAL RESPONSE</div>
                <div style={{fontSize:12,color:C.muted,fontFamily:FF3,lineHeight:1.5}}>{info.does}</div>
              </div>
            </div>
          )}
        </div>
        );
      })}
    </div>
  );
},(prev,next)=>{
  // Re-render ONLY if the expanded card changed or the trigger set's content changed.
  if(prev.expandedTrigger!==next.expandedTrigger)return false;
  const sig=ts=>ts.map(t=>`${t.id}|${t.severity}|${t.message}|${t.structuralResponse}|${t.curePeriod||""}`).join("§");
  return sig(prev.triggers)===sig(next.triggers);
});

function Greyhound(){
  const[tick,setTick]=useState(0);
  const[running,setRunning]=useState(false);
  const[dealId,setDealId]=useState("gpu");
  const dealCfgRef=useRef(DEALS.gpu);
  const terms=DEALS[dealId].terms;
  const[clusters,setClusters]=useState(()=>DEALS.gpu.facilities.map(f=>initCluster(f,DEALS.gpu.meta)));
  const[obligors,setObligors]=useState(()=>DEALS.gpu.obligors.map(initObligor));
  const obligorsRef=useRef(DEALS.gpu.obligors.map(initObligor));
  const revPeakRef=useRef(0);
  const[pool,setPool]=useState(null);
  const[triggers,setTriggers]=useState([]);
  const[waterfall,setWaterfall]=useState(null);
  const[triggerLog,setTriggerLog]=useState([]);
  const[poolHistory,setPoolHistory]=useState([]);
  const[expandedTrigger,setExpandedTrigger]=useState(null);
  const[pricing,setPricing]=useState(null);
  const[priceHistory,setPriceHistory]=useState([]);
  const[ratings,setRatings]=useState(null);
  const[ratingHistory,setRatingHistory]=useState([]);
  const issuedRatingsRef=useRef(null); // set once at tick 1, never changes
  const[tab,setTab]=useState("overview");
  const[selectedCluster,setSelectedCluster]=useState(DEALS.gpu.facilities[0].id);
  const[covenants,setCovenants]=useState(DEAL_DEFAULT.covenants);
  const[covenantOverrides,setCovenantOverrides]=useState({});
  const[deal,setDeal]=useState(DEAL_DEFAULT);
  const dealRef=useRef(DEAL_DEFAULT);
  const[showNewDeal,setShowNewDeal]=useState(false);
  const[dealMenuOpen,setDealMenuOpen]=useState(false);
  const[confirmDeal,setConfirmDeal]=useState(false);
  const[contractText,setContractText]=useState("");
  const[dragOver,setDragOver]=useState(false);
  const[fileInfo,setFileInfo]=useState(null); // {name,status} | {name,error}
  const fileInputRef=useRef(null);
  const[aiAnalysing,setAiAnalysing]=useState(false);
  const[aiResult,setAiResult]=useState(null);
  const[aiProgress,setAiProgress]=useState(null);
  const tickRef=useRef(0);
  const needsSeedRef=useRef(true);
  const intervalRef=useRef(null);

  const step=useCallback(()=>{
    // First frame after load / reset / deal-switch stays at D+0;
    // every subsequent call advances one day.
    if(needsSeedRef.current){needsSeedRef.current=false;tickRef.current=0;}
    else{tickRef.current+=1;}
    const t=tickRef.current;
    setClusters(prev=>{
      const updated=prev.map(c=>tickCluster(c,t,c.marketPrice||dealRef.current.marketPrice||INITIAL_GPU_PRICE));
      const updatedObl=obligorsRef.current.map(o=>tickObligor(o,t));
      obligorsRef.current=updatedObl;
      const p=computePoolMetrics(updated,covenants,updatedObl,dealRef.current);
      revPeakRef.current=Math.max(revPeakRef.current,p.annualRevenue);
      const tr=evaluateTriggers(updated,p,covenants,revPeakRef.current);
      const wf=computeWaterfall(p,tr,covenants,dealRef.current);
      const pr=computeSecondaryPricing(p,tr,t,covenants,dealRef.current);
      const rt=computeDynamicRatings(p,tr,covenants,t,dealRef.current);
      if(t===0&&rt) issuedRatingsRef.current=rt.map(r=>r.currentRating);
      const rtWithHistory=rt?rt.map((r,i)=>{
        const issued=issuedRatingsRef.current?.[i]||r.issueRating;
        const rScale=["D","CCC","B","BB","BBB","A","AA","AAA"];
        const curIdx=rScale.indexOf(r.currentRating);
        const issIdx=rScale.indexOf(issued);
        return{...r,
          issueRating:issued,
          downgraded:curIdx<issIdx,
          upgraded:curIdx>issIdx,
          notchesChanged:curIdx-issIdx,
        };
      }):null;
      setPool(p);setTriggers(tr);setWaterfall(wf);setTick(t);setPricing(pr);setRatings(rtWithHistory);setObligors(updatedObl);
      setRatingHistory(h=>[...h,{tick:t,
        a:rt?.[0]?.currentRating,
        b:rt?.[1]?.currentRating,
        c:rt?.[2]?.currentRating}].slice(-80));
      setPoolHistory(h=>[...h,{tick:t,ocRatio:p.ocRatio,icRatio:p.icRatio,dscr:p.dscr,waUtil:p.waUtil}].slice(-80));
      if(pr)setPriceHistory(h=>[...h,{tick:t,
        a:pr[0].dollarPrice,b:pr[1].dollarPrice,c:pr[2].dollarPrice,
        aSp:pr[0].fairSpread,bSp:pr[1].fairSpread,cSp:pr[2].fairSpread}].slice(-80));
      if(tr.length>0)setTriggerLog(log=>{
        const fresh=tr.filter(nt=>!log.some(l=>l.id===nt.id&&Math.abs(l.tick-t)<2)).map(nt=>({...nt,tick:t}));
        return[...fresh,...log].slice(0,40);
      });
      return updated;
    });
  },[covenants]);

  useEffect(()=>{step();},[]);
  useEffect(()=>{
    if(running)intervalRef.current=setInterval(step,1600);
    else clearInterval(intervalRef.current);
    return()=>clearInterval(intervalRef.current);
  },[running,step]);

  const reset=()=>{
    setRunning(false);tickRef.current=0;needsSeedRef.current=true;
    issuedRatingsRef.current=null;
    const cfg=dealCfgRef.current;
    obligorsRef.current=cfg.obligors.map(initObligor);
    revPeakRef.current=0;
    setObligors(cfg.obligors.map(initObligor));
    setClusters(cfg.facilities.map(f=>initCluster(f,cfg.meta)));
    setPool(null);setTriggers([]);setWaterfall(null);
    setTriggerLog([]);setPoolHistory([]);setPricing(null);setPriceHistory([]);
    setRatings(null);setRatingHistory([]);setTick(0);
    setTimeout(step,60);
  };

  // switch to a different preset deal (asset class) and restart the simulation
  const selectDeal=(id)=>{
    const cfg=DEALS[id];
    if(!cfg)return;
    setDealId(id);
    dealCfgRef.current=cfg;
    dealRef.current=cfg.meta;
    setDeal(cfg.meta);
    setCovenants(cfg.meta.covenants);
    setCovenantOverrides({});
    setSelectedCluster(cfg.facilities[0].id);
    setRunning(false);tickRef.current=0;needsSeedRef.current=true;
    issuedRatingsRef.current=null;revPeakRef.current=0;
    obligorsRef.current=cfg.obligors.map(initObligor);
    setObligors(cfg.obligors.map(initObligor));
    setClusters(cfg.facilities.map(f=>initCluster(f,cfg.meta)));
    setPool(null);setTriggers([]);setWaterfall(null);setTriggerLog([]);
    setPoolHistory([]);setPricing(null);setPriceHistory([]);
    setRatings(null);setRatingHistory([]);setTick(0);
    setTimeout(step,60);
  };

  // ── Document ingestion (drag-drop / browse) ──
  const loadPdfJs=()=>new Promise((resolve,reject)=>{
    if(window.pdfjsLib){resolve(window.pdfjsLib);return;}
    const s=document.createElement("script");
    s.src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    s.onload=()=>{
      try{window.pdfjsLib.GlobalWorkerOptions.workerSrc=
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";}catch(e){}
      resolve(window.pdfjsLib);
    };
    s.onerror=()=>reject(new Error("pdfjs load failed"));
    document.head.appendChild(s);
  });

  const extractPdfText=async(file)=>{
    const lib=await loadPdfJs();
    const buf=await file.arrayBuffer();
    const pdf=await lib.getDocument({data:buf}).promise;
    let out="";
    const maxPages=Math.min(pdf.numPages,20);
    for(let i=1;i<=maxPages;i++){
      const page=await pdf.getPage(i);
      const tc=await page.getTextContent();
      out+=tc.items.map(it=>it.str).join(" ")+"\n";
    }
    return out;
  };

  // DOCX = ZIP container; read word/document.xml and inflate it with the
  // browser's built-in DecompressionStream (works fully offline, no library).
  const extractDocxText=async(file)=>{
    const buf=new Uint8Array(await file.arrayBuffer());
    const dv=new DataView(buf.buffer);
    // locate End Of Central Directory record
    let eocd=-1;
    for(let i=buf.length-22;i>=0;i--){ if(dv.getUint32(i,true)===0x06054b50){eocd=i;break;} }
    if(eocd<0) throw new Error("not a zip");
    const cdOffset=dv.getUint32(eocd+16,true);
    const cdCount=dv.getUint16(eocd+10,true);
    const dec=new TextDecoder();
    let p=cdOffset, target=null;
    for(let n=0;n<cdCount;n++){
      if(dv.getUint32(p,true)!==0x02014b50) break;
      const method=dv.getUint16(p+10,true);
      const compSize=dv.getUint32(p+20,true);
      const nameLen=dv.getUint16(p+28,true);
      const extraLen=dv.getUint16(p+30,true);
      const commentLen=dv.getUint16(p+32,true);
      const localOff=dv.getUint32(p+42,true);
      const name=dec.decode(buf.subarray(p+46,p+46+nameLen));
      if(name==="word/document.xml"){ target={method,compSize,localOff}; break; }
      p+=46+nameLen+extraLen+commentLen;
    }
    if(!target) throw new Error("no document.xml");
    const lo=target.localOff;
    if(dv.getUint32(lo,true)!==0x04034b50) throw new Error("bad local header");
    const dataStart=lo+30+dv.getUint16(lo+26,true)+dv.getUint16(lo+28,true);
    const comp=buf.subarray(dataStart,dataStart+target.compSize);
    let xmlBytes;
    if(target.method===0){ xmlBytes=comp; }
    else{
      const ds=new DecompressionStream("deflate-raw");
      const stream=new Response(comp).body.pipeThrough(ds);
      xmlBytes=new Uint8Array(await new Response(stream).arrayBuffer());
    }
    let xml=dec.decode(xmlBytes);
    // preserve structure: tabs, line breaks, paragraph ends → newlines
    xml=xml.replace(/<w:tab\b[^>]*\/>/g,"\t")
           .replace(/<w:br\b[^>]*\/?>/g,"\n")
           .replace(/<\/w:p>/g,"\n");
    let txt=xml.replace(/<[^>]+>/g,"");
    txt=txt.replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">")
           .replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(+n));
    return txt.replace(/\n{3,}/g,"\n\n").trim();
  };

  const ingestFile=async(file)=>{
    if(!file)return;
    const name=file.name||"document";
    const lower=name.toLowerCase();
    setFileInfo({name,status:"Reading…"});
    try{
      let text="";
      if(lower.endsWith(".pdf")||file.type==="application/pdf"){
        text=await extractPdfText(file);
      }else if(lower.endsWith(".docx")||file.type==="application/vnd.openxmlformats-officedocument.wordprocessingml.document"){
        text=await extractDocxText(file);
      }else if(lower.endsWith(".doc")){
        setFileInfo({name,error:"Legacy .doc isn't supported — save as .docx or PDF, or paste the text."});
        return;
      }else if(/\.(txt|md|csv|json|text|rtf)$/.test(lower)||file.type.startsWith("text/")||file.type===""){
        text=await file.text();
      }else{
        // last resort: try reading as text
        text=await file.text();
      }
      text=(text||"").replace(/\u0000/g,"").trim();
      if(!text||text.length<8){
        setFileInfo({name,error:"Couldn't read any text from this file — try a PDF or paste the text."});
        return;
      }
      setContractText(text);
      setFileInfo({name,status:`Loaded · ${text.length.toLocaleString()} chars`});
    }catch(e){
      setFileInfo({name,error:"Couldn't read this file — paste the text instead."});
    }
  };

  const onDrop=(e)=>{
    e.preventDefault();setDragOver(false);
    const f=e.dataTransfer?.files?.[0];
    if(f)ingestFile(f);
    else{
      const t=e.dataTransfer?.getData("text");
      if(t){setContractText(t);setFileInfo({name:"pasted text",status:`Loaded · ${t.length.toLocaleString()} chars`});}
    }
  };

  // Parse a (possibly truncated) model reply into a JSON object, salvaging
  // as much as possible when the 1024-token cap cuts the JSON mid-object.
  const safeJson=(out)=>{
    let clean=String(out).replace(/```json|```/g,"").trim();
    const start=clean.indexOf("{");
    if(start<0)return null;
    clean=clean.slice(start);
    const tryParse=(str)=>{try{return JSON.parse(str);}catch(_){return undefined;}};
    let r=tryParse(clean);
    if(r!==undefined)return r;
    // walk back to each element boundary, balance brackets, and retry
    for(let end=clean.length;end>0;end--){
      const ch=clean[end-1];
      if(ch!=="}"&&ch!=="]")continue;
      const frag=clean.slice(0,end);
      const st=[];let inStr=false,esc=false,ok=true;
      for(let i=0;i<frag.length;i++){
        const c=frag[i];
        if(inStr){if(esc)esc=false;else if(c==="\\")esc=true;else if(c==='"')inStr=false;continue;}
        if(c==='"'){inStr=true;continue;}
        if(c==="{")st.push("}");
        else if(c==="[")st.push("]");
        else if(c==="}"||c==="]"){if(st.length===0){ok=false;break;}st.pop();}
      }
      if(!ok||inStr)continue;
      let cand=frag;
      for(let k=st.length-1;k>=0;k--)cand+=st[k];
      r=tryParse(cand);
      if(r!==undefined)return r;
    }
    return null;
  };

  const SCALAR_KEYS=["dealName","notesOutstanding","totalPool","closingDate","maturityDate","sofr",
    "ocThreshold","icThreshold","utilisationFloor","utilisationTrigger","utilisationTriggerDays",
    "maxSingleObligorPct","maxSingleClusterPct","minUptime","offlineTriggerPct","revDeclineTrigger","seniorFees"];

  // Merge a per-section extraction into the running accumulator.
  const mergeExtraction=(acc,part)=>{
    if(!part)return acc;
    for(const k of SCALAR_KEYS){
      if((acc[k]==null||acc[k]==="")&&part[k]!=null&&part[k]!=="")acc[k]=part[k];
    }
    if(!acc.summary&&part.summary&&typeof part.summary==="string")acc.summary=part.summary;
    const pushUnique=(arr,items,keyFn)=>{
      if(!Array.isArray(items))return;
      for(const it of items){
        if(!it)continue;
        const kk=(keyFn(it)||"").toString().trim().toLowerCase();
        if(!kk)continue;
        if(!arr.some(x=>(keyFn(x)||"").toString().trim().toLowerCase()===kk))arr.push(it);
      }
    };
    const normTerms=Array.isArray(part.additionalTerms)
      ? part.additionalTerms.map(normalizeTerm).filter(Boolean) : [];
    pushUnique(acc.additionalTerms,normTerms,it=>it.name||it.value);
    pushUnique(acc.tranches,part.tranches,it=>it.name||it.class);
    return acc;
  };

  const sectionPrompt=(part,idx,total)=>`You are a meticulous structured-finance analyst reading an ABS / asset-backed securities deal document (term sheet, offering memorandum or indenture). This is SECTION ${idx+1} OF ${total} of the document. Read it carefully and completely.

Extract EVERY deal term, covenant, test, trigger, eligibility criterion, concentration limit, reserve account, fee, definition with a numeric threshold, rating, and structural feature present in THIS section. Be exhaustive — do not skip minor or secondary covenants. If the same term appears again, that's fine.

Return ONLY a valid JSON object (no markdown, no prose). Use null for any field not present in this section.
{
  "dealName": string|null,
  "notesOutstanding": number|null,        // total rated notes / deal size in dollars
  "totalPool": number|null,               // collateral pool value in dollars
  "closingDate": string|null,             // YYYY-MM-DD
  "maturityDate": string|null,            // YYYY-MM-DD
  "sofr": number|null,                    // benchmark rate as decimal e.g. 0.053
  "ocThreshold": number|null,             // OC test floor e.g. 1.35
  "icThreshold": number|null,             // IC test floor e.g. 1.55
  "utilisationFloor": number|null,        // percent
  "utilisationTrigger": number|null,      // cash-trap util trigger percent
  "utilisationTriggerDays": number|null,  // consecutive days
  "maxSingleObligorPct": number|null,     // decimal e.g. 0.30
  "maxSingleClusterPct": number|null,     // decimal
  "minUptime": number|null,               // percent
  "offlineTriggerPct": number|null,       // decimal
  "revDeclineTrigger": number|null,       // decimal
  "seniorFees": number|null,              // monthly dollars
  "tranches": [ { "name": string, "rating": string|null, "size": number|null, "spread": number|null } ],
  "additionalTerms": [ { "name": string, "value": string } ],
  "summary": string|null                  // one sentence on the deal (only if this section reveals it)
}
"additionalTerms" captures EVERY other covenant, test, trigger, eligibility criterion, concentration limit, reserve account, fee, rate, period or numeric definition that doesn't fit the named fields above. Each entry is just a short "name" and its "value" — the figure/threshold EXACTLY as written (e.g. "1.42x", "60%", "$10,000,000", "45% for 5 consecutive days", "BB-", "18 months", "165 bps"). ALWAYS include the value; never emit a term without its figure. Keep names short (under 4 words) and values short. Do NOT include document-delivery / reporting obligations (engineering reports, audited financial statements, compliance certificates, utilization reports, legal opinions, rating confirmations) in additionalTerms.
"tranches" MUST list EVERY note class / tranche in the capital structure — Class A, Class B, Class C, Class D, mezzanine, subordinated, equity/residual — each with its notional in "size". Do not omit any class. Never put a note class in additionalTerms; it belongs in tranches.
Be exhaustive but keep strings concise so the JSON stays complete and valid.

DOCUMENT SECTION ${idx+1}/${total}:
${part}`;

  // Fix common scale mistakes from the model (decimals vs percents vs bps).
  const normalizeExtraction=(acc)=>{
    for(const k of ["utilisationFloor","utilisationTrigger"]){
      if(typeof acc[k]==="number"&&acc[k]>0&&acc[k]<=1.5)acc[k]=+(acc[k]*100).toFixed(2);
    }
    for(const k of ["maxSingleObligorPct","maxSingleClusterPct","offlineTriggerPct","revDeclineTrigger"]){
      if(typeof acc[k]==="number"&&acc[k]>1.5)acc[k]=+(acc[k]/100).toFixed(4);
    }
    if(typeof acc.minUptime==="number"&&acc.minUptime>0&&acc.minUptime<=1.5)acc.minUptime=+(acc.minUptime*100).toFixed(2);
    if(typeof acc.sofr==="number"&&acc.sofr>1)acc.sofr=+(acc.sofr/100).toFixed(4);
    if(Array.isArray(acc.tranches))acc.tranches.forEach(t=>{
      if(typeof t.spread==="number"&&t.spread>0&&t.spread<1)t.spread=Math.round(t.spread*10000);
    });
    return acc;
  };

  const analyseContract=async()=>{
    if(!contractText.trim())return;
    setAiAnalysing(true);setAiResult(null);setAiProgress("Reading the document…");
    const full=contractText.replace(/\r/g,"").replace(/[ \t]+/g," ").trim();
    // split into overlapping sections so the whole doc is processed, not just the top.
    // smaller sections → less output per call → far less truncation under the token cap.
    const CH=1500, OV=200, MAX_SECTIONS=16;
    const chunks=[];
    for(let i=0;i<full.length;i+=(CH-OV)){
      chunks.push(full.slice(i,i+CH));
      if(i+CH>=full.length)break;
      if(chunks.length>=MAX_SECTIONS)break;
    }
    if(chunks.length===0)chunks.push(full);
    const total=chunks.length;
    const acc={additionalTerms:[],tranches:[]};
    const haveClaude=typeof window!=="undefined"&&window.claude&&window.claude.complete;
    try{
      if(haveClaude){
        for(let ci=0;ci<total;ci++){
          setAiProgress(total>1?`Reading section ${ci+1} of ${total}…`:"Reading the document…");
          let parsed=null;
          try{
            const out=await window.claude.complete({messages:[{role:"user",content:sectionPrompt(chunks[ci],ci,total)}]});
            parsed=safeJson(out);
          }catch(_){parsed=null;}
          if(parsed)mergeExtraction(acc,parsed);
        }
        setAiProgress("Consolidating findings…");
      }

      // Dedicated capital-structure pass: one focused call over the whole doc so
      // EVERY note class is captured regardless of how the structure is formatted
      // (prose, table, bullet list). This is the authoritative tranche source.
      if(haveClaude){
        setAiProgress("Reading capital structure…");
        const capPrompt=`You are reading an ABS / structured-finance deal document. Find the CAPITAL STRUCTURE / PRIORITY OF PAYMENTS and list EVERY note class, tranche, series and the equity/residual piece — even if presented in a table, bullet list, or prose. Include ALL classes (Class A, B, C, D, E, …), senior/mezzanine/subordinated notes, and equity/residual.

Return ONLY a JSON array (no markdown, no prose), one object per class, IN ORDER from most senior to most junior:
[ { "name": "Class A Notes", "rating": "AAA"|null, "size": 150000000, "spread": 180|null } ]
- "size" is the initial principal / notional in dollars (a number, no commas).
- "spread" is the margin over the benchmark in basis points (a number) if stated, else null.
- Do NOT omit any class. Do NOT merge classes. If a value is not stated, use null.

DOCUMENT:
${full.slice(0,9000)}`;
        try{
          const out=await window.claude.complete({messages:[{role:"user",content:capPrompt}]});
          let arr=safeJson(out);
          if(arr&&!Array.isArray(arr)&&Array.isArray(arr.tranches))arr=arr.tranches;
          if(Array.isArray(arr)&&arr.length){
            const trKey0=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]/g,"");
            // dedicated pass is authoritative for ORDER (senior→junior): rebuild the list from it,
            // backfilling from any tranches the section loop already found, then append leftovers.
            const prev=acc.tranches.slice();
            const ordered=[];
            const used=new Set();
            for(const c of arr){
              if(!c)continue;
              const nm=c.name||c.class||c.tranche||"";
              if(!nm)continue;
              const k=trKey0(nm);
              const ex=prev.find(t=>trKey0(t.name||t.class)===k);
              if(ex)used.add(trKey0(ex.name||ex.class));
              ordered.push({
                name:nm,
                rating:c.rating||(ex&&ex.rating)||null,
                size:c.size??(ex?ex.size:null)??null,
                spread:c.spread??(ex?ex.spread:null)??null,
              });
            }
            // keep any section-pass tranches the dedicated call somehow missed
            for(const t of prev){
              const k=trKey0(t.name||t.class);
              if(!used.has(k)&&!ordered.some(o=>trKey0(o.name)===k))ordered.push(t);
            }
            acc.tranches=ordered;
          }
        }catch(_){}
      }
      // local fallback fills any gaps (and covers the no-Claude case)
      const local=localExtractDeal(full);
      const accEmpty=SCALAR_KEYS.every(k=>acc[k]==null)&&acc.additionalTerms.length===0;
      if(accEmpty)mergeExtraction(acc,local);
      else for(const k of SCALAR_KEYS){if(acc[k]==null&&local[k]!=null)acc[k]=local[k];}
      // safety net: regex every class/tranche from the full text and merge in any the model missed
      const localTranches=localExtractTranches(full);
      const trKey=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]/g,"");
      const haveTr=new Set(acc.tranches.map(t=>trKey(t.name||t.class)));
      for(const lt of localTranches){
        const k=trKey(lt.name);
        if(haveTr.has(k)){
          // backfill any missing size/rating/spread on the model's tranche
          const ex=acc.tranches.find(t=>trKey(t.name||t.class)===k);
          if(ex){if(ex.size==null&&lt.size!=null)ex.size=lt.size;
            if(!ex.rating&&lt.rating)ex.rating=lt.rating;
            if(ex.spread==null&&lt.spread!=null)ex.spread=lt.spread;
            if(ex.wal==null&&lt.wal!=null)ex.wal=lt.wal;
            if(ex.advanceRate==null&&lt.advanceRate!=null)ex.advanceRate=lt.advanceRate;}
        }else{haveTr.add(k);acc.tranches.push(lt);}
      }
      if(!acc.summary)acc.summary=acc.dealName?`${acc.dealName} — extracted from the document.`:"Deal specification extracted from the document.";
      normalizeExtraction(acc);
      const anything=SCALAR_KEYS.some(k=>acc[k]!=null)||acc.additionalTerms.length>0||acc.tranches.length>0;
      setAiResult(anything?acc:{summary:"Could not parse the document — check the format and try again.",error:true});
    }catch(e){
      const local=localExtractDeal(full);
      const ok=SCALAR_KEYS.some(k=>local[k]!=null);
      setAiResult(ok?{...local,additionalTerms:[],tranches:[]}:{summary:"Could not parse the document — check the format and try again.",error:true});
    }
    setAiProgress(null);
    setAiAnalysing(false);
  };

  // metadata fields that live on the deal object (not covenants)
  const DEAL_META_KEYS=["dealName","notesOutstanding","totalPool","closingDate","maturityDate","sofr"];
  const COVENANT_KEYS=["ocThreshold","icThreshold","utilisationFloor","utilisationTrigger",
    "utilisationTriggerDays","maxSingleObligorPct","maxSingleClusterPct","minUptime",
    "offlineTriggerPct","revDeclineTrigger","seniorFees"];

  const loadExtractedDeal=()=>{
    if(!aiResult||aiResult.error)return;
    const p=aiResult;
    // build new deal metadata, keeping current values where extraction returned null
    const term=(p.closingDate&&p.maturityDate)?
      `${(((new Date(p.maturityDate)-new Date(p.closingDate))/(365.25*864e5))||0).toFixed(1)}yr`:deal.term;
    const newDeal={...deal,
      name:p.dealName??deal.name,
      notesOutstanding:p.notesOutstanding??deal.notesOutstanding,
      totalPool:p.totalPool??deal.totalPool,
      closingDate:p.closingDate??deal.closingDate,
      maturityDate:p.maturityDate??deal.maturityDate,
      term,
      sofr:p.sofr??deal.sofr,
    };
    const covUpdates={};
    COVENANT_KEYS.forEach(k=>{if(typeof p[k]==="number")covUpdates[k]=p[k];});
    const newCov={...covenants,...covUpdates};
    newDeal.covenants=newCov; // this deal's covenant baseline (for manual-override reset)
    dealRef.current=newDeal;
    setDeal(newDeal);
    setCovenants(newCov);
    setCovenantOverrides({}); // a freshly loaded deal is the new baseline, not an override
    setShowNewDeal(false);
    setConfirmDeal(false);
    setAiResult(null);
    setContractText("");
    reset(); // re-run the simulation from D+0 on the new deal
  };

  const updateCovenant=(key,val)=>{
    const num=parseFloat(val);
    if(!isNaN(num)){
      setCovenants(cv=>({...cv,[key]:num}));
      setCovenantOverrides(o=>({...o,[key]:num}));
    }
  };

  const cashTrap=waterfall?.cashTrapActive;
  const alertCount=triggers.length;
  const selCluster=clusters.find(c=>c.id===selectedCluster)||clusters[0];

  return(
    <div style={{fontFamily:FF3,background:C.bg,minHeight:"100vh",color:C.ink}}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=Space+Mono:wght@400;700&family=Inter:wght@400;500;600&display=swap');
        *{box-sizing:border-box;margin:0;padding:0}
        ::-webkit-scrollbar{width:4px;height:4px}
        ::-webkit-scrollbar-thumb{background:${C.blue200};border-radius:2px}
        @keyframes blink{0%,100%{opacity:1}50%{opacity:0.3}}
        @keyframes slideDown{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:translateY(0)}}
        @keyframes shimmer{0%{background-position:200% center}100%{background-position:-200% center}}
        @keyframes glow{0%,100%{box-shadow:0 0 8px ${C.red}44}50%{box-shadow:0 0 20px ${C.red}88}}
        @keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
        @keyframes fadeIn{from{opacity:0}to{opacity:1}}
        .tab-btn{background:none;border:none;cursor:pointer;font-family:'Space Grotesk',sans-serif;font-size:13px;font-weight:500;padding:10px 18px;color:${C.muted};border-bottom:2px solid transparent;transition:all .15s}
        .tab-btn.active{color:${C.blue600};border-bottom-color:${C.blue500};font-weight:700}
        .tab-btn:hover:not(.active){color:${C.ink}}
        .cluster-card{transition:all .2s;cursor:pointer}
        .cluster-card:hover{transform:translateY(-2px)}
        .ctrl-btn{border:none;cursor:pointer;font-family:'Space Grotesk',sans-serif;font-weight:600;font-size:13px;border-radius:10px;padding:8px 20px;transition:all .15s}
        .ctrl-btn:hover{filter:brightness(0.92)}
        input[type=number]{appearance:none;-moz-appearance:textfield}
        input[type=number]::-webkit-outer-spin-button,input[type=number]::-webkit-inner-spin-button{-webkit-appearance:none}
        textarea{resize:vertical}
        input::placeholder,textarea::placeholder{color:${C.faint}}
        ::selection{background:${C.blue500}55}
      `}</style>

      {/* ── HEADER ── */}
      <header style={{background:C.navy,padding:"0 28px",height:58,display:"flex",alignItems:"center",
        justifyContent:"space-between",position:"sticky",top:0,zIndex:200,boxShadow:"0 2px 20px rgba(0,0,0,0.2)"}}>
        <div style={{display:"flex",alignItems:"center",gap:14}}>
          <img src={(window.__resources&&window.__resources.logo)||"assets/greyhound-logo.png"} alt="GREYHOUND" height="34"
            style={{height:34,width:"auto",display:"block"}}/>
        </div>
        <div style={{display:"flex",alignItems:"center",gap:24}}>
          <div style={{position:"relative"}}>
            <button onClick={()=>setDealMenuOpen(o=>!o)}
              style={{display:"flex",alignItems:"center",gap:12,background:dealMenuOpen?"#231F1A":"transparent",
                border:`1px solid ${dealMenuOpen?"#3A352D":"transparent"}`,borderRadius:10,padding:"5px 12px 5px 13px",
                cursor:"pointer",transition:"background .15s,border-color .15s"}}
              onMouseEnter={e=>{if(!dealMenuOpen)e.currentTarget.style.background="#201C18";}}
              onMouseLeave={e=>{if(!dealMenuOpen)e.currentTarget.style.background="transparent";}}>
              <span style={{width:8,height:8,borderRadius:"50%",background:terms.mapAccent,
                boxShadow:`0 0 8px ${terms.mapAccent}`,flexShrink:0}}/>
              <div style={{textAlign:"left"}}>
                <div style={{fontSize:9,color:"#F5C566",letterSpacing:"0.14em",fontFamily:FF2}}>DEAL</div>
                <div style={{fontSize:13,fontWeight:700,color:C.white,fontFamily:FF2,whiteSpace:"nowrap"}}>{deal.name}</div>
              </div>
              <span style={{fontSize:9,color:C.faint,marginLeft:2,transform:dealMenuOpen?"rotate(180deg)":"none",
                transition:"transform .18s"}}>▼</span>
            </button>
            {dealMenuOpen&&(
              <React.Fragment>
                <div onClick={()=>setDealMenuOpen(false)}
                  style={{position:"fixed",inset:0,zIndex:300}}/>
                <div style={{position:"absolute",top:"calc(100% + 8px)",left:0,zIndex:301,
                  background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:6,
                  minWidth:288,boxShadow:"0 18px 50px rgba(0,0,0,0.6)"}}>
                  <div style={{fontSize:9,color:C.faint,letterSpacing:"0.16em",fontFamily:FF2,
                    padding:"6px 10px 8px"}}>SELECT ASSET CLASS</div>
                  {[
                    {id:"gpu",  short:"GPU Compute"},
                    {id:"solar",short:"Solar Farms"},
                    {id:"wind", short:"Wind Turbines"},
                  ].map(o=>{
                    const m=DEALS[o.id].meta, ac=DEALS[o.id].terms.mapAccent, active=dealId===o.id;
                    return(
                      <button key={o.id}
                        onClick={()=>{if(!active)selectDeal(o.id);setDealMenuOpen(false);}}
                        style={{display:"flex",alignItems:"center",gap:12,width:"100%",textAlign:"left",
                          background:active?"#231F1A":"transparent",border:"none",
                          borderRadius:8,padding:"10px 11px",cursor:"pointer",transition:"background .12s"}}
                        onMouseEnter={e=>{if(!active)e.currentTarget.style.background="#201C18";}}
                        onMouseLeave={e=>{if(!active)e.currentTarget.style.background="transparent";}}>
                        <span style={{width:9,height:9,borderRadius:"50%",background:ac,flexShrink:0,
                          boxShadow:active?`0 0 8px ${ac}`:"none"}}/>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontSize:12.5,fontWeight:700,color:active?C.white:C.ink,fontFamily:FF1,
                            display:"flex",alignItems:"center",gap:8}}>
                            {o.short}
                            <span style={{fontSize:10,fontWeight:600,color:C.faint,fontFamily:FF2}}>· {m.name}</span>
                          </div>
                          <div style={{fontSize:10,color:C.faint,fontFamily:FF2,marginTop:2,
                            whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{m.assetType}</div>
                        </div>
                        {active&&<span style={{fontSize:11,color:ac,flexShrink:0}}>●</span>}
                      </button>
                    );
                  })}
                </div>
              </React.Fragment>
            )}
          </div>
          <div style={{width:1,height:28,background:"#2C2823"}}/>
          <div style={{textAlign:"center"}}>
            <div style={{fontSize:9,color:"#F5C566",letterSpacing:"0.14em",fontFamily:FF2}}>SIM DAY</div>
            <div style={{fontSize:13,fontWeight:700,color:C.blue300,fontFamily:FF2}}>D+{tick}</div>
          </div>
          <div style={{width:1,height:28,background:"#2C2823"}}/>
          {alertCount>0?(
            <div style={{background:"#3D0A14",border:`1px solid ${C.red}`,borderRadius:20,padding:"4px 14px",
              fontSize:11,fontWeight:700,color:C.red,fontFamily:FF2,letterSpacing:"0.06em",
              animation:"glow 2s ease-in-out infinite"}}>⚠ {alertCount} TRIGGER{alertCount>1?"S":""}</div>
          ):(
            <div style={{background:"#052E16",border:`1px solid ${C.green}`,borderRadius:20,padding:"4px 14px",
              fontSize:11,fontWeight:700,color:C.green,fontFamily:FF2,letterSpacing:"0.06em"}}>● NOMINAL</div>
          )}
        </div>
        <div style={{display:"flex",gap:8}}>
          <button className="ctrl-btn" onClick={()=>setRunning(r=>!r)} style={{
            background:running?"#2C2823":"linear-gradient(135deg,#FB923C,#EA7317)",
            color:C.white,boxShadow:running?"none":"0 0 16px #FB923C44"}}>
            {running?"⏸ Pause":"▶ Run"}
          </button>
          <button className="ctrl-btn" onClick={step} style={{background:"#2C2823",color:C.blue300}}>+1d</button>
          <button className="ctrl-btn" onClick={reset} style={{background:"#2C2823",color:C.faint}}>↺ Reset</button>
        </div>
      </header>

      <div style={{background:C.card,borderBottom:`1px solid ${C.border}`,padding:"0 28px",display:"flex"}}>
        {[
          {id:"overview",label:"Overview"},
          {id:"structure",label:"Structure"},
          {id:"clusters",label:"Clusters"},
          {id:"location",label:"Location"},
          {id:"waterfall",label:"Waterfall"},
          {id:"triggers",label:`Events${triggerLog.length>0?` (${triggerLog.length})`:""}`},
          {id:"pricing",label:"Pricing"},
          {id:"ratings",label:"Ratings"},
          {id:"covenants",label:"Add New Deal"},
        ].map(t=>(
          <button key={t.id} className={`tab-btn ${tab===t.id?"active":""}`} onClick={()=>setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      <main style={{padding:"24px 28px",maxWidth:1440,margin:"0 auto"}}>

        {/* ═══ OVERVIEW ═══ */}
        {tab==="overview"&&pool&&(
          <div style={{display:"flex",flexDirection:"column",gap:20}}>
            <div style={{display:"grid",gridTemplateColumns:"auto 1fr",gap:16}}>
              <div style={{background:C.card,borderRadius:16,padding:"24px 28px",border:`1px solid ${C.border}`,
                boxShadow:"0 1px 3px rgba(0,0,0,0.04)",display:"flex",gap:36,alignItems:"center"}}>
                {[
                  {value:pool.dscr,threshold:covenants.dscrThreshold,label:"DSCR",format:fmtX},
                  {value:pool.ocRatio,threshold:covenants.ocThreshold,label:"OC Ratio",format:fmtX},
                  {value:pool.icRatio,threshold:covenants.icThreshold,label:"IC Ratio",format:fmtX},
                  {value:pool.waUtil,threshold:covenants.utilisationFloor,label:"WA Util %",format:fmtPct},
                ].map(g=><ArcGauge key={g.label} {...g}/>)}
              </div>
              <div style={{background:C.navy,borderRadius:16,padding:"22px 24px",
                display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:16}}>
                {[
                  {label:"Pool Value",    value:fmt$(pool.eligibleValue), sub:"eligible"},
                  {label:"Notes Out",     value:fmt$(deal.notesOutstanding),sub:"outstanding"},
                  {label:"Ann. Revenue",  value:fmt$(pool.annualRevenue),  sub:"projected"},
                  {label:"Online GPUs",   value:`${pool.onlineGPUs.toLocaleString()}`,sub:`/ ${pool.totalGPUs.toLocaleString()}`},
                  {label:"Max Obligor",   value:fmtPct(pool.maxObligorPct*100),sub:"concentration"},
                  {label:"Spot Price",    value:`$${INITIAL_GPU_PRICE.toFixed(2)}/hr`,sub:"H100 SXM5"},
                ].map(({label,value,sub})=>(
                  <div key={label} style={{padding:"10px 14px",background:"#211D17",borderRadius:10}}>
                    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4}}>
                      <div style={{fontSize:9,color:"#F5C566",letterSpacing:"0.14em",fontFamily:FF2}}>{label.toUpperCase()}</div>
                      <InfoTooltip label={label}/>
                    </div>
                    <div style={{fontSize:18,fontWeight:700,color:C.white,fontFamily:FF1}}>{value}</div>
                    <div style={{fontSize:10,color:"#94897A",marginTop:2}}>{sub}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Obligor concentration bar */}
            <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:14,padding:"18px 24px"}}>
              <div style={{fontSize:11,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
                fontFamily:FF1,marginBottom:12}}>Obligor Revenue Concentration</div>
              <div style={{display:"flex",height:28,borderRadius:8,overflow:"hidden",marginBottom:10}}>
                {pool.obligorRevenue.map((o,i)=>{
                  const cols=[C.blue500,C.amber,C.cyan,C.faint];
                  const w=o.contractedPct*100;
                  const bg=o.regime==="defaulted"
                    ?`repeating-linear-gradient(45deg,${C.red},${C.red} 5px,${C.redDeep} 5px,${C.redDeep} 10px)`
                    :o.regime==="stressed"
                    ?`repeating-linear-gradient(45deg,${C.amber},${C.amber} 5px,#D97706 5px,#D97706 10px)`
                    :cols[i];
                  return(
                    <div key={o.id} title={`${o.name} · ${o.regime}`} style={{width:`${w}%`,background:bg,display:"flex",
                      alignItems:"center",justifyContent:"center",transition:"width .5s ease"}}>
                      {w>8&&<span style={{fontSize:9,fontWeight:700,color:C.white,fontFamily:FF2}}>
                        {w.toFixed(0)}%
                      </span>}
                    </div>
                  );
                })}
              </div>
              <div style={{display:"flex",gap:18,flexWrap:"wrap",alignItems:"center"}}>
                {pool.obligorRevenue.map((o,i)=>{
                  const cols=[C.blue500,C.amber,C.cyan,C.faint];
                  const breached=o.contractedPct>covenants.maxSingleObligorPct;
                  const statusCol=o.regime==="defaulted"?C.redDeep:o.regime==="stressed"?C.amber:C.green;
                  const ratingCol=ratingTextColor(o.currentRating);
                  return(
                    <div key={o.id} style={{display:"flex",alignItems:"center",gap:6,fontSize:11}}>
                      <div style={{width:10,height:10,borderRadius:2,background:cols[i]}}/>
                      <span style={{fontWeight:600,color:breached?C.red:C.ink}}>{o.name}</span>
                      <span style={{color:breached?C.red:C.faint,fontFamily:FF2}}>
                        {(o.contractedPct*100).toFixed(1)}%
                      </span>
                      <span style={{fontSize:9,fontWeight:700,color:ratingCol,fontFamily:FF2}}>{o.currentRating}</span>
                      {o.regime!=="healthy"&&(
                        <span style={{fontSize:8,fontWeight:800,letterSpacing:"0.08em",color:C.white,
                          background:statusCol,padding:"1px 6px",borderRadius:10,fontFamily:FF2}}>
                          {o.regime==="defaulted"?"DEFAULT":`STRESS ${(o.payFactor*100).toFixed(0)}%`}
                        </span>
                      )}
                      {breached&&<span style={{fontSize:9,color:C.red,fontWeight:700}}>⚠ LIMIT</span>}
                    </div>
                  );
                })}
                <div style={{marginLeft:"auto",fontSize:10,color:C.faint,fontFamily:FF2}}>
                  HHI {pool.hhi.toFixed(3)}{pool.revLossPct>0.005?` · rev −${(pool.revLossPct*100).toFixed(0)}%`:""} · limit {(covenants.maxSingleObligorPct*100).toFixed(0)}%
                </div>
              </div>
            </div>

            <div>
              <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
                fontFamily:FF1,marginBottom:12}}>Active Triggers ({triggers.length})</div>
              <ActiveTriggersPanel triggers={triggers} expandedTrigger={expandedTrigger}
                setExpandedTrigger={setExpandedTrigger}/>
            </div>

            <div>
              <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
                fontFamily:FF1,marginBottom:12}}>Cluster Health Monitor</div>
              <div style={{display:"grid",gridTemplateColumns:"repeat(6,1fr)",gap:12}}>
                {clusters.map(c=>{
                  const glow=regimeGlow[c.regime];
                  const isAlert=c.regime==="distressed"||!c.eligible;
                  return(
                    <div key={c.id} className="cluster-card" onClick={()=>{setSelectedCluster(c.id);setTab("clusters");}}
                      style={{background:C.card,border:`1.5px solid ${isAlert?glow:C.border}`,borderRadius:14,
                        padding:"16px 14px",boxShadow:isAlert?`0 0 16px ${glow}33`:"0 1px 3px rgba(0,0,0,0.04)",
                        animation:isAlert?"glow 2.5s ease-in-out infinite":"none"}}>
                      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
                        <span style={{fontSize:10,fontWeight:700,color:C.muted,fontFamily:FF2}}>{c.id}</span>
                        <span style={{width:8,height:8,borderRadius:"50%",background:glow,boxShadow:`0 0 6px ${glow}`,
                          display:"inline-block",animation:isAlert?"blink 1.5s ease-in-out infinite":"none"}}/>
                      </div>
                      <div style={{fontSize:10,color:C.faint,marginBottom:8}}>{c.label}</div>
                      <div style={{fontSize:26,fontWeight:700,color:glow,fontFamily:FF1,lineHeight:1}}>
                        {c.utilisation.toFixed(0)}<span style={{fontSize:14}}>%</span>
                      </div>
                      <div style={{fontSize:9,color:C.faint,marginBottom:8}}>utilisation</div>
                      <Spark data={c.utilisationHistory.slice(-20)} color={glow} w={100} h={22} threshold={covenants.utilisationTrigger}/>
                      <div style={{marginTop:8,display:"inline-block",fontSize:9,fontWeight:700,letterSpacing:"0.1em",
                        textTransform:"uppercase",color:glow,background:regimeBadgeBg[c.regime],
                        padding:"2px 8px",borderRadius:20,fontFamily:FF2}}>{c.regime}</div>
                      {!c.eligible&&<div style={{fontSize:9,color:C.red,fontWeight:700,marginTop:4}}>⚠ INELIGIBLE</div>}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ═══ STRUCTURE ═══ */}
        {tab==="structure"&&<StructureTab dealId={dealId} deal={deal} terms={terms} />}

        {/* ═══ CLUSTERS ═══ */}
        {tab==="clusters"&&selCluster&&<ClusterTab
          selCluster={selCluster}
          clusters={clusters}
          selectedCluster={selectedCluster}
          setSelectedCluster={setSelectedCluster}
          covenants={covenants}
          terms={terms}
          obligors={obligors}
        />}

        {/* ═══ LOCATION ═══ */}
        {tab==="location"&&<LocationTab
          clusters={clusters}
          covenants={covenants}
          setSelectedCluster={setSelectedCluster}
          setTab={setTab}
          terms={terms}
        />}

        {/* ═══ WATERFALL ═══ */}
        {tab==="waterfall"&&waterfall&&pool&&(
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:20}}>
            <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:24}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:20}}>
                <div>
                  <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
                    fontFamily:FF1}}>Payment Waterfall</div>
                  <div style={{fontSize:11,color:C.faint,marginTop:3}}>Monthly revenue: <span style={{fontFamily:FF2,color:C.ink,fontWeight:600}}>{fmt$(waterfall.monthlyRevenue)}</span></div>
                </div>
                {waterfall.cashTrapActive&&(
                  <div style={{background:C.redBg,border:`1px solid ${C.red}`,borderRadius:20,padding:"4px 12px",
                    fontSize:10,fontWeight:700,color:C.red,fontFamily:FF2,letterSpacing:"0.08em",
                    animation:"blink 1.5s ease-in-out infinite"}}>🔴 CASH TRAP</div>
                )}
              </div>
              <div style={{display:"flex",flexDirection:"column",gap:6}}>
                {waterfall.steps.map((step,i)=>{
                  const pct=waterfall.monthlyRevenue>0?Math.min(step.amount/waterfall.monthlyRevenue,1):0;
                  const isTrap=step.name.includes("Cash Trap");
                  const isBlocked=step.blocked;
                  return(
                    <div key={i} style={{borderRadius:10,padding:"10px 14px",
                      background:isBlocked?C.bg:isTrap?C.redBg:C.blue50,
                      border:`1px solid ${isBlocked?C.border:isTrap?C.red:C.blue100}`,
                      opacity:isBlocked?0.55:1,animation:isTrap?"glow 2s ease-in-out infinite":"none"}}>
                      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:isBlocked?0:6}}>
                        <div style={{fontSize:12,fontWeight:600,color:isBlocked?C.faint:isTrap?C.red:C.ink}}>
                          <span style={{fontFamily:FF2,fontSize:10,color:C.faint,marginRight:8}}>{String(i+1).padStart(2,"0")}</span>
                          {step.name}
                        </div>
                        <div style={{fontSize:13,fontWeight:700,fontFamily:FF2,
                          color:isBlocked?C.border:isTrap?C.red:C.blue700}}>{fmt$(step.amount)}</div>
                      </div>
                      {!isBlocked&&step.amount>0&&(
                        <div style={{height:3,background:C.border,borderRadius:2,overflow:"hidden"}}>
                          <div style={{height:"100%",width:`${pct*100}%`,background:isTrap?C.red:C.blue500,
                            borderRadius:2,transition:"width .5s ease"}}/>
                        </div>
                      )}
                      {step.note&&<div style={{fontSize:10,color:isTrap?C.red:isBlocked?C.red:C.faint,marginTop:4}}>{step.note}</div>}
                    </div>
                  );
                })}
              </div>
            </div>
            <div style={{display:"flex",flexDirection:"column",gap:16}}>
              <div style={{background:C.navy,borderRadius:16,padding:24}}>
                <div style={{fontSize:12,fontWeight:700,color:"#F5C566",letterSpacing:"0.1em",textTransform:"uppercase",
                  fontFamily:FF1,marginBottom:16}}>Capital Structure</div>
                <div style={{display:"flex",height:80,borderRadius:10,overflow:"hidden",marginBottom:16}}>
                  {[{col:C.blue500},{col:C.blue400},{col:C.blue300},{col:"#5A5446"}].map((t,i)=>{
                    const tr=deal.tranches[i];
                    return(
                      <div key={tr.name} style={{width:`${tr.balance/deal.totalPool*100}%`,background:t.col,
                        display:"flex",flexDirection:"column",justifyContent:"center",alignItems:"center"}}>
                        <div style={{fontSize:10,fontWeight:700,color:"rgba(255,255,255,0.9)",fontFamily:FF2}}>{tr.name}</div>
                        <div style={{fontSize:9,color:"rgba(255,255,255,0.6)"}}>{tr.rating}</div>
                      </div>
                    );
                  })}
                </div>
                {deal.tranches.map((t,i)=>(
                  <div key={t.name} style={{display:"flex",justifyContent:"space-between",padding:"7px 0",
                    borderBottom:`1px solid #2C2823`,fontSize:12}}>
                    <span style={{color:[C.blue500,C.blue400,C.blue300,C.faint][i],fontWeight:600}}>{t.name}</span>
                    <div style={{display:"flex",gap:16,fontFamily:FF2,fontSize:11}}>
                      <span style={{color:"#F5C566"}}>{fmt$(t.balance)}</span>
                      {t.spread&&<span style={{color:C.cyan}}>SOFR+{t.spread}bps</span>}
                    </div>
                  </div>
                ))}
              </div>
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:20}}>
                <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
                  fontFamily:FF1,marginBottom:14}}>Test Results</div>
                {pool&&[
                  {name:"OC Test",info:"OC Ratio",passing:pool.ocRatio>=covenants.ocThreshold,val:fmtX(pool.ocRatio),floor:fmtX(covenants.ocThreshold)},
                  {name:"IC Test",info:"IC Ratio",passing:pool.icRatio>=covenants.icThreshold,val:fmtX(pool.icRatio),floor:fmtX(covenants.icThreshold)},
                  {name:"DSCR Test",info:"DSCR",passing:pool.dscr>=covenants.dscrThreshold,val:fmtX(pool.dscr),floor:fmtX(covenants.dscrThreshold)},
                  {name:"Util Floor",info:"WA Util %",passing:pool.waUtil>=covenants.utilisationFloor,val:fmtPct(pool.waUtil),floor:fmtPct(covenants.utilisationFloor)},
                  {name:"Cash Trap",info:"Cash Trap",passing:!waterfall.cashTrapActive,val:waterfall.cashTrapActive?"ACTIVE":"CLEAR",floor:""},
                  {name:"Conc. Limit",info:"Max Obligor",passing:pool.maxObligorPct<=covenants.maxSingleObligorPct,
                    val:fmtPct(pool.maxObligorPct*100),floor:fmtPct(covenants.maxSingleObligorPct*100)},
                ].map(({name,info,passing,val,floor})=>(
                  <div key={name} style={{display:"flex",justifyContent:"space-between",alignItems:"center",
                    padding:"9px 14px",borderRadius:8,marginBottom:6,
                    background:passing?C.greenBg:C.redBg,border:`1px solid ${passing?C.green:C.red}`}}>
                    <span style={{display:"flex",alignItems:"center",gap:6,fontSize:12,fontWeight:600,color:passing?C.green:C.red}}>{name}<InfoTooltip label={info}/></span>
                    <div style={{display:"flex",gap:12,alignItems:"center"}}>
                      {floor&&<span style={{fontSize:10,color:C.faint}}>min {floor}</span>}
                      <span style={{fontFamily:FF2,fontWeight:700,color:passing?C.green:C.red,fontSize:13}}>{val}</span>
                      <span style={{fontSize:14,color:passing?C.green:C.red}}>{passing?"✓":"✗"}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ═══ EVENTS ═══ */}
        {tab==="triggers"&&(
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:20}}>
            <div>
              <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
                fontFamily:FF1,marginBottom:12}}>Coverage Ratio History</div>
              {poolHistory.length>4?(
                <CoverageChart poolHistory={poolHistory} covenants={covenants}/>
              ):(
                <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:14,padding:28,
                  textAlign:"center",color:C.faint,fontFamily:FF2,fontSize:12}}>
                  Run the simulation to build coverage history…
                </div>
              )}
            </div>
            <div>
              <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
                fontFamily:FF1,marginBottom:12}}>Event Log</div>
              <div style={{background:C.navy,borderRadius:14,overflow:"hidden",maxHeight:500,overflowY:"auto"}}>
                {triggerLog.length===0?(
                  <div style={{padding:28,textAlign:"center",color:"#94897A",fontFamily:FF2,fontSize:12}}>No events recorded yet</div>
                ):triggerLog.map((t,i)=>(
                  <div key={`${t.id}-${i}`} style={{padding:"10px 16px",borderBottom:`1px solid #2C2823`,
                    display:"flex",gap:12,alignItems:"flex-start",background:i===0?"#211D17":"transparent"}}>
                    <span style={{fontSize:9,fontFamily:FF2,color:"#94897A",flexShrink:0,marginTop:2,width:32}}>D+{t.tick}</span>
                    <div style={{width:6,height:6,borderRadius:"50%",background:severityColor(t.severity),flexShrink:0,marginTop:5,
                      boxShadow:`0 0 4px ${severityColor(t.severity)}`}}/>
                    <div>
                      <div style={{fontSize:10,fontWeight:700,color:severityColor(t.severity),marginBottom:2,fontFamily:FF2}}>{t.type}</div>
                      <div style={{fontSize:11,color:"#F5C566"}}>{t.message}</div>
                      <div style={{fontSize:9,color:"#94897A",marginTop:2}}>→ {t.structuralResponse?.replace(/_/g," ")}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ═══ PRICING ═══ */}
        {tab==="pricing"&&(
          <div style={{display:"flex",flexDirection:"column",gap:20}}>
            <div style={{background:C.navy,borderRadius:16,padding:"18px 24px",
              display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div>
                <div style={{fontSize:14,fontWeight:700,color:C.white,fontFamily:FF1,marginBottom:4}}>
                  Secondary Market Pricing
                </div>
                <div style={{fontSize:12,color:"#F5C566",maxWidth:600}}>
                  Each tranche priced independently using attachment-point-adjusted sensitivity curves. Class A barely moves; Class C amplifies every signal.
                </div>
              </div>
              <div style={{textAlign:"right"}}>
                <div style={{fontSize:9,color:"#94897A",fontFamily:FF2,marginBottom:4}}>POOL HEALTH</div>
                <div style={{fontSize:18,fontWeight:700,color:
                  pricing&&pricing[0].healthScore>=70?C.green:
                  pricing&&pricing[0].healthScore>=45?C.amber:C.red,
                  fontFamily:FF2}}>
                  {pricing?pricing[0].healthScore:"-"}<span style={{fontSize:11}}>/100</span>
                </div>
                <div style={{fontSize:9,color:"#94897A",fontFamily:FF2}}>drives all spreads</div>
              </div>
            </div>

            {pricing?(
              <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:16}}>
                {pricing.map((p,i)=>{
                  const priceColor=p.dollarPrice>=98?C.green:p.dollarPrice>=93?C.blue500:p.dollarPrice>=85?C.amber:C.red;
                  const totalBps=p.breakdown.reduce((s,b)=>s+b.bps,0);
                  return(
                    <div key={p.name} style={{background:C.card,border:`1.5px solid ${p.marketColor}`,
                      borderRadius:16,overflow:"hidden",boxShadow:`0 0 20px ${p.marketColor}22`}}>
                      <div style={{background:C.navy,padding:"16px 20px",display:"flex",
                        justifyContent:"space-between",alignItems:"flex-start"}}>
                        <div>
                          <div style={{fontSize:16,fontWeight:700,color:C.white,fontFamily:FF1}}>{p.name}</div>
                          <div style={{fontSize:11,color:"#F5C566",marginTop:2}}>
                            {ratings?.[i]?.currentRating||p.rating}
                            {ratings?.[i]&&ratings[i].currentRating!==ratings[i].issueRating?
                              <span style={{color:ratings[i].downgraded?"#FCA5A5":"#86EFAC"}}> ({ratings[i].downgraded?"↓":"↑"} {ratings[i].issueRating})</span>:null}
                            {" · WAL "}{p.wal}y · {fmt$(p.balance)}
                          </div>
                        </div>
                        <div style={{background:p.marketColor+"22",border:`1px solid ${p.marketColor}`,
                          borderRadius:20,padding:"4px 12px",fontSize:10,fontWeight:700,color:p.marketColor,
                          fontFamily:FF2,letterSpacing:"0.1em"}}>{p.marketability}</div>                      </div>
                      <div style={{padding:"20px 20px 0",textAlign:"center"}}>
                        <div style={{fontSize:9,color:C.faint,letterSpacing:"0.12em",fontFamily:FF2,marginBottom:4}}>EST. DOLLAR PRICE</div>
                        <div style={{fontSize:52,fontWeight:700,color:priceColor,fontFamily:FF1,lineHeight:1}}>
                          {p.dollarPrice.toFixed(2)}
                        </div>
                        <div style={{fontSize:12,color:C.faint,marginTop:2}}>cents on the dollar</div>
                        <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:6,marginTop:8}}>
                          <div style={{fontSize:12,fontWeight:700,fontFamily:FF2,
                            color:p.dollarPrice>=100?C.green:C.red}}>
                            {p.dollarPrice>=100?"▲":"▼"} {Math.abs(p.dollarPrice-100).toFixed(2)} pts vs par
                          </div>
                        </div>
                      </div>
                      <div style={{padding:"16px 20px",display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:10,
                        borderTop:`1px solid ${C.bg}`,marginTop:16}}>
                        {[
                          {label:"Issue Spread",value:`+${p.issueSpread}bps`,color:C.muted},
                          {label:"Fair Spread",value:`+${p.fairSpread}bps`,color:priceColor},
                          {label:"Widening",value:p.spreadWiden>0?`+${p.spreadWiden}bps`:`${p.spreadWiden}bps`,
                            color:p.spreadWiden>0?C.red:C.green},
                        ].map(({label,value,color})=>(
                          <div key={label} style={{textAlign:"center"}}>
                            <div style={{display:"flex",alignItems:"center",justifyContent:"center",gap:4,marginBottom:4}}>
                              <div style={{fontSize:9,color:C.faint,letterSpacing:"0.08em",fontFamily:FF2}}>{label}</div>
                              <InfoTooltip label={label}/>
                            </div>
                            <div style={{fontSize:13,fontWeight:700,color,fontFamily:FF2}}>{value}</div>
                          </div>
                        ))}
                      </div>
                      {p.breakdown.length>0&&(
                        <div style={{padding:"14px 20px 18px",borderTop:`1px solid ${C.bg}`}}>
                          <div style={{fontSize:9,color:C.faint,letterSpacing:"0.1em",textTransform:"uppercase",
                            fontFamily:FF2,marginBottom:10}}>Spread Premium Drivers</div>
                          {p.breakdown.map(b=>(
                            <div key={b.label} style={{marginBottom:6}}>
                              <div style={{display:"flex",justifyContent:"space-between",marginBottom:2}}>
                                <span style={{fontSize:10,color:C.muted}}>{b.label}</span>
                                <span style={{fontSize:10,fontWeight:700,color:b.color,fontFamily:FF2}}>+{b.bps}bps</span>
                              </div>
                              <div style={{height:4,background:C.bg,borderRadius:2,overflow:"hidden"}}>
                                <div style={{height:"100%",width:`${totalBps>0?(b.bps/totalBps)*100:0}%`,
                                  background:b.color,borderRadius:2,transition:"width .5s ease",
                                  boxShadow:`0 0 4px ${b.color}88`}}/>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      <div style={{padding:"10px 20px 14px",borderTop:`1px solid ${C.bg}`,display:"flex",justifyContent:"space-between"}}>
                        <div style={{display:"flex",alignItems:"center",gap:4,fontSize:10,color:C.faint}}>
                          Mod. Dur: <span style={{fontFamily:FF2,color:C.ink,fontWeight:600}}>{p.modDur.toFixed(2)}y</span>
                          <InfoTooltip label="Mod. Dur"/>
                        </div>
                        <div style={{display:"flex",alignItems:"center",gap:4,fontSize:10,color:C.faint}}>
                          All-in: <span style={{fontFamily:FF2,color:C.ink,fontWeight:600}}>{((deal.sofr+p.fairSpread/10000)*100).toFixed(2)}%</span>
                          <InfoTooltip label="All-in yield"/>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ):(
              <div style={{textAlign:"center",padding:40,color:C.faint}}>Loading…</div>
            )}

            <PriceHistoryChart priceHistory={priceHistory} pricing={pricing}/>
          </div>
        )}

        {/* ═══ RATINGS ═══ */}
        {tab==="ratings"&&(
          <div style={{display:"flex",flexDirection:"column",gap:20}}>

            {/* Header */}
            <div style={{background:C.navy,borderRadius:16,padding:"18px 24px",
              display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <div>
                <div style={{fontSize:14,fontWeight:700,color:C.white,fontFamily:FF1,marginBottom:4}}>
                  Dynamic Rating Surveillance
                </div>
                <div style={{fontSize:12,color:"#F5C566"}}>
                  Ratings update in real time as pool performance changes. Each tranche rated independently based on its CE buffer, OC ratio, utilisation, and trigger state.
                </div>
              </div>
              <div style={{textAlign:"right",flexShrink:0,marginLeft:24}}>
                <div style={{fontSize:9,color:"#94897A",fontFamily:FF2,marginBottom:4}}>SIM DAY</div>
                <div style={{fontSize:22,fontWeight:700,color:tick>0?C.blue300:C.faint,fontFamily:FF2}}>D+{tick}</div>
              </div>
            </div>

            {/* Loading fallback — only if ratings not yet computed */}
            {(!ratings||!pool)&&(
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,
                padding:56,textAlign:"center"}}>
                <div style={{fontSize:36,marginBottom:16}}>▴</div>
                <div style={{fontSize:16,fontWeight:700,color:C.ink,fontFamily:FF1,marginBottom:8}}>
                  Preparing ratings…
                </div>
                <div style={{fontSize:13,color:C.faint,maxWidth:380,margin:"0 auto",lineHeight:1.6}}>
                  Issued (T+0) ratings load automatically. Press <strong>▶ Run</strong> or <strong>+1d</strong> to watch them evolve each simulated day.
                </div>
              </div>
            )}

            {/* Ratings — shown from T+0 (issued) onward */}
            {ratings&&pool&&(
              <>
                {/* Rating cards */}
                <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:16}}>
                  {ratings.map((r)=>{
                    const notches=r.notchesChanged||0;
                    const isDown=notches<0;
                    const isUp=notches>0;
                    const rc=r.color||C.muted;
                    return(
                      <div key={r.tranche.name} style={{background:C.card,border:`1.5px solid ${rc}`,
                        borderRadius:16,overflow:"hidden",boxShadow:`0 0 16px ${rc}22`}}>
                        {/* Header */}
                        <div style={{background:C.navy,padding:"14px 20px",display:"flex",
                          justifyContent:"space-between",alignItems:"center"}}>
                          <div>
                            <div style={{fontSize:15,fontWeight:700,color:C.white,
                              fontFamily:FF1}}>{r.tranche.name}</div>
                            <div style={{fontSize:10,color:"#F5C566",marginTop:2}}>{fmt$(r.tranche.balance)}</div>
                          </div>
                          {isDown&&(
                            <div style={{background:"rgba(244,63,94,0.18)",border:`1px solid ${C.red}`,
                              borderRadius:8,padding:"3px 10px",fontSize:10,fontWeight:700,
                              color:C.red,fontFamily:FF2}}>
                              ▼ {Math.abs(notches)} notch{Math.abs(notches)>1?"es":""}
                            </div>
                          )}
                        </div>
                        {/* Big rating */}
                        <div style={{padding:"28px 20px 16px",textAlign:"center"}}>
                          <div style={{fontSize:64,fontWeight:700,color:rc,
                            fontFamily:FF1,lineHeight:1,
                            textShadow:isDown?`0 0 24px ${C.red}55`:"none",
                            transition:"color 0.5s ease"}}>
                            {r.currentRating}
                          </div>
                          {isDown&&(
                            <div style={{fontSize:11,color:C.red,fontWeight:700,marginTop:8,
                              fontFamily:FF2}}>
                              ▼ from {r.issueRating} at issuance
                            </div>
                          )}
                          {!isDown&&!isUp&&(
                            <div style={{fontSize:10,color:C.faint,marginTop:8,
                              fontFamily:FF2}}>{tick===0?"● At issuance":"Affirmed"}</div>
                          )}
                          <div style={{marginTop:14,display:"inline-block",
                            background:r.trendColor+"22",border:`1px solid ${r.trendColor}`,
                            borderRadius:20,padding:"4px 14px",fontSize:10,fontWeight:700,
                            color:r.trendColor,fontFamily:FF2}}>
                            {r.trend==="STABLE"?"● STABLE":r.trend==="WATCH"?"⚠ ON WATCH":"▼ NEGATIVE OUTLOOK"}
                          </div>
                        </div>
                        {/* Agency view */}
                        <div style={{padding:"12px 20px",borderTop:`1px solid ${C.bg}`}}>
                          <div style={{fontSize:9,color:C.faint,letterSpacing:"0.1em",textTransform:"uppercase",
                            fontFamily:FF2,marginBottom:8}}>Agency View</div>
                          {[{agency:"Moody's",rating:r.moodys},{agency:"S&P",rating:r.sandp},{agency:"Fitch",rating:r.fitch}].map(({agency,rating})=>{
                            const rs=["D","CCC","B","BB","BBB","A","AA","AAA"];
                            const rCol={AAA:C.green,AA:C.green,A:C.blue500,BBB:C.amber,BB:C.amber,B:C.red,CCC:C.redDeep,D:C.redDeep}[rating]||C.muted;
                            const ii=rs.indexOf(r.issueRating),ci=rs.indexOf(rating);
                            const dn=ci>=0&&ii>=0&&ci<ii;
                            return(
                              <div key={agency} style={{display:"flex",justifyContent:"space-between",
                                alignItems:"center",padding:"5px 0",borderBottom:`1px solid ${C.bg}`}}>
                                <span style={{fontSize:11,color:C.muted}}>{agency}</span>
                                <div style={{display:"flex",alignItems:"center",gap:6}}>
                                  {dn&&<span style={{fontSize:9,color:C.red}}>▼</span>}
                                  <span style={{fontSize:14,fontWeight:700,color:rCol,
                                    fontFamily:FF2}}>{rating||"—"}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        {/* Health bar */}
                        <div style={{padding:"10px 20px 16px"}}>
                          <div style={{display:"flex",justifyContent:"space-between",marginBottom:4}}>
                            <div style={{fontSize:9,color:C.faint}}>Tranche health</div>
                            <div style={{fontSize:10,color:rc,fontWeight:700,fontFamily:FF2}}>{r.poolScore}/100</div>
                          </div>
                          <div style={{height:5,background:C.bg,borderRadius:3,overflow:"hidden"}}>
                            <div style={{height:"100%",width:`${r.poolScore}%`,background:rc,borderRadius:3,transition:"width .5s ease"}}/>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Rating history chart */}
                <RatingHistoryChart ratingHistory={ratingHistory} ratings={ratings}/>

                {/* Rating scale */}
                <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:12,padding:18}}>
                  <div style={{fontSize:11,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",fontFamily:FF1,marginBottom:12}}>Rating Scale Reference</div>
                  <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                    {[{r:"AAA",desc:"Highest quality",col:C.green},{r:"AA",desc:"Very high quality",col:C.green},{r:"A",desc:"High quality",col:C.blue500},{r:"BBB",desc:"Good quality",col:C.amber},{r:"BB",desc:"Speculative",col:C.amber},{r:"B",desc:"Highly speculative",col:C.red},{r:"CCC",desc:"Substantial risk",col:C.redDeep}].map(({r,desc,col})=>(
                      <div key={r} style={{background:col+"15",border:`1px solid ${col}44`,borderRadius:8,padding:"8px 14px",textAlign:"center"}}>
                        <div style={{fontSize:16,fontWeight:700,color:col,fontFamily:FF1}}>{r}</div>
                        <div style={{fontSize:9,color:C.faint,marginTop:2}}>{desc}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ═══ COVENANTS & DEAL ═══ */}
        {tab==="covenants"&&(
          <div style={{display:"grid",gridTemplateColumns:"380px 1fr",gap:20}}>
            {/* Left: deal specification + New Deal launcher */}
            <div style={{display:"flex",flexDirection:"column",gap:14}}>
              <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:22}}>
                <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
                  fontFamily:FF1,marginBottom:4}}>Deal Specification</div>
                <div style={{fontSize:18,fontWeight:700,color:C.white,fontFamily:FF1,marginBottom:16}}>{deal.name}</div>
                {[
                  {label:"Deal Size (Notes)",value:fmt$(deal.notesOutstanding)},
                  {label:"Collateral Pool",  value:fmt$(deal.totalPool)},
                  {label:"Closing Date",     value:deal.closingDate},
                  {label:"Maturity Date",    value:deal.maturityDate},
                  {label:"Term",             value:deal.term},
                  {label:"Benchmark (SOFR)", value:`${(deal.sofr*100).toFixed(2)}%`},
                ].map(({label,value})=>(
                  <div key={label} style={{display:"flex",justifyContent:"space-between",alignItems:"center",
                    padding:"8px 0",borderBottom:`1px solid ${C.border}`}}>
                    <span style={{fontSize:11,color:C.muted,fontFamily:FF2}}>{label}</span>
                    <span style={{fontSize:13,fontWeight:700,color:C.ink,fontFamily:FF2}}>{value}</span>
                  </div>
                ))}
                <button onClick={()=>{setShowNewDeal(true);setAiResult(null);setFileInfo(null);}}
                  style={{marginTop:18,width:"100%",
                    background:"linear-gradient(135deg,#FB923C,#EA7317)",
                    border:"none",borderRadius:10,padding:"12px",fontSize:13,fontWeight:700,
                    color:C.white,cursor:"pointer",fontFamily:FF1,
                    boxShadow:"0 0 16px #FB923C44"}}>
                  + New Deal — Import from Document
                </button>
                <div style={{fontSize:10,color:C.faint,marginTop:8,textAlign:"center",lineHeight:1.45}}>
                  Paste a term sheet or indenture; AI extracts the size, dates and covenants, then drops the deal into the live simulation.
                </div>
              </div>
            </div>

            {/* Right: manual covenant override */}
            <div style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:16,padding:22}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:16}}>
                <div style={{fontSize:12,fontWeight:700,color:C.muted,letterSpacing:"0.1em",textTransform:"uppercase",
                  fontFamily:FF1}}>Covenant Tests · Manual Override</div>
                <div style={{fontSize:10,color:C.faint}}>
                  {Object.keys(covenantOverrides).length>0&&(
                    <span style={{color:C.amber,fontWeight:600,fontFamily:FF2}}>
                      {Object.keys(covenantOverrides).length} manual override{Object.keys(covenantOverrides).length>1?"s":""}
                    </span>
                  )}
                </div>
              </div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"4px 14px"}}>
                {[
                  {key:"ocThreshold",      label:"OC Test Floor",          unit:"x",  step:0.01},
                  {key:"icThreshold",      label:"IC Test Floor",          unit:"x",  step:0.05},
                  {key:"utilisationFloor", label:"Utilisation Floor",      unit:"%",  step:1},
                  {key:"utilisationTrigger",label:"Cash Trap Trigger",     unit:"%",  step:1},
                  {key:"utilisationTriggerDays",label:"Trigger Lookback",  unit:"d",  step:1},
                  {key:"maxSingleObligorPct",label:"Max Single Obligor",   unit:"×100%",step:0.01},
                  {key:"maxSingleClusterPct",label:"Max Single Cluster",   unit:"×100%",step:0.01},
                  {key:"offlineTriggerPct",label:"Offline Trigger",        unit:"×100%",step:0.01},
                  {key:"seniorFees",       label:"Senior Fees (monthly)",  unit:"$",  step:10000},
                ].map(({key,label,unit,step})=>{
                  const isOverride=covenantOverrides[key]!==undefined;
                  const val=covenants[key];
                  return(
                    <div key={key} style={{display:"flex",justifyContent:"space-between",alignItems:"center",
                      padding:"9px 12px",borderRadius:8,marginBottom:4,
                      background:isOverride?C.amberBg:C.bg,
                      border:`1px solid ${isOverride?C.amber:C.border}`}}>
                      <div>
                        <div style={{fontSize:11,fontWeight:600,color:C.ink}}>{label}</div>
                        {isOverride&&<div style={{fontSize:9,color:C.amber,fontFamily:FF2}}>OVERRIDE</div>}
                      </div>
                      <div style={{display:"flex",alignItems:"center",gap:6}}>
                        <input type="number" step={step}
                          value={unit==="×100%"?(val*100).toFixed(0):unit==="$"?val:val}
                          onChange={e=>{
                            const raw=parseFloat(e.target.value);
                            if(!isNaN(raw)){
                              const actual=unit==="×100%"?raw/100:raw;
                              updateCovenant(key,actual);
                            }
                          }}
                          style={{width:74,padding:"4px 8px",border:`1px solid ${isOverride?C.amber:C.border}`,
                            borderRadius:6,fontSize:12,fontFamily:FF2,fontWeight:700,
                            background:isOverride?C.amberBg:"#100F12",color:isOverride?C.amber:C.ink,
                            textAlign:"right",outline:"none"}}/>
                        <span style={{fontSize:10,color:C.faint,width:24}}>{unit==="×100%"?"%":unit}</span>
                        {isOverride&&(
                          <button onClick={()=>{
                            const def=(deal.covenants||DEAL_DEFAULT.covenants)[key];
                            setCovenants(cv=>({...cv,[key]:def}));
                            setCovenantOverrides(o=>{const n={...o};delete n[key];return n;});
                          }} style={{background:"none",border:"none",color:C.faint,cursor:"pointer",fontSize:11,padding:"2px 4px"}}>✕</button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <button onClick={()=>{setCovenants(deal.covenants||DEAL_DEFAULT.covenants);setCovenantOverrides({});}}
                style={{marginTop:12,width:"100%",background:C.bg,border:`1px solid ${C.border}`,
                  borderRadius:8,padding:"8px",fontSize:11,color:C.muted,cursor:"pointer",fontFamily:FF1}}>
                ↺ Reset all to deal defaults
              </button>
            </div>
          </div>
        )}

      </main>

      {/* ═══ NEW DEAL MODAL ═══ */}
      {showNewDeal&&(()=>{
        const SPEC=DEAL_SPEC_FIELDS;
        const has=k=>aiResult&&aiResult[k]!=null&&aiResult[k]!=="";
        const valid=aiResult&&!aiResult.error;
        const grp=g=>SPEC.filter(s=>s.grp===g&&has(s.key));
        return(
        <div onClick={()=>setShowNewDeal(false)}
          style={{position:"fixed",inset:0,background:"rgba(4,4,6,0.74)",backdropFilter:"blur(4px)",
            zIndex:100,display:"flex",alignItems:"center",justifyContent:"center",padding:24,
            animation:"fadeIn .2s ease"}}>
          <div onClick={e=>e.stopPropagation()}
            style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:20,
              width:"min(820px,100%)",maxHeight:"90vh",overflowY:"auto",
              boxShadow:"0 24px 80px rgba(0,0,0,0.6)",animation:"slideDown .25s ease"}}>
            {/* modal header */}
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",
              padding:"22px 26px 16px",borderBottom:`1px solid ${C.border}`,position:"sticky",top:0,
              background:C.card,zIndex:1}}>
              <div>
                <div style={{fontSize:18,fontWeight:700,color:C.white,fontFamily:FF1}}>New Deal</div>
                <div style={{fontSize:12,color:C.faint,marginTop:3}}>
                  Import a deal from a term sheet, offering memo or indenture — AI extracts size, dates &amp; covenants.
                </div>
              </div>
              <button onClick={()=>setShowNewDeal(false)}
                style={{background:C.bg,border:`1px solid ${C.border}`,color:C.muted,borderRadius:8,
                  width:30,height:30,cursor:"pointer",fontSize:15,lineHeight:1,flexShrink:0}}>✕</button>
            </div>

            <div style={{padding:"20px 26px 26px",display:"grid",gridTemplateColumns:"1fr 1fr",gap:20}}>
              {/* left: paste + extract */}
              <div>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:8}}>
                  <div style={{fontSize:11,fontWeight:700,color:C.muted,letterSpacing:"0.08em",
                    fontFamily:FF2}}>DEAL DOCUMENT</div>
                  <button onClick={()=>fileInputRef.current&&fileInputRef.current.click()}
                    style={{background:"none",border:"none",color:C.amber,cursor:"pointer",
                      fontSize:11,fontWeight:700,fontFamily:FF2,padding:0}}>
                    ⤓ Browse files
                  </button>
                </div>
                <input ref={fileInputRef} type="file" accept=".pdf,.docx,.txt,.md,.csv,.json,.rtf,text/*,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  style={{display:"none"}}
                  onChange={e=>{const f=e.target.files&&e.target.files[0]; if(f)ingestFile(f); e.target.value="";}}/>
                <div onDragOver={e=>{e.preventDefault();setDragOver(true);}}
                  onDragLeave={e=>{e.preventDefault();setDragOver(false);}}
                  onDrop={onDrop}
                  style={{position:"relative",borderRadius:10,
                    outline:dragOver?`2px dashed ${C.amber}`:"none",outlineOffset:2,transition:"outline .15s"}}>
                  <textarea
                    value={contractText}
                    onChange={e=>{setContractText(e.target.value);if(fileInfo)setFileInfo(null);}}
                    placeholder={"Drag & drop a PDF, Word (.docx) or text file here, click “Browse files”, or paste the deal document…\n\nExample:\n\"GPUABS 2026-2, $300,000,000 of rated notes, closing 2026-06-01, final maturity 2031-06-01. The OC Test requires the Overcollateralisation Ratio to be at least 1.35x; the IC Test floor is 1.55x. No single Obligor may represent more than 25% of pool revenue…\""}
                    style={{width:"100%",minHeight:240,padding:14,border:`1px solid ${dragOver?C.amber:C.border}`,
                      borderRadius:10,fontSize:12,fontFamily:FF3,lineHeight:1.6,
                      background:"#100F12",color:C.ink,outline:"none",display:"block"}}/>
                  {dragOver&&(
                    <div style={{position:"absolute",inset:0,borderRadius:10,
                      background:"rgba(251,146,60,0.10)",display:"flex",alignItems:"center",
                      justifyContent:"center",pointerEvents:"none",fontFamily:FF1,fontWeight:700,
                      color:C.amber,fontSize:14}}>
                      Drop document to load
                    </div>
                  )}
                </div>
                {fileInfo&&(
                  <div style={{marginTop:8,fontSize:11,fontFamily:FF2,
                    color:fileInfo.error?C.red:C.green,display:"flex",alignItems:"center",gap:6}}>
                    <span>{fileInfo.error?"⚠":"✓"}</span>
                    <span style={{color:C.muted}}>{fileInfo.name}</span>
                    <span>— {fileInfo.error||fileInfo.status}</span>
                  </div>
                )}
                <button onClick={analyseContract} disabled={aiAnalysing||!contractText.trim()}
                  style={{marginTop:12,width:"100%",
                    background:aiAnalysing||!contractText.trim()?"#2C2823":"linear-gradient(135deg,#FB923C,#EA7317)",
                    border:"none",borderRadius:10,padding:"11px",fontSize:13,fontWeight:700,
                    color:C.white,cursor:aiAnalysing||!contractText.trim()?"not-allowed":"pointer",
                    fontFamily:FF1,boxShadow:aiAnalysing||!contractText.trim()?"none":"0 0 16px #FB923C44"}}>
                  {aiAnalysing?(
                    <span style={{display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
                      <span style={{display:"inline-block",width:14,height:14,border:"2px solid #fff",
                        borderTop:"2px solid transparent",borderRadius:"50%",animation:"spin 1s linear infinite"}}/>
                      {aiProgress||"Reading document…"}
                    </span>
                  ):"Extract Deal Specifics"}
                </button>
                <div style={{fontSize:10,fontWeight:700,color:C.faint,letterSpacing:"0.06em",
                  fontFamily:FF2,margin:"16px 0 8px"}}>EXAMPLE DEALS TO TRY</div>
                {[
                  {label:"Conservative deal",text:`GPUABS 2026-1, $260,000,000 of rated notes. Closing date 2026-02-15, final legal maturity 2031-02-15. Benchmark rate SOFR at 5.10%. The OC Test requires the Overcollateralisation Ratio to be at least 1.40x. The IC Test floor is 1.60x. Weighted average utilisation shall not fall below 60%. If utilisation of any cluster falls below 50% for 3 or more consecutive days, a Cash Trap Event shall be declared. No single Obligor may represent more than 25% of aggregate pool revenue. The offline trigger is 10% of cluster GPU capacity. Senior administration fees are $180,000 per month.`},
                  {label:"Loose / sponsor-friendly",text:`Project Halo, $340,000,000 notes outstanding, $360,000,000 collateral pool. Closing 2026-05-01, maturity 2032-05-01. The OC Test minimum is 1.20x. Interest coverage floor is 1.30x. Utilisation trigger activates below 35% sustained for 10 days. Maximum single obligor concentration is 40%. Senior administration fees are $150,000 per month.`},
                ].map(({label,text})=>(
                  <div key={label} style={{marginBottom:10}}>
                    <button onClick={()=>{setContractText(text);setFileInfo(null);}}
                      style={{width:"100%",background:"#211D17",border:`1px solid #2C2823`,borderRadius:8,
                        padding:"8px 12px",fontSize:11,color:"#F5C566",cursor:"pointer",textAlign:"left",
                        fontFamily:FF3,lineHeight:1.4}}>
                      <span style={{fontWeight:700}}>{label}: </span>{text.slice(0,64)}…
                    </button>
                  </div>
                ))}
              </div>

              {/* right: extracted preview */}
              <div>
                <div style={{fontSize:11,fontWeight:700,color:C.muted,letterSpacing:"0.08em",
                  fontFamily:FF2,marginBottom:8}}>EXTRACTED SPECIFICATION</div>
                {!aiResult&&(
                  <div style={{border:`1px dashed ${C.border}`,borderRadius:12,padding:"40px 18px",
                    textAlign:"center",color:C.faint,fontSize:12,lineHeight:1.6}}>
                    Paste a document and run <span style={{color:C.amber,fontWeight:700}}>Extract Deal Specifics</span>.<br/>
                    The deal terms and covenants will appear here for review before you load them.
                  </div>
                )}
                {aiResult&&aiResult.error&&(
                  <div style={{background:C.redBg,border:`1px solid ${C.red}`,borderRadius:12,padding:16,
                    fontSize:12,color:C.red,fontFamily:FF2}}>⚠ {aiResult.summary}</div>
                )}
                {valid&&(
                  <div style={{animation:"slideDown .3s ease"}}>
                    {aiResult.summary&&(
                      <div style={{fontSize:12,color:C.ink,marginBottom:14,lineHeight:1.5,
                        background:C.bg,border:`1px solid ${C.border}`,borderRadius:10,padding:"10px 12px"}}>
                        {aiResult.summary}
                      </div>
                    )}
                    {[["deal","DEAL TERMS"]].map(([g,gl])=>grp(g).length>0&&(
                      <div key={g} style={{marginBottom:14}}>
                        <div style={{fontSize:9,fontWeight:700,color:C.amber,letterSpacing:"0.1em",
                          fontFamily:FF2,marginBottom:6}}>{gl}</div>
                        {grp(g).map(s=>(
                          <div key={s.key} style={{display:"flex",justifyContent:"space-between",
                            fontSize:12,padding:"6px 0",borderBottom:`1px solid ${C.border}`}}>
                            <span style={{color:C.muted,fontFamily:FF2}}>{s.label}</span>
                            <span style={{fontWeight:700,color:C.ink,fontFamily:FF2}}>{s.fmt(aiResult[s.key])}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                    {(()=>{
                      const caps=buildCapitalStructure(aiResult);
                      return caps.length>0&&(
                      <div style={{marginBottom:14}}>
                        <div style={{fontSize:9,fontWeight:700,color:C.amber,letterSpacing:"0.1em",
                          fontFamily:FF2,marginBottom:6}}>CAPITAL STRUCTURE ({caps.length})</div>
                        {caps.map((tr,i)=>(
                          <div key={i} style={{display:"flex",justifyContent:"space-between",gap:8,
                            fontSize:12,padding:"6px 0",borderBottom:`1px solid ${C.border}`}}>
                            <span style={{color:C.ink,fontFamily:FF2,fontWeight:600}}>
                              {tr.nm}
                              {tr.rating?<span style={{color:C.faint,fontWeight:400}}> · {tr.rating}</span>:null}
                            </span>
                            <span style={{color:C.muted,fontFamily:FF2,textAlign:"right",flexShrink:0}}>{tr.val}</span>
                          </div>
                        ))}
                      </div>
                      );
                    })()}
                    {[["cov","COVENANTS"]].map(([g,gl])=>grp(g).length>0&&(
                      <div key={g} style={{marginBottom:14}}>
                        <div style={{fontSize:9,fontWeight:700,color:C.amber,letterSpacing:"0.1em",
                          fontFamily:FF2,marginBottom:6}}>{gl}</div>
                        {grp(g).map(s=>(
                          <div key={s.key} style={{display:"flex",justifyContent:"space-between",
                            fontSize:12,padding:"6px 0",borderBottom:`1px solid ${C.border}`}}>
                            <span style={{color:C.muted,fontFamily:FF2}}>{s.label}</span>
                            <span style={{fontWeight:700,color:C.ink,fontFamily:FF2}}>{s.fmt(aiResult[s.key])}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                    <button onClick={()=>setConfirmDeal(true)}
                      style={{marginTop:6,width:"100%",
                        background:"linear-gradient(135deg,#34D399,#10B981)",
                        border:"none",borderRadius:10,padding:"12px",fontSize:13,fontWeight:700,
                        color:"#06231A",cursor:"pointer",fontFamily:FF1,
                        boxShadow:"0 0 16px #34D39944"}}>
                      Review &amp; Confirm Deal →
                    </button>
                    <div style={{fontSize:10,color:C.faint,marginTop:8,textAlign:"center"}}>
                      You&apos;ll review the full specification before it goes live.
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* ═══ CONFIRM DEAL MODAL ═══ */}
      {confirmDeal&&aiResult&&!aiResult.error&&(()=>{
        const has=k=>aiResult[k]!=null&&aiResult[k]!=="";
        const fields=DEAL_SPEC_FIELDS.filter(s=>has(s.key));
        const grp=g=>fields.filter(s=>s.grp===g);
        const row=(s)=>{
          const cur=currentDealValue(s.key,deal,covenants);
          const nv=aiResult[s.key];
          const curStr=cur==null||cur===""?"—":s.fmt(cur);
          const newStr=s.fmt(nv);
          const changed=curStr!==newStr;
          return(
            <div key={s.key} style={{display:"grid",gridTemplateColumns:"1.3fr 1fr 1fr",gap:8,
              alignItems:"center",padding:"7px 0",borderBottom:`1px solid ${C.border}`}}>
              <span style={{fontSize:12,color:C.muted,fontFamily:FF2}}>{s.label}</span>
              <span style={{fontSize:12,color:C.faint,fontFamily:FF2,textAlign:"right",
                textDecoration:changed?"line-through":"none",opacity:changed?0.7:1}}>{curStr}</span>
              <span style={{fontSize:12,fontWeight:700,fontFamily:FF2,textAlign:"right",
                color:changed?C.amber:C.ink}}>{newStr}</span>
            </div>
          );
        };
        return(
        <div onClick={()=>setConfirmDeal(false)}
          style={{position:"fixed",inset:0,background:"rgba(4,4,6,0.82)",backdropFilter:"blur(5px)",
            zIndex:120,display:"flex",alignItems:"center",justifyContent:"center",padding:24,
            animation:"fadeIn .2s ease"}}>
          <div onClick={e=>e.stopPropagation()}
            style={{background:C.card,border:`1px solid ${C.border}`,borderRadius:20,
              width:"min(560px,100%)",maxHeight:"90vh",overflowY:"auto",
              boxShadow:"0 24px 80px rgba(0,0,0,0.7)",animation:"slideDown .25s ease"}}>
            <div style={{padding:"22px 26px 14px",borderBottom:`1px solid ${C.border}`}}>
              <div style={{fontSize:11,fontWeight:700,color:C.amber,letterSpacing:"0.1em",
                fontFamily:FF2,marginBottom:6}}>CONFIRM NEW DEAL</div>
              <div style={{fontSize:20,fontWeight:700,color:C.white,fontFamily:FF1}}>
                {aiResult.dealName||deal.name}
              </div>
              {aiResult.summary&&(
                <div style={{fontSize:12,color:C.faint,marginTop:6,lineHeight:1.5}}>{aiResult.summary}</div>
              )}
            </div>
            <div style={{padding:"16px 26px 4px"}}>
              <div style={{display:"grid",gridTemplateColumns:"1.3fr 1fr 1fr",gap:8,
                paddingBottom:6,borderBottom:`1px solid ${C.border}`}}>
                <span style={{fontSize:9,fontWeight:700,color:C.faint,letterSpacing:"0.08em",fontFamily:FF2}}>FIELD</span>
                <span style={{fontSize:9,fontWeight:700,color:C.faint,letterSpacing:"0.08em",fontFamily:FF2,textAlign:"right"}}>CURRENT</span>
                <span style={{fontSize:9,fontWeight:700,color:C.amber,letterSpacing:"0.08em",fontFamily:FF2,textAlign:"right"}}>NEW</span>
              </div>
              {[["deal","DEAL TERMS"]].map(([g,gl])=>grp(g).length>0&&(
                <div key={g}>
                  <div style={{fontSize:9,fontWeight:700,color:C.muted,letterSpacing:"0.1em",
                    fontFamily:FF2,margin:"14px 0 2px"}}>{gl}</div>
                  {grp(g).map(row)}
                </div>
              ))}
              {(()=>{
                const caps=buildCapitalStructure(aiResult);
                return caps.length>0&&(
                <div>
                  <div style={{fontSize:9,fontWeight:700,color:C.muted,letterSpacing:"0.1em",
                    fontFamily:FF2,margin:"14px 0 2px"}}>CAPITAL STRUCTURE ({caps.length})</div>
                  {caps.map((tr,i)=>(
                    <div key={i} style={{display:"flex",justifyContent:"space-between",gap:8,
                      fontSize:12,padding:"7px 0",borderBottom:`1px solid ${C.border}`}}>
                      <span style={{color:C.ink,fontFamily:FF2,fontWeight:600}}>
                        {tr.nm}
                        {tr.rating?<span style={{color:C.faint,fontWeight:400}}> · {tr.rating}</span>:null}
                      </span>
                      <span style={{color:C.muted,fontFamily:FF2,textAlign:"right",flexShrink:0}}>{tr.val}</span>
                    </div>
                  ))}
                </div>
                );
              })()}
              {[["cov","COVENANTS"]].map(([g,gl])=>grp(g).length>0&&(
                <div key={g}>
                  <div style={{fontSize:9,fontWeight:700,color:C.muted,letterSpacing:"0.1em",
                    fontFamily:FF2,margin:"14px 0 2px"}}>{gl}</div>
                  {grp(g).map(row)}
                </div>
              ))}
              <div style={{fontSize:11,color:C.faint,margin:"14px 0 4px",lineHeight:1.5,
                display:"flex",gap:8,alignItems:"flex-start"}}>
                <span style={{color:C.amber}}>⚠</span>
                <span>Confirming replaces the current deal ({deal.name}) and restarts the simulation at D+0. Fields not detected keep their current value.</span>
              </div>
            </div>
            <div style={{display:"flex",gap:10,padding:"8px 26px 22px"}}>
              <button onClick={()=>setConfirmDeal(false)}
                style={{flex:"0 0 auto",background:C.bg,border:`1px solid ${C.border}`,
                  borderRadius:10,padding:"12px 20px",fontSize:13,fontWeight:700,
                  color:C.muted,cursor:"pointer",fontFamily:FF1}}>
                ← Back
              </button>
              <button onClick={loadExtractedDeal}
                style={{flex:1,background:"linear-gradient(135deg,#34D399,#10B981)",
                  border:"none",borderRadius:10,padding:"12px",fontSize:13,fontWeight:700,
                  color:"#06231A",cursor:"pointer",fontFamily:FF1,boxShadow:"0 0 16px #34D39944"}}>
                ✓ Confirm &amp; Load Deal
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      <footer style={{borderTop:`1px solid ${C.border}`,padding:"12px 28px",display:"flex",
        justifyContent:"space-between",background:C.card,marginTop:32}}>
        <div style={{fontSize:10,color:C.faint,fontFamily:FF2}}>GREYHOUND · {deal.name}</div>
        <div style={{fontSize:10,color:C.faint,fontFamily:FF2}}>
          D+{tick} · {pool?`${pool.eligibleCount}/${pool.totalCount} clusters eligible`:"-"}
        </div>
      </footer>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<Greyhound />);
