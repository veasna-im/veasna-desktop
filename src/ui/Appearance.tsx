import { createEffect, createMemo, createResource, createSignal, For, Show } from "solid-js";
import { api } from "../api";
import { backgrounds, legible, surface, tones } from "../lib/palette";

const system = matchMedia("(prefers-color-scheme: dark)");
const [night, setNight] = createSignal(system.matches);
system.addEventListener("change", e=>setNight(e.matches));
const key = "lite.appearance.1";
const defaults = { theme:"system", accent:tones[0], scale:100, wallpaper:"none", dim:25 };
function read() {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? "{}");
    return {
      theme:["system","light","dark"].includes(p.theme)?String(p.theme):defaults.theme,
      accent:/^#[a-f0-9]{6}$/i.test(p.accent)?String(p.accent):defaults.accent,
      scale:[85,90,100,110,120,135,150].includes(p.scale)?Number(p.scale):100,
      wallpaper: Object.hasOwn(backgrounds,p.wallpaper)||/^jpeg:(?:[a-f0-9]{2}){1,16384}$/.test(p.wallpaper)?String(p.wallpaper):"none",
      dim: Number.isInteger(p.dim)&&p.dim>=0&&p.dim<=60?Number(p.dim):25,
    };
  } catch { return defaults; }
}
const [prefs,setPrefs] = createSignal(read());
const dark = () => prefs().theme==="system"?night():prefs().theme==="dark";
const [notice,setNotice] = createSignal("");
function change(p:Partial<typeof defaults>) {
  const v = {...prefs(),...p};
  try { localStorage.setItem(key,JSON.stringify(v));setPrefs(v);setNotice(""); }
  catch {setNotice("Could not save. Free some space and try again.");}
}
export function installAppearance(){
  createEffect(()=>{
    const el=document.documentElement;
    const accent=legible(prefs().accent,dark());
    el.dataset.theme=dark()?"dark":"light";
    el.style.colorScheme=el.dataset.theme;
    for(const name of ["--brand","--brand-strong","--focus"]) el.style.setProperty(name,accent);
    el.style.setProperty("--message-scale",prefs().scale+"%");
    el.style.setProperty("--bubble-out","color-mix(in srgb,"+accent+" 14%,var(--bubble-in))");
  });
}

