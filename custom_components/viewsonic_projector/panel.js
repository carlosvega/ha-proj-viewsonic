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
  }
  set hass(value) {
    this._hass = value;
    if (!this._loaded) { this._loaded = true; this.load(); }
    else if (!this.shadowRoot.activeElement && !this.busy) this.render();
  }
  set narrow(value) { this._narrow = value; }
  connectedCallback() { if (this._hass) this.load(); }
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
    return !e.disabled_by && !!s && !["unavailable","unknown"].includes(s.state);
  }
  async action(e, service, data={}) {
    if(this.busy||!this.available(e)) return;
    this.busy=true; this.error=""; this.render();
    try { await this._hass.callService(e.entity_id.split(".")[0],service,{entity_id:e.entity_id,...data}); }
    catch(err) { this.error=err.message||String(err); }
    finally { this.busy=false; this.render(); }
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
    header.append(this.button("Refresh",()=>this.load())); root.append(header);
    const main=this.node("main"); root.append(main);
    if(this.error) main.append(this.node("p",this.error,"error"));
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
      try{await navigator.clipboard.writeText(JSON.stringify(snapshot,null,2));this.error="Diagnostic snapshot copied.";}catch(err){this.error="Clipboard unavailable: "+err.message;}this.render();
    }));
    const disabled=entities.filter(e=>e.disabled_by).length;
    if(disabled)main.append(this.node("p",disabled+" entities are disabled in Home Assistant. Enable them in Settings → Devices & services → Entities, then refresh this panel.","muted"));
    main.append(this.node("p","Experimental controls: availability depends on model, firmware and power state. The panel uses existing Home Assistant entities and does not send raw commands.","muted"));
  }
}
if(!customElements.get("viewsonic-control-panel"))customElements.define("viewsonic-control-panel",ViewSonicControlPanel);
