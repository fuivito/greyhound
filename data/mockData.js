const RS_A=[0.30,0.26,0.32,0.24,0.28,0.28];
const RS_B=[0.28,0.30,0.22,0.28,0.26,0.28];
const RS_C=[0.24,0.24,0.26,0.28,0.24,0.24];
const RS_D=[0.18,0.20,0.20,0.20,0.22,0.20];

const DEALS={
  gpu:{
    id:"gpu",
    meta:{
      name:"GPUABS 2025-1",assetType:"Data Center / GPU Compute ABS",totalPool:240_000_000,notesOutstanding:228_000_000,
      closingDate:"2025-03-15",maturityDate:"2030-03-15",term:"5.0yr",sofr:0.053,
      marketPrice:2.49,valuePerUnit:145_000,
      tranches:[
        {name:"Class A",rating:"AAA",balance:168_000_000,advanceRate:0.70,spread:180,wal:4.5,ceBuffer:0.30},
        {name:"Class B",rating:"A",  balance: 36_000_000,advanceRate:0.15,spread:350,wal:3.8,ceBuffer:0.15},
        {name:"Class C",rating:"BBB",balance: 24_000_000,advanceRate:0.10,spread:550,wal:3.2,ceBuffer:0.10},
        {name:"Equity", rating:"NR", balance: 12_000_000,advanceRate:0.05,spread:null,wal:null,ceBuffer:0.05},
      ],
      covenants:{
        ocThreshold:1.30,icThreshold:1.50,dscrThreshold:1.08,utilisationFloor:55.0,
        utilisationTrigger:45.0,utilisationTriggerDays:5,
        maxSingleObligorPct:0.30,maxSingleClusterPct:0.25,
        minUptime:99.0,offlineTriggerPct:0.15,
        revDeclineTrigger:0.20,seniorFees:200_000,
      },
    },
    terms:{
      facility:"Cluster",facilityPlural:"Clusters",unit:"GPU",unitPlural:"GPUs",
      util:"Utilisation",utilShort:"Util",rev:"Rev / GPU-Hr",revUnit:"/hr",value:"GPU Value",
      spot:"Spot Price",spotSub:"H100 SXM5",spotUnit:"/hr",
      offline:"GPUs Offline",m1:"Thermal Hdroom",m2:"Power Draw",m2unit:"kW",m2mode:"power",m1mode:"headroom",
      capacityWord:"GPU capacity",mapAccent:"#FB923C",
    },
    facilities:[
      {id:"CLU-001",label:"US East 1",   gpuCount:400,region:"us-east-1",     city:"Ashburn, Virginia",    lat:39.02,lng:-77.54},
      {id:"CLU-002",label:"US West 2",   gpuCount:400,region:"us-west-2",     city:"Boardman, Oregon",     lat:45.84,lng:-119.70},
      {id:"CLU-003",label:"EU West 1",   gpuCount:400,region:"eu-west-1",     city:"Dublin, Ireland",      lat:53.41,lng:-8.24,
        script:[{tick:8,action:"regime",value:"stressed"},{tick:20,action:"regime",value:"distressed"},{tick:35,action:"offline",gpus:60}]},
      {id:"CLU-004",label:"US East 2",   gpuCount:400,region:"us-east-2",     city:"Columbus, Ohio",       lat:40.07,lng:-82.93},
      {id:"CLU-005",label:"AP Southeast",gpuCount:400,region:"ap-southeast-1",city:"Singapore",            lat:1.35, lng:103.82,
        script:[{tick:18,action:"regime",value:"stressed"},{tick:30,action:"regime",value:"distressed"},{tick:45,action:"offline",gpus:40}]},
      {id:"CLU-006",label:"US Central",  gpuCount:400,region:"us-central-1",  city:"Council Bluffs, Iowa", lat:41.26,lng:-95.86},
    ],
    obligors:[
      {id:"OBL-A",name:"HyperCloud Inc",creditRating:"AA", revShare:RS_A},
      {id:"OBL-B",name:"AI Dynamics",   creditRating:"BBB",revShare:RS_B,
        script:[{tick:24,action:"regime",value:"stressed"},{tick:44,action:"regime",value:"defaulted"}]},
      {id:"OBL-C",name:"NeuraCompute",  creditRating:"A",  revShare:RS_C},
      {id:"OBL-D",name:"Spot / Other",  creditRating:"NR", revShare:RS_D},
    ],
  },

  solar:{
    id:"solar",
    meta:{
      name:"HELIOS SOLAR 2025-1",assetType:"Utility-Scale Solar Generation ABS",totalPool:495_000_000,notesOutstanding:470_000_000,
      closingDate:"2025-06-01",maturityDate:"2033-06-01",term:"8.0yr",sofr:0.053,
      marketPrice:18.0,valuePerUnit:1_040_000,
      tranches:[
        {name:"Class A",rating:"AAA",balance:346_500_000,advanceRate:0.70,spread:165,wal:6.5,ceBuffer:0.30},
        {name:"Class B",rating:"A",  balance: 74_250_000,advanceRate:0.15,spread:320,wal:5.4,ceBuffer:0.15},
        {name:"Class C",rating:"BBB",balance: 49_500_000,advanceRate:0.10,spread:520,wal:4.6,ceBuffer:0.10},
        {name:"Equity", rating:"NR", balance: 24_750_000,advanceRate:0.05,spread:null,wal:null,ceBuffer:0.05},
      ],
      covenants:{
        ocThreshold:1.25,icThreshold:1.45,dscrThreshold:1.08,utilisationFloor:60.0,
        utilisationTrigger:48.0,utilisationTriggerDays:7,
        maxSingleObligorPct:0.35,maxSingleClusterPct:0.30,
        minUptime:98.0,offlineTriggerPct:0.18,
        revDeclineTrigger:0.25,seniorFees:240_000,
      },
    },
    terms:{
      facility:"Solar Farm",facilityPlural:"Solar Farms",unit:"MW",unitPlural:"MW",
      util:"Performance Ratio",utilShort:"PR",rev:"Rev / MWh",revUnit:"/MWh",value:"Asset Value / MW",
      spot:"Power Price",spotSub:"PPA blended",spotUnit:"/MWh",
      offline:"MW Offline",m1:"Soiling Loss",m2:"Output",m2unit:"MW",m2mode:"output",m1mode:"loss",mwPerUnit:1,
      capacityWord:"nameplate capacity",mapAccent:"#F5C566",
    },
    facilities:[
      {id:"PV-001",label:"Mojave Array",  gpuCount:120,region:"us-ca",city:"Mojave, California",   lat:35.05,lng:-118.17},
      {id:"PV-002",label:"Pecos Solar",   gpuCount:115,region:"us-tx",city:"Pecos, Texas",         lat:31.42,lng:-103.49},
      {id:"PV-003",label:"Andalucía PV",  gpuCount:110,region:"es",   city:"Seville, Spain",       lat:37.39,lng:-5.99,
        script:[{tick:10,action:"regime",value:"stressed"},{tick:24,action:"regime",value:"distressed"},{tick:40,action:"offline",gpus:22}]},
      {id:"PV-004",label:"Yuma Mesa",     gpuCount:120,region:"us-az",city:"Yuma, Arizona",        lat:32.69,lng:-114.63},
      {id:"PV-005",label:"Bhadla Park",   gpuCount:105,region:"in",   city:"Bhadla, India",        lat:27.54,lng:71.91,
        script:[{tick:20,action:"regime",value:"stressed"},{tick:34,action:"regime",value:"distressed"}]},
      {id:"PV-006",label:"Atacama Sur",   gpuCount:120,region:"cl",   city:"Atacama, Chile",       lat:-23.46,lng:-69.25},
    ],
    obligors:[
      {id:"OFF-A",name:"Pacific Grid Co",  creditRating:"AA", revShare:RS_A},
      {id:"OFF-B",name:"Iberdrola Energy", creditRating:"BBB",revShare:RS_B,
        script:[{tick:26,action:"regime",value:"stressed"},{tick:46,action:"regime",value:"defaulted"}]},
      {id:"OFF-C",name:"Amazon (PPA)",     creditRating:"AA", revShare:RS_C},
      {id:"OFF-D",name:"Merchant / Spot",  creditRating:"NR", revShare:RS_D},
    ],
  },

  wind:{
    id:"wind",
    meta:{
      name:"AEOLUS WIND 2025-1",assetType:"Onshore Wind Generation ABS",totalPool:400_000_000,notesOutstanding:380_000_000,
      closingDate:"2025-09-15",maturityDate:"2034-09-15",term:"9.0yr",sofr:0.053,
      marketPrice:45.0,valuePerUnit:2_640_000,
      tranches:[
        {name:"Class A",rating:"AAA",balance:280_000_000,advanceRate:0.70,spread:175,wal:7.2,ceBuffer:0.30},
        {name:"Class B",rating:"A",  balance: 60_000_000,advanceRate:0.15,spread:340,wal:6.0,ceBuffer:0.15},
        {name:"Class C",rating:"BBB",balance: 40_000_000,advanceRate:0.10,spread:540,wal:5.1,ceBuffer:0.10},
        {name:"Equity", rating:"NR", balance: 20_000_000,advanceRate:0.05,spread:null,wal:null,ceBuffer:0.05},
      ],
      covenants:{
        ocThreshold:1.28,icThreshold:1.45,dscrThreshold:1.08,utilisationFloor:58.0,
        utilisationTrigger:46.0,utilisationTriggerDays:7,
        maxSingleObligorPct:0.35,maxSingleClusterPct:0.30,
        minUptime:97.0,offlineTriggerPct:0.18,
        revDeclineTrigger:0.25,seniorFees:220_000,
      },
    },
    terms:{
      facility:"Wind Farm",facilityPlural:"Wind Farms",unit:"turbine",unitPlural:"turbines",
      util:"Availability",utilShort:"Avail",rev:"Rev / MWh",revUnit:"/MWh",value:"Asset Value / Turbine",
      spot:"Power Price",spotSub:"PPA blended",spotUnit:"/MWh",
      offline:"Turbines Offline",m1:"Curtailment",m2:"Output",m2unit:"MW",m2mode:"output",m1mode:"loss",mwPerUnit:3,
      capacityWord:"turbine fleet",mapAccent:"#34D6EC",
    },
    facilities:[
      {id:"WT-001",label:"North Sea A",   gpuCount:40,region:"uk", city:"Yorkshire, UK",        lat:53.90,lng:-1.50},
      {id:"WT-002",label:"Sweetwater",    gpuCount:35,region:"us-tx",city:"Sweetwater, Texas",  lat:32.47,lng:-100.41},
      {id:"WT-003",label:"Jutland Ridge", gpuCount:42,region:"dk", city:"Jutland, Denmark",     lat:56.26,lng:9.50,
        script:[{tick:9,action:"regime",value:"stressed"},{tick:22,action:"regime",value:"distressed"},{tick:38,action:"offline",gpus:8}]},
      {id:"WT-004",label:"Altamont Pass", gpuCount:38,region:"us-ca",city:"Altamont, California",lat:37.73,lng:-121.65},
      {id:"WT-005",label:"Oaxaca Mesa",   gpuCount:30,region:"mx", city:"Oaxaca, Mexico",       lat:16.50,lng:-94.90,
        script:[{tick:19,action:"regime",value:"stressed"},{tick:33,action:"regime",value:"distressed"}]},
      {id:"WT-006",label:"Gansu Corridor",gpuCount:35,region:"cn", city:"Gansu, China",         lat:40.14,lng:94.66},
    ],
    obligors:[
      {id:"OFF-A",name:"National Grid",   creditRating:"AA", revShare:RS_A},
      {id:"OFF-B",name:"Ørsted Trading",  creditRating:"BBB",revShare:RS_B,
        script:[{tick:25,action:"regime",value:"stressed"},{tick:45,action:"regime",value:"defaulted"}]},
      {id:"OFF-C",name:"Meta (PPA)",      creditRating:"AA", revShare:RS_C},
      {id:"OFF-D",name:"Merchant / Spot", creditRating:"NR", revShare:RS_D},
    ],
  },
};

// GPU deal stays the default for the many `||DEAL_DEFAULT` fallbacks
const DEAL_DEFAULT = DEALS.gpu.meta;
const OBLIGORS = DEALS.gpu.obligors;

// ── Obligor credit model ──────────────────────────────────────────────
const OBL_SCALE=["D","CCC","B","BB","BBB","A","AA","AAA"];
// secondary-market credit spread (bps) implied by an obligor's rating
const OBLIGOR_RATING_SPREAD={AAA:12,AA:28,A:60,BBB:135,BB:310,B:560,CCC:950,NR:340,D:2200};
// per-tick (≈daily) default hazard by rating — tuned so the demo tells a story
const OBLIGOR_HAZARD={AAA:0.0002,AA:0.0005,A:0.0011,BBB:0.0026,BB:0.0070,B:0.0150,CCC:0.0380,NR:0.0090,D:0};