async function photograph(file: File) {
  if(!/^image\/(jpeg|webp|png)$/.test(file.type)||file.size>20*1024*1024) throw Error();
  const bitmap=await createImageBitmap(file,{imageOrientation:"from-image"});
  try {
    const c=document.createElement("canvas");
    const ctx=c.getContext("2d");
    if(!ctx)throw Error();
    for(const limit of [960,768,576,432,320,240]) {
      const k=Math.min(1,limit/Math.max(bitmap.width,bitmap.height));
      c.width=Math.max(1,Math.round(bitmap.width*k));c.height=Math.max(1,Math.round(bitmap.height*k));
      ctx.drawImage(bitmap,0,0,c.width,c.height);
      const data=atob(c.toDataURL("image/jpeg",0.74).split(",")[1]);
      if(data.length<=16384)return "jpeg:"+Array.from(data,x=>x.charCodeAt(0).toString(16).padStart(2,"0")).join("");
    }
    throw Error();
  } finally {bitmap.close();}
}
export function chatSurface(wall:string|undefined){
  return surface(!wall||wall==="default"?prefs().wallpaper:wall,dark()?prefs().dim:0);
}
function Gallery(props:{value:string;perChat?:boolean;pick:(v:string)=>void}){
  let file!:HTMLInputElement;
  const [error,setError]=createSignal("");
  const [busy,setBusy]=createSignal(false);
  return <fieldset class="paper-grid" disabled={busy()}>
    <legend>{props.perChat?"Chat wallpaper":"Default wallpaper"}</legend>
    <For each={[...(props.perChat?["default"]:[]),...Object.keys(backgrounds),"photo"]}>{v=>
      <button type="button" aria-pressed={v==="photo"?props.value.startsWith("jpeg:"):v===props.value}
        onClick={()=>{setError("");if(v==="photo")file.click();else props.pick(v);}}>
        <span style={{background:v==="photo"?"var(--surface-2)":chatSurface(v)}}>{v==="photo"?"＋":""}</span>
        {v==="default"?"Use default":v[0].toUpperCase()+v.slice(1)}
      </button>}
    </For>
    <input hidden type="file" ref={file} accept="image/png,image/jpeg,image/webp" onChange={async e=>{
      const f=e.currentTarget.files?.[0];e.currentTarget.value="";
      if(!f)return;
      setBusy(true);
      try{props.pick(await photograph(f));}catch{setError("Choose a smaller JPEG, WebP or PNG.");}finally{setBusy(false);}
    }}/>
    <Show when={error()}><p role="alert">{error()}</p></Show>
  </fieldset>;
}
function Preview(props:{value:string}){
  return <div class="look-preview" style={{background:chatSurface(props.value)}}>
    <div class="msg">A walk by the river?</div><div class="msg out">Meet you at sunset ☀</div>
  </div>;
}
export function ChatPaper(props:{root:string}){
  return <Show when={props.root} keyed>{root=><PaperEditor root={root}/>}</Show>;
}
function PaperEditor(props:{root:string}){
  const [state,{mutate,refetch}]=createResource(()=>props.root,r=>api.wallpaper(r).catch(()=>null));
  const [draft,setDraft]=createSignal<string>();
  const [saving,setSaving]=createSignal(false);
  const [note,setNote]=createSignal("");
  const selection=createMemo(()=>draft()??state()??"default");
  return <section class="section look"><h3>Chat wallpaper</h3>
    <p>Only you see this. Changes sync to your linked devices, including matching Nokor chats.</p>
    <Preview value={selection()}/>
    <Show when={state()===null}><button onClick={()=>void refetch()}>Couldn’t load wallpaper. Retry</button></Show>
    <fieldset disabled={saving()||state.loading||state()==null}>
      <Gallery perChat value={selection()} pick={v=>{setDraft(v);setNote("");}}/>
      <button class="primary" disabled={selection()===state()} onClick={async()=>{
        setSaving(true);
        try{mutate(await api.wallpaper(props.root,selection()));setDraft(undefined);setNote("Saved. Your devices will update when connected.");}
        catch{setNote("Unable to save. Try again.");}finally{setSaving(false);}
      }}>{saving()?"Saving…":"Apply wallpaper"}</button>
    </fieldset>
    <span role="status">{note()}</span>
  </section>;
}
export function Appearance(){
  const sizes=[85,90,100,110,120,135,150];
  return <section class="section look"><h3>Appearance</h3>
    <Preview value={prefs().wallpaper}/>
    <div class="look-row"><For each={["system","light","dark"]}>{mode=><button aria-pressed={prefs().theme===mode} onClick={()=>change({theme:mode})}>{mode[0].toUpperCase()+mode.slice(1)}</button>}</For></div>
    <fieldset class="look-row"><legend>Accent colour</legend>
      <For each={tones}>{(tone,i)=><button aria-label={["Blue","Violet","Rose","Red","Amber","Green","Teal","Slate"][i()]} aria-pressed={tone===prefs().accent} onClick={()=>change({accent:tone})}><span style={{background:tone}}/></button>}</For>
      <input type="color" aria-label="Custom accent" value={prefs().accent} onInput={e=>change({accent:e.currentTarget.value})}/>
    </fieldset>
    <label>Message size · {prefs().scale}%<input type="range" min="0" max="6" value={sizes.indexOf(prefs().scale)} onInput={e=>change({scale:sizes[e.currentTarget.valueAsNumber]})}/></label>
    <Gallery value={prefs().wallpaper} pick={wallpaper=>change({wallpaper})}/>
    <label>Dark mode dimming · {prefs().dim}%<input type="range" min="0" max="60" step="5" value={prefs().dim} onInput={e=>change({dim:e.currentTarget.valueAsNumber})}/></label>
    <p class="muted">These defaults stay on this device. Open a chat’s profile or group to sync a wallpaper for that chat.</p>
    <Show when={notice()}><p role="alert">{notice()}</p></Show>
  </section>;
}
