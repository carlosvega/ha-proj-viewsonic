/* Local ViewSonic control panel; no external dependencies. */
class ViewSonicControlPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode:"open"});
    this.entries = [];
    this.error = "";
    this.busy = false;
    this.pendingActions = new Set();
    this.pendingPower = false;
    this.selected = "";
    this._loaded = false;
    this.historyCache = new Map();
    this.days = 7;
    this.snapshotText = "";
    this.pendingPresses = [];
    this.pressRunning = false;
    this.refreshPending = false;
    this.historyTimer = null;
    this.showAnalytics = false;
    this.renderTimer = null;
    this.interactionUntil = 0;
    this.activating = false;
    this._signature = null;
    this.activeTimer = null;
    this.drafts = new Map();
    this.applying = false;
    this._pointerActive = false;
    this._releasePointer=()=>{
      if(!this._pointerActive)return;
      this._pointerActive=false;
      // iOS may deliver the click after pointerup. Keep the original target alive.
      this.interactionUntil=Date.now()+350;
      this.scheduleRender();
    };
    this.shadowRoot.addEventListener("pointerdown",()=>{this._pointerActive=true;});
    for(const event of ["pointerup","pointercancel","lostpointercapture"])this.shadowRoot.addEventListener(event,this._releasePointer);
    this.shadowRoot.addEventListener("focusout",()=>setTimeout(()=>this.scheduleRender(),0));
    this.shadowRoot.addEventListener("click",()=>this.scheduleRender());
  }
  set hass(value) {
    this._hass = value;
    if (!this._loaded) { this._loaded = true; this.load(); return; }
    const menu=this.shadowRoot.querySelector("ha-menu-button");
    if(menu)menu.hass=value;
    const signature=this.visibleSignature();
    if(signature!==this._signature){
      this._signature=signature;
      if(!this.showAnalytics)this.requestRender();
    }
  }
  visibleSignature() {
    // Ignore timestamps and unrelated HA entities; use only displayed values.
    const player=this.entries.find(e=>e.entity_id===this.selected);
    return JSON.stringify(this.entries.filter(e=>e.entity_id.startsWith("media_player.")||e.config_entry_id===player?.config_entry_id).map(e=>{
      const s=this._hass.states[e.entity_id],a=s?.attributes||{};
      const state=e.entity_id.startsWith("button.")?(s?.state==="unavailable"?"unavailable":s?"available":null):s?.state;
      return [e.entity_id,state,a.friendly_name,a.source,a.source_list,a.volume_level,a.is_volume_muted,a.power_transition,a.power_stale,a.image_adjustments_busy,a.image_adjustment_results,a.options,a.stale,a.raw_mode_code,a.unit_of_measurement];
    }));
  }
  set narrow(value) {
    if(this._narrow===value)return;
    this._narrow=value;
    const menu=this.shadowRoot.querySelector("ha-menu-button");
    if(menu)menu.narrow=value;
  }
  connectedCallback() {
    if (this._hass) this.load();
    window.addEventListener("pointerup",this._releasePointer);
    window.addEventListener("pointercancel",this._releasePointer);
    clearInterval(this.activeTimer);
    this.activeTimer=setInterval(()=>this.activate(false),20000);
    // History is loaded only when the analytics view is explicitly opened.
  }
  disconnectedCallback(){
    window.removeEventListener("pointerup",this._releasePointer);
    window.removeEventListener("pointercancel",this._releasePointer);
    clearInterval(this.historyTimer);
    clearInterval(this.activeTimer);
    this.activeTimer=null;
    this.historyTimer=null;
    this._pointerActive=false;
    clearTimeout(this.renderTimer);
    this.renderTimer=null;
    this.refreshPending=false;
    this.pendingPresses.length=0;
  }
  requestRender(){
    this.refreshPending=true;
    this.scheduleRender();
  }
  scheduleRender(){
    if(!this.isConnected||!this.refreshPending||this.renderTimer!==null||this._pointerActive)return;
    const delay=Math.max(150,this.interactionUntil-Date.now());
    this.renderTimer=setTimeout(()=>{
      this.renderTimer=null;
      if(!this.isConnected||!this.refreshPending||this._pointerActive)return;
      if(Date.now()<this.interactionUntil){this.scheduleRender();return;}
      const active=this.shadowRoot.activeElement;
      if(active?.matches("select, input, textarea"))return;
      this.refreshPending=false;
      this.render();
    },delay);
  }
  async load() {
    if (!this._hass || this.loading) return;
    this.loading = true;
    try {
      const rows = await this._hass.callWS({type:"config/entity_registry/list"});
      this.entries = rows.filter(e=>e.platform==="viewsonic_projector");
      this.error = "";
    } catch (e) { this.error = "Unable to load entity registry: "+(e.message||e); }
    finally { this.loading=false; this.requestRender(); }
  }
  async activate(refresh=false) {
    if(!this.isConnected||this.applying||this.activating||this.showAnalytics||document.hidden)return;
    const player=this.entries.find(e=>e.entity_id===this.selected);
    if(!player)return;
    this.activating=true;
    try{await this._hass.callService("viewsonic_projector","dashboard_active",{entry_id:player.config_entry_id,refresh});}
    catch(err){if(refresh){this.error=err.message||String(err);this.requestRender();}}
    finally{this.activating=false;}
  }
  async applyAdjustments(player, changes) {
    if(this.applying||this.busy||this.pressRunning||!Object.keys(changes).length)return;
    this.applying=true;this.error="";this.render();
    try{
      await this._hass.callService("viewsonic_projector","apply_image_adjustments",{entry_id:player.config_entry_id,changes});
    }catch(err){this.error=err.message||String(err);}
    finally{this.applying=false;this.requestRender();this.activate(false);}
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
    return !e.disabled_by && !!s && s.state !== "unavailable" && (s.state !== "unknown" || e.entity_id.startsWith("button.") || e.entity_id.startsWith("select."));
  }
  controlsLocked(){return this.pendingPower||this.applying||!!this._hass?.states[this.selected]?.attributes.image_adjustments_busy;}
  isPending(e){return this.pendingActions.has(e.entity_id);}
  async action(e, service, data={}) {
    if(service==="press"){this.enqueuePress(e);return;}
    const power=service==="turn_on"||service==="turn_off";
    const powerAction=power&&e.entity_id.startsWith("media_player.");
    if(this.controlsLocked()||this.pressRunning||this.isPending(e)||!this.available(e)||(powerAction&&this.busy))return;
    this.pendingActions.add(e.entity_id);
    if(powerAction)this.pendingPower=true;
    this.busy=true; this.error=""; this.render();
    try { await this._hass.callService(e.entity_id.split(".")[0],service,{entity_id:e.entity_id,...data}); }
    catch(err) { this.error=err.message||String(err); }
    finally {
      this.pendingActions.delete(e.entity_id);
      if(powerAction)this.pendingPower=false;
      this.busy=this.pendingActions.size>0;
      this.requestRender();this.activate(false);
    }
  }
  enqueuePress(e){
    if(this.controlsLocked()||this.busy||!this.available(e))return;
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
    }finally{this.pressRunning=false;this.requestRender();this.activate(false);}
  }
  button(text, fn, disabled=false, queueable=false, independent=false) {
    const b=this.node("button",text);
    b.disabled=disabled||(!independent&&(this.controlsLocked()||(!queueable&&this.pressRunning)));
    b.addEventListener("click",fn);
    return b;
  }
  select(options, value, fn, disabled=false) {
    const el=this.node("select");
    const placeholder=this.node("option","Select…"); placeholder.value=""; placeholder.disabled=true; el.append(placeholder);
    for(const option of options||[]) { const n=this.node("option",option); n.value=option; el.append(n); }
    el.value=options?.includes(value)?value:"";
    el.disabled=disabled||this.controlsLocked()||this.pressRunning||!options?.length;
    el.addEventListener("change",()=>{const value=el.value;el.blur();fn(value);});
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
      const result=await this._hass.callApi("GET","history/period/"+encodeURIComponent(new Date(start).toISOString())+"?end_time="+encodeURIComponent(new Date(end).toISOString())+"&filter_entity_id="+encodeURIComponent(ids.join(","))+"&no_attributes&minimal_response&significant_changes_only");
      const rows=id=>(result.find(a=>a[0]?.entity_id===id)||[]).map(r=>({t:Date.parse(r.last_updated||r.last_changed),v:r.state})).filter(r=>Number.isFinite(r.t)).sort((a,b)=>a.t-b.t);
      this.historyCache.set(cacheKey,{start,end,power:rows(player.entity_id),temp:temp?rows(temp.entity_id):[]});
    }catch(e){this.historyCache.set(cacheKey,{error:e.message||String(e)});}
    this.requestRender();
  }
  renderAnalytics(main,player,temp) {
    const section=this.section(main,"Usage analytics");section.style.marginTop="16px";
    const controls=this.node("div",undefined,"toolbar");section.append(controls);
    for(const d of [1,7,30])controls.append(this.button(d+" days",()=>{this.days=d;this.render();},this.days===d,false,true));
    const key=player.entity_id+":"+this.days;
    controls.append(this.button("Refresh history",()=>{if(!this.historyCache.get(key)?.loading){this.historyCache.delete(key);this.render();}},false,false,true));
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
    this.plot(section,"Temperature over time (°C)",times,"Time","°C",false,true);
    const bars=buckets.map((v,i)=>[i,v]);
    if(observed>0)this.plot(section,"Operating hours by local hour of day",bars,"Hour of day","Hours",true,false);
    else section.append(this.node("p","No recorded power history."));
    const scatter=[];
    // Both series are sorted: scan once instead of a session-by-sample nested loop.
    let si=0;
    for(const p of valid){
      while(si<sessions.length&&p.t>=sessions[si].end)si++;
      const session=sessions[si];
      if(session?.complete&&p.t>=session.start&&p.t<session.end)scatter.push([(p.t-session.start)/3600000,Number(p.v)]);
    }
    this.plot(section,"Temperature vs elapsed hours in an on-session",scatter,"Hours since switch-on","°C",false,false,true);
    section.append(this.node("p","History depends on Recorder retention and exclusions. Unknown/offline intervals are not counted. Sessions already on at the history boundary are excluded from warm-up analysis. Temperature follows the documented protocol conversion; recorder samples may be irregular. Last-known power during connection loss may overestimate recorded on-time.","muted"));
  }
  plot(parent,title,points,xlabel,ylabel,bars=false,dates=false,scatter=false) {
    parent.append(this.node("h3",title));
    if(!points.length){parent.append(this.node("p","No usable history yet.","muted"));return;}
    const ns="http://www.w3.org/2000/svg";
    const svg=document.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 640 230");svg.style.width="100%";svg.setAttribute("role","img");svg.setAttribute("aria-label",title);
    const add=(tag,attrs,text)=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;svg.append(e);return e;};
    const bounds=points.reduce((b,p)=>[Math.min(b[0],p[0]),Math.max(b[1],p[0]),Math.min(b[2],p[1]),Math.max(b[3],p[1])],[Infinity,-Infinity,Infinity,-Infinity]);
    const minX=bars?-0.5:bounds[0],maxX=bars?23.5:bounds[1];
    const minY=bars?0:bounds[2],maxY=bounds[3];
    const x=v=>56+(v-minX)/(maxX-minX||1)*558,y=v=>182-(v-minY)/(maxY-minY||1)*154;
    for(let i=0;i<=4;i++){const v=minY+(maxY-minY)*i/4;add("line",{x1:56,x2:614,y1:y(v),y2:y(v),stroke:"currentColor",opacity:.15});add("text",{x:49,y:y(v)+4,"text-anchor":"end","font-size":11,fill:"currentColor"},v.toFixed(1));}
    for(let i=0;i<=(bars?6:4);i++){const v=bars?Math.min(23,i*4):minX+(maxX-minX)*i/4;add("text",{x:x(v),y:199,"text-anchor":"middle","font-size":10,fill:"currentColor"},dates?new Date(v).toLocaleString(undefined,{timeZone:this._hass.config.time_zone,month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}):v.toFixed(bars?0:1));}
    if(bars){for(const [a,b] of points){const e=add("rect",{x:x(a)-9,y:y(b),width:18,height:Math.max(0,182-y(b)),fill:"var(--primary-color)"});const tip=document.createElementNS(ns,"title");tip.textContent=a+":00 — "+b.toFixed(2)+" h";e.append(tip);}}
    else {
      // Limit SVG nodes on mobile; bounds still use the full series.
      const stride=Math.max(1,Math.ceil(points.length/400));
      const sampled=points.filter((_,i)=>i%stride===0||i===points.length-1);
      for(const [a,b] of sampled){const e=add("circle",{cx:x(a),cy:y(b),r:scatter?3:2,fill:"var(--primary-color)",opacity:scatter?.55:.9});const tip=document.createElementNS(ns,"title");tip.textContent=(dates?new Date(a).toLocaleString():a.toFixed(2)+" h")+" : "+b; e.append(tip);}}
    add("text",{x:335,y:222,"text-anchor":"middle","font-size":12,fill:"currentColor"},xlabel+" · "+ylabel);parent.append(svg);
  }
  render() {
    if(!this._hass) return;
    this.refreshPending=false;
    this._signature=this.visibleSignature();
    const root=this.shadowRoot;
    const oldMain=root.querySelector("main");
    const oldHeader=root.querySelector("header");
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
    if(!oldHeader){
      root.append(style);
      const header=this.node("header");
      const menu=this.node("ha-menu-button"); menu.hass=this._hass; menu.narrow=this._narrow; header.append(menu,this.node("h1","ViewSonic control"));
      header.append(this.button("Refresh",()=>{this.load();this.activate(true);},false,false,true));
      root.append(header);
    }
    const main=this.node("main");
    if(oldMain)oldMain.replaceWith(main);else root.append(main);
    if(this.error) main.append(this.node("p",this.error,"error"));
    if(this.busy)main.append(this.node("p","Waiting for "+this.pendingActions.size+" control command(s) · other settings remain editable","muted"));
    if(this.pressRunning)main.append(this.node("p","Sending controls · "+this.pendingPresses.length+" queued","muted"));
    const players=this.entries.filter(e=>e.entity_id.startsWith("media_player."));
    if(!players.length){main.append(this.node("p",this.loading?"Loading projector entities…":"No ViewSonic projectors found. Check the integration and refresh."));return;}
    if(!players.some(e=>e.entity_id===this.selected)){
      this.selected=players[0].entity_id;
      this.activate(false);
    }
    const player=players.find(e=>e.entity_id===this.selected);
    this._signature=this.visibleSignature();
    const toolbar=this.node("div",undefined,"toolbar"); main.append(toolbar);
    const chooser=this.node("select");
    for(const p of players){const opt=this.node("option",this.label(p));opt.value=p.entity_id;chooser.append(opt);}
    chooser.value=this.selected;chooser.disabled=this.busy||this.applying||this.pressRunning;chooser.onchange=()=>{this.selected=chooser.value;chooser.blur();this.render();this.activate(true);};toolbar.append(chooser);
    toolbar.append(this.button(this.showAnalytics?"Back to controls":"Usage analytics",()=>{
      this.showAnalytics=!this.showAnalytics;this.render();
      if(!this.showAnalytics)this.activate(false);
    },false,false,true));
    const entities=this.entries.filter(e=>e.config_entry_id===player.config_entry_id);
    if(this.showAnalytics){
      const temp=entities.find(e=>(e.unique_id||"").toLowerCase().endsWith("_operating_temperature"));
      this.renderAnalytics(main,player,temp);
      return;
    }
    const grid=this.node("div",undefined,"grid");main.append(grid);
    const power=this.section(grid,"Power and audio");
    const s=this.state(player), a=s?.attributes||{}, ok=this.available(player);
    const ready=s?.state==="on"&&!a.power_transition;
    let r=this.row(power,"Power · "+(a.power_transition==="on"?"warming":a.power_transition==="off"?"cooling":s?.state||"unavailable")+(a.power_stale?" (last known)":""));
    r.append(this.button("On",()=>this.action(player,"turn_on"),!ok||this.busy||s?.state==="on"||!!a.power_transition),this.button("Off",()=>this.action(player,"turn_off"),!ok||this.busy||s?.state==="off"||!!a.power_transition));
    r=this.row(power,"Input");
    r.append(this.select(a.source_list,a.source,v=>this.action(player,"select_source",{source:v}),!ok||!ready||this.isPending(player)));
    r=this.row(power,"Volume");
    const slider=this.node("input");slider.type="range";slider.min="0";slider.max="1";slider.step="0.05";slider.value=a.volume_level??0;slider.disabled=!ok||!ready||a.volume_level==null||this.controlsLocked()||this.pressRunning||this.isPending(player);
    const volume=this.node("span",a.volume_level==null?"—":Math.round(a.volume_level*100)+"%");
    slider.oninput=()=>volume.textContent=Math.round(Number(slider.value)*100)+"%";
    slider.onchange=()=>{const value=Number(slider.value);slider.blur();this.action(player,"volume_set",{volume_level:value});};r.append(slider,volume);
    r.append(this.button(a.is_volume_muted?"Unmute":"Mute",()=>this.action(player,"volume_mute",{is_volume_muted:!a.is_volume_muted}),!ok||!ready||this.isPending(player)));
    const picture=this.section(grid,"Picture and lamp");
    const selects=entities.filter(e=>e.entity_id.startsWith("select."));
    for(const e of selects){const st=this.state(e);const r=this.row(picture,this.label(e));r.append(this.select(st?.attributes.options,st?.state,v=>this.action(e,"select_option",{option:v}),!this.available(e)||!ready||this.isPending(e)));if(!this.available(e))r.append(this.node("small",e.disabled_by?"Disabled":"Unavailable","muted"));else if(st?.attributes.stale)r.append(this.node("small","Last known","muted"));else if(st?.state==="unknown")r.append(this.node("small","Unrecognized mode: "+(st?.attributes.raw_mode_code??"—"),"muted"));}
    for(const e of entities.filter(e=>e.entity_id.startsWith("switch."))){const st=this.state(e);const r=this.row(picture,this.label(e));r.append(this.button(st?.state==="on"?"Restore":"Blank",()=>this.action(e,st?.state==="on"?"turn_off":"turn_on"),!this.available(e)||!ready||this.isPending(e)));}
    const buttons=entities.filter(e=>e.entity_id.startsWith("button."));
    const sensors=entities.filter(e=>e.entity_id.startsWith("sensor."));
    const adjust=this.section(grid,"Image adjustments");
    const key=e=>(e.unique_id||"").toLowerCase();
    const fields=[["Brightness",0,100],["Contrast",-50,50],["Sharpness",0,31],["Vertical keystone",-40,40],["Horizontal keystone",-40,40]];
    const draft=this.drafts.get(player.entity_id)||{};
    this.drafts.set(player.entity_id,draft);
    const changes={};
    let updateApply=()=>{};
    const results=a.image_adjustment_results||{};
    const applying=this.applying||a.image_adjustments_busy;
    for(const [name,min,max] of fields){
      const suffix=name.toLowerCase().replaceAll(" ","_");
      const sensor=sensors.find(e=>key(e).endsWith("_"+suffix+"_value"));
      if(!sensor)continue;
      const st=this.state(sensor),actual=Number(st?.state);
      const known=this.available(sensor)&&Number.isInteger(actual)&&actual>=min&&actual<=max;
      const result=results[name];
      if(!applying&&known&&draft[name]===actual&&result?.status!=="failed")delete draft[name];
      const target=draft[name]??(known?actual:min);
      if(known&&draft[name]!==undefined&&draft[name]!==actual)changes[name]=draft[name];
      const r=this.row(adjust,name);
      const input=this.node("input");input.type="range";input.min=min;input.max=max;input.step=1;input.value=target;
      input.disabled=!ready||!known||applying||this.pendingPower;
      const display=this.node("span",known?(target!==actual?actual+" → "+target:String(actual)):"—");
      input.oninput=()=>{
        draft[name]=Number(input.value);
        if(draft[name]===actual){delete draft[name];delete changes[name];}else changes[name]=draft[name];
        display.textContent=draft[name]===undefined?String(actual):actual+" → "+input.value;
        updateApply();
      };
      input.onchange=()=>{input.blur();};
      r.append(input,display);
      if(st?.attributes.stale)r.append(this.node("small","Last known","muted"));
      if(result&&draft[name]!==undefined&&result.target===draft[name])r.append(this.node("small",result.status+(result.error?": "+result.error:""),result.status==="failed"?"error":"muted"));
    }
    const actions=this.node("div",undefined,"toolbar");
    const discard=this.button("Discard changes",()=>{this.drafts.set(player.entity_id,{});this.render();});
    const apply=this.button("Apply image adjustments",()=>this.applyAdjustments(player,{...changes}));
    updateApply=()=>{
      const count=Object.keys(changes).length;
      discard.disabled=!Object.keys(draft).length||applying||this.pendingPower;
      apply.disabled=!count||!ready||!!a.power_stale||applying||this.busy||this.controlsLocked()||this.pressRunning;
      apply.textContent=applying?"Applying…":count?"Apply "+count+" change"+(count===1?"":"s"):"Apply image adjustments";
    };
    updateApply();
    actions.append(discard,apply);adjust.append(actions);
    const status=Object.values(results);
    if(applying)adjust.append(this.node("p",status.filter(x=>x.status==="applied").length+" of "+status.length+" settings confirmed · waiting for projector","muted"));
    else if(status.length)adjust.append(this.node("p",status.filter(x=>x.status==="applied").length+" confirmed; "+status.filter(x=>x.status==="failed").length+" failed in last apply",status.some(x=>x.status==="failed")?"error":"muted"));
    if(a.power_stale)adjust.append(this.node("p","Power state is temporarily unconfirmed. Refresh before applying grouped changes.","muted"));
    adjust.append(this.node("p","Only changed values are sent. The projector uses incremental commands; large changes can take time.","muted"));
    const remote=this.section(grid,"Virtual remote"), pad=this.node("div",undefined,"remote");remote.append(pad);
    for(const [command,label] of [["menu","Menu"],["up","↑"],["exit","Exit"],["left","←"],["enter","OK"],["right","→"],["source","Source"],["down","↓"],["return","Back"],["auto","Auto"]]){
      const e=buttons.find(e=>key(e).endsWith("_remote_"+command));
      if(e)pad.append(this.button(label,()=>this.action(e,"press"),!this.available(e)||!ready||this.busy,true));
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
     const disabled=entities.filter(e=>e.disabled_by).length;
    if(disabled)main.append(this.node("p",disabled+" entities are disabled in Home Assistant. Enable them in Settings → Devices & services → Entities, then refresh this panel.","muted"));
    main.append(this.node("p","Experimental controls: availability depends on model, firmware and power state. Commands are sent by Home Assistant; the browser never connects directly to the projector.","muted"));
  }
}
if(!customElements.get("viewsonic-control-panel"))customElements.define("viewsonic-control-panel",ViewSonicControlPanel);
