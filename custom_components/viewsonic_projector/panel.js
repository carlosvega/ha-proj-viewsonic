/* Local ViewSonic control panel; no external dependencies. */
class ViewSonicControlPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode:"open"});
    this.entries = [];
    this.error = "";
    this.busy = false;
    this.selected = "";
    this._loaded = false;
    this.historyCache = new Map();
    this.days = 7;
    this.snapshotText = "";
    this.pendingPresses = [];
    this.pressRunning = false;
    this.refreshPending = false;
    this.historyTimer = null;
    this.addEventListener("focusout",()=>setTimeout(()=>this.requestRender(),0));
    this.shadowRoot.addEventListener("pointerup",()=>setTimeout(()=>this.requestRender(),0));
  }
  set hass(value) {
    this._hass = value;
    if (!this._loaded) { this._loaded = true; this.load(); }
    else this.requestRender();
  }
  set narrow(value) { this._narrow = value; }
  connectedCallback() {
    if (this._hass) this.load();
    this.historyTimer=setInterval(()=>{
      if(!this.isConnected||!this.selected)return;
      const key=this.selected+":"+this.days;
      if(!this.historyCache.get(key)?.loading){
        this.historyCache.delete(key);
        this.requestRender();
      }
    },60000);
  }
  disconnectedCallback(){
    clearInterval(this.historyTimer);
    this.historyTimer=null;
    this.pendingPresses.length=0;
  }
  requestRender(){
    if(!this.isConnected||this.refreshPending)return;
    this.refreshPending=true;
    requestAnimationFrame(()=>{
      this.refreshPending=false;
      if(!this.isConnected||this.busy)return;
      const active=this.shadowRoot.activeElement;
      if(active?.matches("select, input[type=range], textarea"))return;
      this.render();
    });
  }
  async load() {
    if (!this._hass || this.loading) return;
    this.loading = true;
    try {
      const rows = await this._hass.callWS({type:"config/entity_registry/list"});
      this.entries = rows.filter(e=>e.platform==="viewsonic_projector");
      this.error = "";
    } catch (e) { this.error = "Unable to load entity registry: "+(e.message||e); }
    finally { this.loading=false; this.render(); }
  }
  node(tag, text, cls) {
    const n=document.createElement(tag);
    if(text!==undefined) n.textContent=text;
    if(cls) n.className=cls;
    return n;
  }
  state(e) { return this._hass.states[e.entity_id]; }
  label(e) { return e.name||e.original_name||this.state(e)?.attributes.friendly_name||e.entity_id; }
  available(e) {
    const s=this.state(e);
    return !e.disabled_by && !!s && s.state !== "unavailable" && (s.state !== "unknown" || e.entity_id.startsWith("button."));
  }
  async action(e, service, data={}) {
    if(service==="press"){this.enqueuePress(e);return;}
    if(this.busy||!this.available(e)) return;
    this.busy=true; this.error=""; this.render();
    try { await this._hass.callService(e.entity_id.split(".")[0],service,{entity_id:e.entity_id,...data}); }
    catch(err) { this.error=err.message||String(err); }
    finally { this.busy=false; this.render(); }
  }
  enqueuePress(e){
    if(this.busy||!this.available(e))return;
    if(this.pendingPresses.length>=12){this.error="Command queue full; allow pending commands to finish.";this.requestRender();return;}
    this.pendingPresses.push(e);
    this.requestRender();
    if(!this.pressRunning)this.drainPresses();
  }
  async drainPresses(){
    this.pressRunning=true;
    try{
      while(this.pendingPresses.length&&this.isConnected){
        const e=this.pendingPresses.shift();
        try{
          await this._hass.callService("button","press",{entity_id:e.entity_id});
        }catch(err){
          this.error=err.message||String(err);
          this.pendingPresses.length=0;
          break;
        }
        this.requestRender();
      }
    }finally{this.pressRunning=false;this.requestRender();}
  }
  button(text, fn, disabled=false) {
    const b=this.node("button",text);
    b.disabled=disabled||this.busy;
    b.addEventListener("click",fn);
    return b;
  }
  select(options, value, fn, disabled=false) {
    const el=this.node("select");
    const placeholder=this.node("option","Select…"); placeholder.value=""; placeholder.disabled=true; el.append(placeholder);
    for(const option of options||[]) { const n=this.node("option",option); n.value=option; el.append(n); }
    el.value=options?.includes(value)?value:"";
    el.disabled=disabled||this.busy||!options?.length;
    el.addEventListener("change",()=>fn(el.value));
    return el;
  }
  section(root,title) {
    const c=this.node("section"); c.append(this.node("h2",title)); root.append(c); return c;
  }
  row(root,label) {
    const r=this.node("div",undefined,"row");
    r.append(this.node("span",label,"label")); root.append(r); return r;
  }

  async loadHistory(player,temp,cacheKey) {
    const end=Date.now(), start=end-this.days*86400000;
    this.historyCache.set(cacheKey,{loading:true});
    try {
      const ids=[player.entity_id,...(temp?[temp.entity_id]:[])];
      const result=await this._hass.callApi("GET","history/period/"+encodeURIComponent(new Date(start).toISOString())+"?end_time="+encodeURIComponent(new Date(end).toISOString())+"&filter_entity_id="+encodeURIComponent(ids.join(","))+"&no_attributes");
      const rows=id=>(result.find(a=>a[0]?.entity_id===id)||[]).map(r=>({t:Date.parse(r.last_updated||r.last_changed),v:r.state})).filter(r=>Number.isFinite(r.t)).sort((a,b)=>a.t-b.t);
      this.historyCache.set(cacheKey,{start,end,power:rows(player.entity_id),temp:temp?rows(temp.entity_id):[]});
    }catch(e){this.historyCache.set(cacheKey,{error:e.message||String(e)});}
    this.requestRender();
  }
  renderAnalytics(main,player,temp) {
    const section=this.section(main,"Usage analytics");section.style.marginTop="16px";
    const controls=this.node("div",undefined,"toolbar");section.append(controls);
    for(const d of [1,7,30])controls.append(this.button(d+" days",()=>{this.days=d;this.render();},this.days===d));
    const key=player.entity_id+":"+this.days;
    controls.append(this.button("Refresh history",()=>{this.historyCache.delete(key);this.render();}));
    const h=this.historyCache.get(key);
    if(!h){section.append(this.node("p","Loading recorder history…"));this.loadHistory(player,temp,key);return;}
    if(h.loading){section.append(this.node("p","Loading recorder history…"));return;}
    if(h.error){section.append(this.node("p","History unavailable: "+h.error,"error"));return;}
    const buckets=Array(24).fill(0),sessions=[];
    let active=null,observed=0;
    const tz=this._hass.config.time_zone;
    const hourFormat=new Intl.DateTimeFormat("en-GB",{timeZone:tz,hour:"2-digit",hourCycle:"h23"});
    for(let i=0;i<h.power.length;i++){
      const p=h.power[i],a=Math.max(h.start,p.t),b=Math.min(h.end,h.power[i+1]?.t??h.end);
      if(b<=a)continue;
      if(p.v==="on"){
        if(active===null)active={start:a,end:b,complete:p.t>h.start&&i>0&&h.power[i-1].v==="off"};
        else active.end=b;
        for(let t=a;t<b;){const next=Math.min(b,Math.floor(t/60000)*60000+60000);buckets[Number(hourFormat.format(new Date(t)))]+=(next-t)/3600000;t=next;}
      }else if(active){sessions.push(active);active=null;}
      if(p.v==="on"||p.v==="off")observed+=(b-a)/3600000;
    }
    if(active)sessions.push(active);
    const total=buckets.reduce((a,b)=>a+b,0);
    section.append(this.node("p","Recorded on-time: "+total.toFixed(2)+" h · known power history: "+observed.toFixed(1)+" h · "+tz));
    const valid=h.temp.filter(p=>p.t>=h.start&&p.t<=h.end&&p.v!==""&&Number.isFinite(Number(p.v)));
    const times=valid.map(p=>[p.t,Number(p.v)]);
    this.plot(section,"Temperature over time (°C, provisional)",times,"Time","°C",false,true);
    const bars=buckets.map((v,i)=>[i,v]);
    if(observed>0)this.plot(section,"Operating hours by local hour of day",bars,"Hour of day","Hours",true,false);
    else section.append(this.node("p","No recorded power history."));
    const scatter=[];
    for(const session of sessions.filter(s=>s.complete))for(const p of valid)if(p.t>=session.start&&p.t<session.end)scatter.push([(p.t-session.start)/3600000,Number(p.v)]);
    this.plot(section,"Temperature vs elapsed hours in an on-session",scatter,"Hours since switch-on","°C",false,false,true);
    section.append(this.node("p","History depends on Recorder retention and exclusions. Unknown/offline intervals are not counted. Sessions already on at the history boundary are excluded from warm-up analysis. Temperature conversion is provisional; recorder samples may be irregular.","muted"));
  }
  plot(parent,title,points,xlabel,ylabel,bars=false,dates=false,scatter=false) {
    parent.append(this.node("h3",title));
    if(!points.length){parent.append(this.node("p","No usable history yet.","muted"));return;}
    const ns="http://www.w3.org/2000/svg";
    const svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 640 230");svg.style.width="100%";svg.setAttribute("role","img");svg.setAttribute("aria-label",title);
    const add=(tag,attrs,text)=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;svg.append(e);return e;};
    const minX=bars?-0.5:Math.min(...points.map(p=>p[0])),maxX=bars?23.5:Math.max(...points.map(p=>p[0]));
    const minY=bars?0:Math.min(...points.map(p=>p[1])),maxY=Math.max(...points.map(p=>p[1]));
    const x=v=>56+(v-minX)/(maxX-minX||1)*558,y=v=>182-(v-minY)/(maxY-minY||1)*154;
    for(let i=0;i<=4;i++){const v=minY+(maxY-minY)*i/4;add("line",{x1:56,x2:614,y1:y(v),y2:y(v),stroke:"currentColor",opacity:.15});add("text",{x:49,y:y(v)+4,"text-anchor":"end","font-size":11,fill:"currentColor"},v.toFixed(1));}
    for(let i=0;i<=(bars?6:4);i++){const v=bars?Math.min(23,i*4):minX+(maxX-minX)*i/4;add("text",{x:x(v),y:199,"text-anchor":"middle","font-size":10,fill:"currentColor"},dates?new Date(v).toLocaleString(undefined,{timeZone:this._hass.config.time_zone,month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}):v.toFixed(bars?0:1));}
    if(bars){for(const [a,b] of points){const e=add("rect",{x:x(a)-9,y:y(b),width:18,height:Math.max(0,182-y(b)),fill:"var(--primary-color)"});const tip=document.createElementNS(ns,"title");tip.textContent=a+":00 — "+b.toFixed(2)+" h";e.append(tip);}}
    else {for(const [a,b] of points){const e=add("circle",{cx:x(a),cy:y(b),r:scatter?3:2,fill:"var(--primary-color)",opacity:scatter?.55:.9});const tip=document.createElementNS(ns,"title");tip.textContent=(dates?new Date(a).toLocaleString():a.toFixed(2)+" h")+" : "+b; e.append(tip);}}
    add("text",{x:335,y:222,"text-anchor":"middle","font-size":12,fill:"currentColor"},xlabel+" · "+ylabel);parent.append(svg);
  }
  render() {
    if(!this._hass) return;
    const root=this.shadowRoot; root.replaceChildren();
    const style=this.node("style",`
      :host{display:block;color:var(--primary-text-color);background:var(--primary-background-color);min-height:100vh;font:inherit}
      header{display:flex;align-items:center;gap:12px;padding:12px 16px;background:var(--app-header-background-color,var(--primary-background-color));color:var(--app-header-text-color,var(--primary-text-color));position:sticky;top:0;z-index:1}
      h1{font-size:20px;margin:0;flex:1} main{max-width:1050px;margin:auto;padding:16px;box-sizing:border-box}
      .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,310px),1fr));gap:16px;align-items:start}
      section{border:1px solid var(--divider-color);border-radius:14px;padding:16px;background:var(--card-background-color);min-width:0}
      h2{font-size:17px;margin:0 0 12px}.row{display:flex;align-items:center;gap:8px;min-height:44px;flex-wrap:wrap;border-bottom:1px solid var(--divider-color);padding:4px 0}.row:last-child{border:0}.label{flex:1;min-width:100px}
      button,select{font:inherit;color:var(--primary-text-color);background:var(--secondary-background-color);border:1px solid var(--divider-color);border-radius:9px;padding:10px;min-height:42px;cursor:pointer;max-width:100%}button:disabled,select:disabled{opacity:.5;cursor:default}
      .remote{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:320px;margin:auto}.muted{color:var(--secondary-text-color);font-size:13px}.error{color:var(--error-color,#c33);white-space:pre-wrap}.toolbar{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px;align-items:center}input[type=range]{width:120px;accent-color:var(--primary-color)}button:focus-visible,select:focus-visible{outline:2px solid var(--primary-color)}
    `);
    root.append(style);
    const header=this.node("header");
    const menu=this.node("ha-menu-button"); menu.hass=this._hass; menu.narrow=this._narrow; header.append(menu,this.node("h1","ViewSonic control"));
    header.append(this.button("Refresh",()=>{this.historyCache.clear();this.load();})); root.append(header);
    const main=this.node("main"); root.append(main);
    if(this.error) main.append(this.node("p",this.error,"error"));
    if(this.pressRunning)main.append(this.node("p","Sending controls · "+this.pendingPresses.length+" queued","muted"));
    const players=this.entries.filter(e=>e.entity_id.startsWith("media_player."));
    if(!players.length){main.append(this.node("p",this.loading?"Loading projector entities…":"No ViewSonic projectors found. Check the integration and refresh."));return;}
    if(!players.some(e=>e.entity_id===this.selected)) this.selected=players[0].entity_id;
    const player=players.find(e=>e.entity_id===this.selected);
    const toolbar=this.node("div",undefined,"toolbar"); main.append(toolbar);
    const chooser=this.node("select");
    for(const p of players){const opt=this.node("option",this.label(p));opt.value=p.entity_id;chooser.append(opt);}
    chooser.value=this.selected;chooser.onchange=()=>{this.selected=chooser.value;this.render();};toolbar.append(chooser);
    const entities=this.entries.filter(e=>e.config_entry_id===player.config_entry_id);
    const grid=this.node("div",undefined,"grid");main.append(grid);
    const power=this.section(grid,"Power and audio");
    const s=this.state(player), a=s?.attributes||{}, ok=this.available(player);
    let r=this.row(power,"Power · "+(s?.state||"unavailable"));
    r.append(this.button("On",()=>this.action(player,"turn_on"),!ok||s?.state==="on"),this.button("Off",()=>this.action(player,"turn_off"),!ok||s?.state==="off"));
    r=this.row(power,"Input");
    r.append(this.select(a.source_list,a.source,v=>this.action(player,"select_source",{source:v}),!ok||s?.state!=="on"));
    r=this.row(power,"Volume");
    const slider=this.node("input");slider.type="range";slider.min="0";slider.max="1";slider.step="0.05";slider.value=a.volume_level??0;slider.disabled=!ok||s?.state!=="on"||a.volume_level==null||this.busy;
    const volume=this.node("span",a.volume_level==null?"—":Math.round(a.volume_level*100)+"%");
    slider.oninput=()=>volume.textContent=Math.round(Number(slider.value)*100)+"%";
    slider.onchange=()=>this.action(player,"volume_set",{volume_level:Number(slider.value)});r.append(slider,volume);
    r.append(this.button(a.is_volume_muted?"Unmute":"Mute",()=>this.action(player,"volume_mute",{is_volume_muted:!a.is_volume_muted}),!ok||s?.state!=="on"));
    const picture=this.section(grid,"Picture and lamp");
    const selects=entities.filter(e=>e.entity_id.startsWith("select."));
    for(const e of selects){const st=this.state(e);const r=this.row(picture,this.label(e));r.append(this.select(st?.attributes.options,st?.state,v=>this.action(e,"select_option",{option:v}),!this.available(e)||s?.state!=="on"));if(!this.available(e))r.append(this.node("small",e.disabled_by?"Disabled":"Unavailable","muted"));}
    for(const e of entities.filter(e=>e.entity_id.startsWith("switch."))){const st=this.state(e);const r=this.row(picture,this.label(e));r.append(this.button(st?.state==="on"?"Restore":"Blank",()=>this.action(e,st?.state==="on"?"turn_off":"turn_on"),!this.available(e)||s?.state!=="on"));}
    const buttons=entities.filter(e=>e.entity_id.startsWith("button."));
    const sensors=entities.filter(e=>e.entity_id.startsWith("sensor."));
    const adjust=this.section(grid,"Image adjustments");
    const key=e=>(e.unique_id||"").toLowerCase();
    for(const name of ["brightness","contrast","sharpness","vertical_keystone","horizontal_keystone"]){
      const value=sensors.find(e=>key(e).endsWith("_"+name+"_value"));
      const down=buttons.find(e=>key(e).endsWith("_"+name+"_down"));
      const up=buttons.find(e=>key(e).endsWith("_"+name+"_up"));
      if(!value&&!down&&!up)continue;
      const r=this.row(adjust,name.replaceAll("_"," "));
      if(down)r.append(this.button("−",()=>this.action(down,"press"),!this.available(down)||s?.state!=="on"));
      r.append(this.node("span",value?this.state(value)?.state||"—":"—"));
      if(up)r.append(this.button("+",()=>this.action(up,"press"),!this.available(up)||s?.state!=="on"));
    }
    const remote=this.section(grid,"Virtual remote"), pad=this.node("div",undefined,"remote");remote.append(pad);
    for(const [command,label] of [["menu","Menu"],["up","↑"],["exit","Exit"],["left","←"],["enter","OK"],["right","→"],["source","Source"],["down","↓"],["return","Back"],["auto","Auto"]]){
      const e=buttons.find(e=>key(e).endsWith("_remote_"+command));
      if(e)pad.append(this.button(label,()=>this.action(e,"press"),!this.available(e)||s?.state!=="on"));
      else pad.append(this.node("span"));
    }
    const diagnostics=this.section(grid,"Diagnostics");
    for(const e of entities.filter(e=>e.entity_id.startsWith("binary_sensor.")||["lamp_usage","operating_temperature","firmware_version"].some(x=>key(e).endsWith("_"+x)))){
      const st=this.state(e),r=this.row(diagnostics,this.label(e));r.append(this.node("strong",st?st.state+(st.attributes.unit_of_measurement?" "+st.attributes.unit_of_measurement:""):e.disabled_by?"Disabled":"Unavailable"));
    }
    diagnostics.append(this.button("Copy diagnostic snapshot",async()=>{
      const snapshot={time:new Date().toISOString(),entities:entities.map(e=>({name:this.label(e),domain:e.entity_id.split(".")[0],disabled:!!e.disabled_by,state:this.state(e)?.state,unit:this.state(e)?.attributes.unit_of_measurement}))};
      this.snapshotText=JSON.stringify(snapshot,null,2);try{await navigator.clipboard.writeText(this.snapshotText);this.error="Diagnostic snapshot copied.";}catch(err){this.error="Select and copy the diagnostic text below.";}this.render();
    }));
    if(this.snapshotText){const ta=this.node("textarea");ta.value=this.snapshotText;ta.readOnly=true;ta.rows=8;ta.style.width="100%";diagnostics.append(ta,this.button("Select text",()=>{ta.focus();ta.select();}));}
    const historyKey=player.entity_id+":"+this.days;
    const history=this.historyCache.get(historyKey);
    const temperature=sensors.find(e=>key(e).endsWith("_operating_temperature"));
    // Reuse chart DOM until history or selected period actually changes.
    if(this.analyticsNode&&this.analyticsKey===historyKey&&this.analyticsData===history){
      main.append(this.analyticsNode);
    }else{
      const wrapper=this.node("div");
      this.renderAnalytics(wrapper,player,temperature);
      this.analyticsNode=wrapper;this.analyticsKey=historyKey;
      this.analyticsData=this.historyCache.get(historyKey);
      main.append(wrapper);
    }
    const disabled=entities.filter(e=>e.disabled_by).length;
    if(disabled)main.append(this.node("p",disabled+" entities are disabled in Home Assistant. Enable them in Settings → Devices & services → Entities, then refresh this panel.","muted"));
    main.append(this.node("p","Experimental controls: availability depends on model, firmware and power state. The panel uses existing Home Assistant entities and does not send raw commands.","muted"));
  }
}
if(!customElements.get("viewsonic-control-panel"))customElements.define("viewsonic-control-panel",ViewSonicControlPanel);
