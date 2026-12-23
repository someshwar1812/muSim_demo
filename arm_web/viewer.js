const $=id=>document.getElementById(id);
const presets={
  full:{name:'Flexion synergy',goal:[-42,-25,16,98,-45,5,0],text:'The affected example combines shoulder abduction and external rotation with elbow flexion and forearm supination.'},
  shoulder:{name:'Shoulder–elbow coupling',goal:[-42,-8,10,90,0,0,0],text:'This simplified example pairs shoulder abduction with elbow flexion so you can inspect the two joint readings together.'},
  forearm:{name:'Elbow–forearm coupling',goal:[0,0,8,98,-48,0,0],text:'This simplified example pairs elbow flexion with forearm supination while the shoulder stays near its starting pose.'}
};
const cameras={Front:[0,0],Side:[90,0],Top:[0,90],Back:[180,0],Bottom:[0,-90],'Other side':[-90,0],Orbit:[35,15]};
const state={clips:[],time:0,playing:false,speed:1,view:'Front',camera:{yaw:0,pitch:0},panes:[],rows:[]};
function synthetic(goal,name,start=[0,0,8,25,0,0,0]){
  const rows=Array.from({length:61},(_,i)=>{
    const f=(1-Math.cos(2*Math.PI*i/60))/2;
    return [i/12,...goal.map((b,j)=>start[j]+(b-start[j])*f)];
  });
  return {rows,name,measured:MODEL.joints.map(()=>true)};
}
function parseCSV(text,name){
  // The accepted columns contain simple identifiers and numbers, optionally quoted.
  const lines=text.trim().replace(/^\uFEFF/,'').split(/\r?\n/).filter(x=>x.trim());
  const cells=line=>line.split(',').map(s=>s.trim().replace(/^"([^"]*)"$/,'$1'));
  const fields=cells(lines.shift()||''), ti=fields.indexOf('time_s');
  const indices=MODEL.joints.map(j=>fields.indexOf(j));
  if(ti<0||indices.every(i=>i<0)||new Set(fields).size!==fields.length)throw Error('Use time_s and at least one unique joint column from the CSV example.');
  let previous=-Infinity;
  const rows=lines.map((line,i)=>{
    const v=cells(line),number=k=>v[k]!==''&&Number.isFinite(Number(v[k]))?Number(v[k]):NaN;
    const t=number(ti),row=[t,...indices.map(k=>k<0?0:number(k))];
    if(v.length!==fields.length||!row.every(Number.isFinite)||t<=previous)throw Error('Check row '+(i+2)+'. Values must be finite and times must increase.');
    previous=t; return row;
  });
  if(!rows.length)throw Error('The CSV has no readings.');
  const start=rows[0][0];for(const r of rows)r[0]-=start;
  return {rows,name,measured:indices.map(i=>i>=0)};
}
function sample(clip,time){
  const rows=clip.rows;
  let low=0,high=rows.length-1;
  while(low<high){const mid=Math.floor((low+high)/2);if(rows[mid][0]<time)low=mid+1;else high=mid;}
  const b=rows[low],a=rows[Math.max(0,low-1)];
  const f=b===a?0:Math.min(1,Math.max(0,(time-a[0])/(b[0]-a[0])));
  return a.slice(1).map((v,i)=>v+(b[i+1]-v)*f);
}
const localBounds=surfaces.map(data=>{
  if(!data)return [];
  const lo=[Infinity,Infinity,Infinity],hi=scale(lo,-1);
  for(let i=0;i<data.length;i+=6)for(let j=0;j<3;j++){
    lo[j]=Math.min(lo[j],data[i+j]);hi[j]=Math.max(hi[j],data[i+j]);
  }
  return Array.from({length:8},(_,k)=>lo.map((x,j)=>k&(1<<j)?hi[j]:x));
});
function fit(){
  const lo=[Infinity,Infinity,Infinity],hi=scale(lo,-1);
  for(const clip of state.clips)for(let k=0;k<=24;k++){
    const frames=pose(sample(clip,state.duration*k/24));
    frames.forEach(({p,q},i)=>localBounds[i].forEach(corner=>{
      const v=add(p,rotate(q,corner));v.forEach((x,j)=>{lo[j]=Math.min(lo[j],x);hi[j]=Math.max(hi[j],x);});
    }));
  }
  state.camera.center=scale(add(lo,hi),.5);
  state.camera.span=1.16*Math.max(...sub(hi,lo));
}
function refreshClips(initial=0){
  state.playing=false;state.duration=Math.min(...state.clips.map(c=>c.rows.at(-1)[0]));
  state.time=Math.min(initial,state.duration);state.last=null;
  $('time').max=state.duration||1;$('time').disabled=!state.duration;$('play').disabled=!state.duration;
  state.clips.forEach((c,i)=>$('source'+i).textContent=c.name);
  const hand=MODEL.bones.findIndex(b=>b.name==='hand');
  state.trails=state.clips.map(c=>Array.from({length:101},(_,k)=>
    pose(sample(c,state.duration*k/100))[hand].p));
  fit();render();
}
function loadPreset(key){
  const p=presets[key];
  state.clips=[synthetic([0,0,40,32,0,0,0],'Synthetic reference reach'),synthetic(p.goal,'Synthetic movement')];
  $('patternTitle').textContent=p.name;$('patternText').textContent=p.text;
  $('status').textContent='';refreshClips(1.5);
}
function render(){
  const values=state.clips.map(c=>sample(c,state.time));
  state.panes.forEach((pane,i)=>{
    const frames=pose(values[i]);
    const trail=$('trail').checked&&state.duration
      ?state.trails[i].slice(0,1+Math.floor(100*state.time/state.duration)).concat([frames.at(-1).p]):[];
    pane.draw(frames,state.camera,$('muscles').checked,trail);
  });
  state.rows.forEach((row,j)=>row.forEach((cell,i)=>cell.textContent=state.clips[i].measured[j]?values[i][j].toFixed(1)+'°':'—'));
  $('time').value=state.time;$('clock').textContent=state.time.toFixed(1)+' / '+state.duration.toFixed(1)+' s';
  $('play').textContent=state.playing?'Ⅱ Pause':'▶ Play';
}
let animation=0;
function tick(now){
  if(!state.playing)return;
  if(state.last!==null)state.time=Math.min(state.duration,state.time+(now-state.last)/1000*state.speed);
  state.last=now;
  if(state.time>=state.duration)state.playing=false;
  render();if(state.playing)animation=requestAnimationFrame(tick);
}
function toggle(){
  cancelAnimationFrame(animation);
  if(!state.duration)return;
  state.playing=!state.playing;
  if(state.playing&&state.time>=state.duration)state.time=0;
  state.last=null;render();if(state.playing)animation=requestAnimationFrame(tick);
}
// Facing the subject, their right arm appears on the viewer's left.
let affectedFirst=false;
function orderPanels(firstAffected){
  affectedFirst=firstAffected;
  const first=firstAffected?1:0, second=1-first;
  $('panes').append($('panel'+first),$('panel'+second));
  const header=$('column0').parentElement;
  header.append($('column'+first),$('column'+second));
  for(const cells of state.rows)cells[0].parentElement.append(cells[first],cells[second]);
}
function init(){
  state.panes=[new ArmView($('canvas0'),false),new ArmView($('canvas1'),true)];
  for(const name of MODEL.joints){
    const row=$('readings').insertRow();row.insertCell().textContent=(name[0].toUpperCase()+name.slice(1)).replaceAll('_',' ');
    state.rows.push([row.insertCell(),row.insertCell()]);
  }
  for(const [name,angles] of Object.entries(cameras)){
    const button=document.createElement('button');button.textContent=name;button.setAttribute('aria-pressed',name==='Front');
    button.onclick=()=>{if(name==='Front'||name==='Back')orderPanels(name==='Back');state.view=name;[state.camera.yaw,state.camera.pitch]=angles;
      for(const b of $('views').children)b.setAttribute('aria-pressed',b===button);
      document.querySelectorAll('canvas').forEach(c=>{c.style.touchAction=name==='Orbit'?'none':'pan-y';c.style.cursor=name==='Orbit'?'grab':'default';});
      render();
    };$('views').append(button);
  }
  for(let i=0;i<2;i++){
    const file=$('file'+i);
    $('load'+i).onclick=()=>file.click();
    file.onchange=async()=>{
      const f=file.files[0];if(!f)return;
      try{
        const clip=parseCSV(await f.text(),f.name);state.clips[i]=clip;
        $('preset').value='custom';$('patternTitle').textContent='Recording comparison';
        $('patternText').textContent='Recordings are aligned at their first sample. The table shows interpolated angles at the selected time.';
        $('status').textContent='';refreshClips();
      }catch(e){$('status').textContent=e.message;}finally{file.value='';}
    };
    const canvas=$('canvas'+i);let pointer=null;
    canvas.onpointerdown=e=>{if(state.view==='Orbit'){pointer=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);}};
    canvas.onpointermove=e=>{if(pointer){state.camera.yaw+=(e.clientX-pointer[0])*.5;
      state.camera.pitch=Math.max(-89,Math.min(89,state.camera.pitch+(e.clientY-pointer[1])*.5));
      pointer=[e.clientX,e.clientY];render();}};
    canvas.onlostpointercapture=()=>pointer=null;
  }
  $('swap').onclick=()=>orderPanels(!affectedFirst);
  $('zoom').oninput=e=>{
    state.camera.zoom=Number(e.target.value);
    $('zoomText').textContent=state.camera.zoom.toFixed(2)+'\u00d7';
    render();
  };
  $('preset').onchange=e=>loadPreset(e.target.value);
  $('play').onclick=toggle;$('reset').onclick=()=>{state.time=0;state.playing=false;render();};
  $('time').oninput=e=>{state.time=Number(e.target.value);state.last=null;render();};
  $('speed').onchange=e=>state.speed=parseFloat(e.target.value);
  $('muscles').onchange=render;
  $('trail').onchange=render;
  document.onkeydown=e=>{if(e.code==='Space'&&e.target===document.body){e.preventDefault();toggle();}};
  loadPreset('full');window.addEventListener('resize',render);
}
try{init();}catch(e){$('status').textContent=e.message;console.error(e);}
