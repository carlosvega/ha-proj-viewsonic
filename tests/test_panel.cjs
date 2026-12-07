/* Lightweight regression tests for panel scheduling; no HA/browser dependency. */
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");

function fixture(){
  let Panel, now=1000, timers=[];
  const context={
    HTMLElement:class {},
    customElements:{get:()=>undefined,define:(_,ctor)=>{Panel=ctor;}},
    Date:class extends Date {static now(){return now;}},
    setTimeout:(fn,delay)=>{timers.push({fn,at:now+delay});return timers.length;},
  };
  vm.runInNewContext(fs.readFileSync("custom_components/viewsonic_projector/panel.js","utf8"),context);
  const player={entity_id:"media_player.projector",config_entry_id:"p"};
  const brightness={entity_id:"sensor.brightness",config_entry_id:"p"};
  const remote={entity_id:"button.remote_up",config_entry_id:"p"};
  const panel=Object.create(Panel.prototype);
  let renders=0;
  Object.assign(panel,{
    entries:[player,brightness,remote],selected:player.entity_id,_loaded:true,
    _hass:{states:{
      [player.entity_id]:{state:"on",attributes:{volume_level:0.5}},
      [brightness.entity_id]:{state:"50",attributes:{}},
      [remote.entity_id]:{state:"2026-01-01",attributes:{}},
    }},
    shadowRoot:{querySelector:()=>null,activeElement:null},
    isConnected:true,renderTimer:null,refreshPending:false,
    interactionUntil:0,_pointerActive:false,showAnalytics:false,
    render:()=>{renders++;},
  });
  panel._signature=panel.visibleSignature();
  function tick(ms){
    now+=ms;
    const ready=timers.filter(t=>t.at<=now);
    timers=timers.filter(t=>t.at>now);
    for(const t of ready)t.fn();
  }
  return {panel,tick,renders:()=>renders,now:()=>now,brightness,remote};
}

test("unrelated state updates and timestamp-only changes do not redraw",()=>{
  const {panel,tick,renders,remote}=fixture();
  panel.hass={states:{...panel._hass.states,
    "sensor.unrelated":{state:"1",attributes:{}},
    [remote.entity_id]:{state:"2026-02-01",attributes:{}},
    "sensor.brightness":{state:"50",attributes:{},last_updated:"new"},
  }};
  tick(1000);
  assert.equal(renders(),0);
  panel.hass={states:{...panel._hass.states,"sensor.brightness":{state:"51",attributes:{}}}};
  tick(150);
  assert.equal(renders(),1);
});

test("touch gesture defers redraw until after pointer release and click grace",()=>{
  const {panel,tick,renders,now}=fixture();
  panel._pointerActive=true;
  panel.requestRender();
  tick(1000);
  assert.equal(renders(),0);
  assert.equal(panel.refreshPending,true);
  panel._pointerActive=false;
  panel.interactionUntil=now()+350;
  panel.scheduleRender();
  tick(349);
  assert.equal(renders(),0);
  tick(1);
  assert.equal(renders(),1);
});

test("focused controls preserve pending redraw until focus leaves",()=>{
  const {panel,tick,renders}=fixture();
  panel.shadowRoot.activeElement={matches:()=>true};
  panel.requestRender();
  tick(150);
  assert.equal(renders(),0);
  assert.equal(panel.refreshPending,true);
  panel.shadowRoot.activeElement=null;
  panel.scheduleRender();
  tick(150);
  assert.equal(renders(),1);
});

test("live state updates do not rebuild analytics charts",()=>{
  const {panel,tick,renders}=fixture();
  panel.showAnalytics=true;
  panel.hass={states:{...panel._hass.states,"sensor.brightness":{state:"51",attributes:{}}}};
  tick(1000);
  assert.equal(renders(),0);
});
