// Combat motes. WebGPU integrates three reusable families of trajectories once.
// Upload a single 256 x 144 float atlas to the existing WebGL2 depth/HDR pass.
// Unsupported adapters use analytic vertex trajectories, with no readbacks.
const XX=window.XX;
const COUNT=256, ROWS=48, LIMIT=12, SIZE=COUNT*ROWS*3*16;
const WGSL=`
@group(0) @binding(0) var<storage,read_write> paths: array<vec4<f32>>;
fn rand(x:f32)->f32 {return fract(sin(x*71.17+12.13)*13457.17);}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3<u32>){
 let i=id.x%256u;
 let kind=id.x/256u;
 let seed=f32(i)+f32(kind)*331.0;
 let angle=6.283185*rand(seed);
 let axis=vec3<f32>(cos(angle),0.0,sin(angle));
 var pos=axis*0.035;
 var vel=axis*(0.65+2.95*rand(seed+3.2));
 vel.y=rand(seed+7.5)*4.4-0.85;
 if(kind==1u){pos=axis*0.68;vel=axis*0.35;vel.y=1.1+rand(seed+1.3)*1.9;}
 if(kind==2u){vel*=1.32;}
 let dt=1.0/47.0;
 for(var k=0u;k<48u;k++){
   let t=f32(k)*dt;
   paths[(kind*48u+k)*256u+i]=vec4<f32>(pos,1.0-t);
   let curl=vec3<f32>(-pos.z,0.0,pos.x);
   var force=vec3<f32>(0.0,-4.6,0.0)-1.6*vel+curl*0.9;
   if(kind==1u){force=curl*6.0-pos*4.0-vel*1.6;force.y=0.6-vel.y*0.65;}
   if(kind==2u){force.y-=3.2;}
   vel+=force*dt;
   pos+=vel*dt;
 }
}`;
const VS=`
uniform vec4 fxOrigin[12],fxStyle[12];
uniform int fxBatch,fxAtlasOn;
uniform highp sampler2D fxAtlas;
uniform vec2 fxScreen;
out vec2 fxUV;out vec4 fxTint;
void main(){
 int b=gl_InstanceID/fxBatch,i=gl_InstanceID%fxBatch;
 vec4 emitter=fxOrigin[b],style=fxStyle[b];
 int kind=int(style.w);
 vec2 seed=hash22(vec2(float(i),float(kind)+.35));
 float age=emitter.w/(.58+.42*seed.y);
 if(age>=1.){gl_Position=vec4(2.,2.,2.,1.);fxTint=vec4(0.);fxUV=vec2(0.);return;}
 vec3 offset;
 if(fxAtlasOn==1){
   float f=age*47.;ivec2 at=ivec2(i,kind*48+min(46,int(f)));
   offset=mix(texelFetch(fxAtlas,at,0).xyz,texelFetch(fxAtlas,at+ivec2(0,1),0).xyz,fract(f));
 }else{
   float angle=seed.x*6.283185+(kind==1?age*3.:age*.36);
   float r=kind==1?.68:(.38+seed.y)*(1.-exp(-age*3.))*1.45;
   float y=kind==1?age*(1.55+seed.y):age*(seed.y*3.4-.6)-2.2*age*age;
   offset=vec3(cos(angle)*r,y,sin(angle)*r);
 }
 vec4 clip=uVP*vec4(emitter.xyz+offset,1.);
 vec2 corners[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),vec2(-1,-1),vec2(1,1),vec2(-1,1));
 fxUV=corners[gl_VertexID];
 float radius=clamp(fxScreen.y*(.012+.017*seed.x)/max(.2,clip.w),1.,8.);
 clip.xy+=fxUV*vec2(.72,1.55)*radius*2.*clip.w/fxScreen;
 gl_Position=clip;
 fxTint=vec4(style.rgb,(1.-smoothstep(.12,1.,age))*smoothstep(.1,1.,clip.w)*(.4+.6*seed.y));
}`;
const FS=`
uniform highp sampler2D uSceneD;
in vec2 fxUV;in vec4 fxTint;out vec4 o;
void main(){
 float d=dot(fxUV,fxUV);if(d>=1.)discard;
 float scene=texelFetch(uSceneD,ivec2(gl_FragCoord.xy),0).r;
 if(gl_FragCoord.z>scene+.000002)discard;
 float f=(exp(-d*5.)+.42*exp(-d*25.))*fxTint.a;
 o=vec4(f*(fxTint.rgb+vec3(.35)*exp(-d*14.)),0.);
}`;
let prog,atlas,ready=false,backend='WebGL2',reason='',drawn=0;
const active=[],origins=new Float32Array(LIMIT*4),styles=new Float32Array(LIMIT*4);
const colors={fire:[1,.32,.07],water:[.24,.68,1],wood:[.3,1,.48],metal:[1,.83,.4],earth:[1,.62,.25],lightning:[.66,.42,1]};
let attempted=false;
async function prepare(){
 attempted=true;
 if(!window.isSecureContext||!navigator.gpu){reason='unavailable';return;}
 let device,output,readback;
 try{
  const adapter=await navigator.gpu.requestAdapter();
  if(!adapter){reason='no adapter';return;}
  device=await adapter.requestDevice();
  const module=device.createShaderModule({code:WGSL});
  const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
  device.pushErrorScope('validation');
  output=device.createBuffer({size:SIZE,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
  readback=device.createBuffer({size:SIZE,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:output}}]});
  const enc=device.createCommandEncoder(),pass=enc.beginComputePass();
  pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(3*COUNT/64);pass.end();
  enc.copyBufferToBuffer(output,0,readback,0,SIZE);device.queue.submit([enc.finish()]);
  const err=await device.popErrorScope();if(err)throw Error(err.message);
  await readback.mapAsync(GPUMapMode.READ);
  const data=new Float32Array(readback.getMappedRange());
  if(data[3]!==1||!data.every(Number.isFinite)||gl.isContextLost())throw Error('Invalid particle atlas');
  atlas=XX.makeTex(COUNT,ROWS*3,gl.RGBA32F,gl.RGBA,gl.FLOAT,data,gl.NEAREST);
  readback.unmap();
  if(!atlas||gl.isContextLost())throw Error('Texture unavailable');
  ready=true;backend='WebGPU';
 }catch(e){reason=String(e.message||e);}
 finally{readback?.destroy();output?.destroy();device?.destroy();}
}
XX.onReady(()=>{
 prog=program(VS,FS,'combatMotes');
 gl.useProgram(prog);gl.uniform1i(prog.u('fxAtlas'),7);
 if(qName!=='low')prepare();
});
function emit(p,y,kind,color){
 if(!prog||!p||XX.state!=='play')return;
 if(active.length>=LIMIT)active.shift();
 active.push({x:p.x,y:(p.y||0)+y,z:p.z,start:XX.time,kind,color});
}
XX.on('skillCast',(sk,slot)=>emit(S.player,slot==='buff'?.16:1,slot==='buff'?1:0,colors[sk.element]||[.32,.93,1]));
XX.on('enemyHit',(e,amount,crit)=>{if(amount>0)emit(e,(e.h||1.6)*.55,2,crit?[1,.64,.15]:[.44,.8,1]);});
XX.on('state',s=>{if(s==='title')active.length=0;});
XX.reg('drawFxLate',()=>{
 drawn=0;
 if(prog&&!attempted&&qName!=='low')prepare();
 if(!prog||!active.length)return;
 const q=XX.atmo.quality(),batch=[16,48,128,256][q];
 let n=0;
 for(let j=active.length-1;j>=0;j--){
  const e=active[j],age=(XX.time-e.start)/[.76,1.35,.48][e.kind];
  if(age>=1||age<0){active.splice(j,1);continue;}
  if(n>=[3,6,10,LIMIT][q])continue;
  const k=n++*4;origins[k]=e.x;origins[k+1]=e.y;origins[k+2]=e.z;origins[k+3]=age;
  styles.set(e.color,k);styles[k+3]=e.kind;
 }
 if(!n)return;
 gl.useProgram(prog);setCommon(prog);
 gl.uniform4fv(prog.u('fxOrigin[0]'),origins);gl.uniform4fv(prog.u('fxStyle[0]'),styles);
 gl.uniform2f(prog.u('fxScreen'),rndW(),rndH());
 gl.uniform1i(prog.u('fxAtlasOn'),ready?1:0);gl.uniform1i(prog.u('fxBatch'),batch);
 XX.bindTex(ready?atlas:SF.ct,7);
 gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.ONE,gl.ONE,gl.ZERO,gl.ONE);
 gl.bindVertexArray(emptyVAO);drawn=n*batch;
 gl.drawArraysInstanced(gl.TRIANGLES,0,6,drawn);stats.draws++;
},'combatMotes');
XX.gpuFx={status:()=>({backend,reason,drawn,active:active.length})};
