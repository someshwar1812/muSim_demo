// Quaternions follow the MuJoCo scalar-first convention.
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const scale=(a,k)=>a.map(v=>v*k);
const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>scale(a,1/(Math.hypot(...a)||1));
const rad=a=>a*Math.PI/180;
function multiply(a,b){
  const u=a.slice(1),v=b.slice(1);
  return [a[0]*b[0]-dot(u,v),...add(add(scale(v,a[0]),scale(u,b[0])),cross(u,v))];
}
function rotate(q,p){
  const u=q.slice(1), t=scale(cross(u,p),2);
  return add(p,add(scale(t,q[0]),cross(u,t)));
}
function pose(angles){
  const frames=[];
  for(const bone of MODEL.bones){
    const parent=frames[bone.parent] || {p:[0,0,0],q:[1,0,0,0]};
    let q=multiply(parent.q,bone.quat), p=add(parent.p,rotate(parent.q,bone.pos));
    for(const joint of bone.hinges){
      const half=rad(angles[joint.index])/2, pivot=add(p,rotate(q,joint.pivot));
      q=multiply(q,[Math.cos(half),...scale(joint.axis,Math.sin(half))]);
      p=sub(pivot,rotate(q,joint.pivot));
    }
    frames.push({p,q});
  }
  return frames;
}
function unpack(bone){
  const bytes=Uint8Array.from(atob(bone.mesh),c=>c.charCodeAt(0));
  const view=new DataView(bytes.buffer), values=[];
  for(let i=0;i<view.getUint32(80,true);i++){
    const start=84+i*50;
    const read=(offset)=>[0,4,8].map(k=>view.getFloat32(start+offset+k,true));
    const points=[12,24,36].map(k=>read(k).map((v,j)=>v*bone.scale[j]));
    const n=unit(cross(sub(points[1],points[0]),sub(points[2],points[0])));
    for(const p of points) values.push(...p,...n);
  }
  return new Float32Array(values);
}
const surfaces=MODEL.bones.map(b=>b.mesh?unpack(b):null);
function routes(frames){
  const vertices=[];
  for(const route of MODEL.routes){
    const points=route.map(([i,p])=>add(frames[i].p,rotate(frames[i].q,p)));
    const lengths=points.slice(1).map((p,i)=>Math.hypot(...sub(p,points[i])));
    const total=lengths.reduce((s,n)=>s+n,0);
    let traveled=0;
    for(let i=0;i<lengths.length;i++){
      if(lengths[i]<1e-7)continue;
      const d=sub(points[i+1],points[i]), axis=unit(d);
      const a=unit(cross(axis,Math.abs(axis[2])>.8?[1,0,0]:[0,0,1])), b=cross(axis,a);
      const sides=6, rings=[];
      for(const fraction of [0,.5,1]){
        const mid=add(points[i],scale(d,fraction));
        const thickness=.00065+.0022*Math.sin(Math.PI*(traveled+fraction*lengths[i])/total);
        rings.push(Array.from({length:sides},(_,j)=>{
          const t=j*2*Math.PI/sides,n=add(scale(a,Math.cos(t)),scale(b,Math.sin(t)));
          return [...add(mid,scale(n,thickness)),...n];
        }));
      }
      for(let k=0;k<2;k++)for(let j=0;j<sides;j++){
        const h=(j+1)%sides;
        for(const v of [rings[k][j],rings[k][h],rings[k+1][h],rings[k][j],rings[k+1][h],rings[k+1][j]]) vertices.push(...v);
      }
      traveled+=lengths[i];
    }
  }
  return new Float32Array(vertices);
}
class ArmView{
  constructor(canvas,mirror){
    this.canvas=canvas; this.mirror=mirror;
    const gl=this.gl=canvas.getContext('webgl',{alpha:true,antialias:true});
    if(!gl)throw Error('Enable WebGL in your browser to display the arm models.');
    const program=gl.createProgram();
    const vertex=`attribute vec3 point,normal;
      uniform vec4 quaternion; uniform vec3 position,center,right,up,eye; uniform vec2 zoom;
      uniform float mirror; varying float light;
      vec3 rot(vec3 p){return p+2.*cross(quaternion.yzw,cross(quaternion.yzw,p)+quaternion.x*p);}
      void main(){vec3 p=rot(point)+position-center; p.x*=mirror;
        vec3 n=rot(normal); n.x*=mirror;
        light=.48+.44*max(0.,dot(n,normalize(eye*.75+up*.65-right*.42)))+.12*max(0.,dot(n,up));
        gl_Position=vec4(dot(p,right)*zoom.x,dot(p,up)*zoom.y,-dot(p,eye)*2.,1.);}`;
    for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,
      'precision mediump float; varying float light;uniform vec3 color;void main(){gl_FragColor=vec4(color*light,1.);}']]){
      const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(program,s);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);gl.enable(gl.DEPTH_TEST);
    this.u=Object.fromEntries(['quaternion','position','center','right','up','eye','zoom','mirror','color'].map(n=>[n,gl.getUniformLocation(program,n)]));
    this.attributes=['point','normal'].map(n=>gl.getAttribLocation(program,n));
    this.meshes=surfaces.map(data=>{
      if(!data)return null;
      const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
      return {buffer,count:data.length/6};
    });
    this.muscleBuffer=gl.createBuffer();
    this.trailBuffer=gl.createBuffer();
  }
  draw(frames,camera,muscles,trail){
    const gl=this.gl,c=this.canvas,u=this.u,dpr=Math.min(devicePixelRatio,2);
    const w=Math.max(1,Math.round(c.clientWidth*dpr)), h=Math.max(1,Math.round(c.clientHeight*dpr));
    if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
    gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const yaw=rad(camera.yaw),pitch=rad(camera.pitch);
    const eye=[Math.sin(yaw)*Math.cos(pitch),-Math.cos(yaw)*Math.cos(pitch),Math.sin(pitch)];
    const right=[Math.cos(yaw),Math.sin(yaw),0],up=cross(eye,right);
    for(const [name,value] of Object.entries({eye,right,up,center:camera.center}))gl.uniform3fv(u[name],value);
    const visible=camera.span*Math.max(1,h/w)/(camera.zoom||1);
    gl.uniform2f(u.zoom,2*h/w/visible,2/visible);
    gl.uniform1f(u.mirror,this.mirror?-1:1);
    const paint=(buffer,count,q,p,color,mode=gl.TRIANGLES)=>{
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      this.attributes.forEach((loc,i)=>{gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,3,gl.FLOAT,false,24,12*i);});
      gl.uniform4fv(u.quaternion,q);gl.uniform3fv(u.position,p);gl.uniform3fv(u.color,color);
      gl.drawArrays(mode,0,count);
    };
    this.meshes.forEach((mesh,i)=>{if(mesh)paint(mesh.buffer,mesh.count,frames[i].q,frames[i].p,[.94,.84,.67]);});
    if(muscles){
      const data=routes(frames);
      gl.bindBuffer(gl.ARRAY_BUFFER,this.muscleBuffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
      paint(this.muscleBuffer,data.length/6,[1,0,0,0],[0,0,0],[.74,.29,.22]);
    }
    if(trail.length>1){
      gl.bindBuffer(gl.ARRAY_BUFFER,this.trailBuffer);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(trail.flatMap(p=>[...p,0,0,1])),gl.DYNAMIC_DRAW);
      paint(this.trailBuffer,trail.length,[1,0,0,0],[0,0,0],[.06,.60,.52],gl.LINE_STRIP);
    }
  }
}
