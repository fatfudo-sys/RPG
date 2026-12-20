// Combat & Xianxia motes. WebGPU integrates 8 reusable trajectory families once.
// Upload a single 256 x 384 float atlas to the existing WebGL2 depth/HDR pass.
// Unsupported adapters use analytic vertex trajectories, with no readbacks.
// Families: 0 burst, 1 qi-spiral, 2 heavy-hit, 3 petals/talismans,
//           4 alchemy-embers, 5 sword-qi, 6 boss-miasma, 7 leyline-dust
const XX=window.XX;
const COUNT=256, ROWS=48, KINDS=8, LIMIT=16, SIZE=COUNT*ROWS*KINDS*16;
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
 if(kind==1u){pos=axis*(1.2+rand(seed+2.1)*1.4);vel=-axis*0.8;vel.y=0.9+rand(seed+1.3)*1.6;}
 else if(kind==2u){vel*=1.32;}
 else if(kind==3u){pos=axis*(0.4+rand(seed+4.1)*1.8)+vec3<f32>(0.0,rand(seed+5.2)*1.6,0.0);vel=axis*(0.5+rand(seed+6.3)*0.9);vel.y=0.6+rand(seed+8.4)*1.1;}
 else if(kind==4u){pos=axis*(0.15+rand(seed+2.9)*0.55);vel=axis*(0.2+rand(seed+4.4)*0.55);vel.y=1.6+rand(seed+9.1)*2.4;}
 else if(kind==5u){let fwd=vec3<f32>(cos(angle),0.0,sin(angle));pos=fwd*0.2;vel=fwd*(3.4+rand(seed+3.7)*3.2)+vec3<f32>(0.0,(rand(seed+7.1)-0.5)*1.8,0.0);}
 else if(kind==6u){pos=axis*(0.45+rand(seed+5.5)*1.1);vel=axis*(0.25+rand(seed+2.3)*0.45);vel.y=0.7+rand(seed+1.9)*1.3;}
 else if(kind==7u){pos=axis*(0.5+rand(seed+8.2)*3.2)+vec3<f32>(0.0,rand(seed+1.7)*2.2,0.0);vel=axis*0.12;vel.y=0.35+rand(seed+3.5)*0.65;}
 let dt=1.0/47.0;
 for(var k=0u;k<48u;k++){
   let t=f32(k)*dt;
   paths[(kind*48u+k)*256u+i]=vec4<f32>(pos,1.0-t);
   let curl=vec3<f32>(-pos.z,0.0,pos.x);
   var force=vec3<f32>(0.0,-4.6,0.0)-1.6*vel+curl*0.9;
   if(kind==1u){force=curl*6.8-pos*4.5-vel*1.7;force.y=0.85-vel.y*0.65;}
   else if(kind==2u){force.y-=3.2;}
   else if(kind==3u){force=curl*1.8-vel*1.1+vec3<f32>(sin(t*12.0+seed)*1.2,0.35-vel.y*0.8,cos(t*10.0+seed)*1.2);}
   else if(kind==4u){force=curl*2.6-vel*0.85+vec3<f32>(0.0,2.2,0.0);}
   else if(kind==5u){force=-vel*2.4+curl*1.2+vec3<f32>(0.0,-0.4,0.0);}
   else if(kind==6u){force=curl*4.4-pos*1.6-vel*1.2+vec3<f32>(0.0,1.2,0.0);}
   else if(kind==7u){force=curl*0.55+vec3<f32>(sin(t*5.0+seed)*0.25,0.22-vel.y*0.45,cos(t*5.0+seed)*0.25);}
   vel+=force*dt;
   pos+=vel*dt;
 }
}`;
const VS=`
uniform vec4 fxOrigin[16],fxStyle[16];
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
   float angle=seed.x*6.283185;
   if(kind==1){float a=angle+age*4.6;float r=mix(1.75,.12,age)*(.55+.65*seed.y);offset=vec3(cos(a)*r,age*(1.6+seed.y),sin(a)*r);}
   else if(kind==3){float a=angle+age*1.4;float r=(.5+1.8*seed.y)*(1.+.25*sin(age*6.+seed.x*10.));offset=vec3(cos(a)*r,seed.x*.8+age*(1.2+seed.y)-.4*age*age,sin(a)*r);}
   else if(kind==4){float a=angle+age*2.2;float r=(.25+.65*seed.y)*(1.+age*.6);offset=vec3(cos(a)*r,age*(2.4+seed.y*1.8),sin(a)*r);}
   else if(kind==5){float r=(.3+seed.y*2.4)*age*(1.4-.4*age);offset=vec3(cos(angle)*r,(seed.y-.5)*1.2*age,sin(angle)*r);}
   else if(kind==6){float a=angle+age*3.2;float r=(.5+1.1*seed.y)*(1.+.4*age);offset=vec3(cos(a)*r,age*(1.4+seed.y*1.3),sin(a)*r);}
   else if(kind==7){float a=angle+age*.6;float r=.8+seed.y*3.2;offset=vec3(cos(a)*r,seed.x*1.6+age*(.8+.7*seed.y),sin(a)*r);}
   else{float a=angle+age*.36;float r=(.38+seed.y)*(1.-exp(-age*3.))*1.45;float y=age*(seed.y*3.4-.6)-2.2*age*age;offset=vec3(cos(a)*r,y,sin(a)*r);}
 }
 vec4 clip=uVP*vec4(emitter.xyz+offset,1.);
 vec2 corners[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),vec2(-1,-1),vec2(1,1),vec2(-1,1));
 fxUV=corners[gl_VertexID];
 float sz=kind==7?.009:kind==6?.024:kind==3?.018:.012;
 float radius=clamp(fxScreen.y*(sz+.016*seed.x)/max(.2,clip.w),1.,kind==6?14.:10.);
 vec2 shape=kind==5?vec2(.52,2.2):kind==3?vec2(1.15,.72):kind==6?vec2(1.25,1.25):vec2(.72,1.55);
 clip.xy+=fxUV*shape*radius*2.*clip.w/fxScreen;
 gl_Position=clip;
 float fadeIn=smoothstep(0.,.1,age);
 float fadeOut=1.-smoothstep(.18,1.,age);
 float alpha=(kind==7?.55:kind==6?.48:1.)*fadeIn*fadeOut*smoothstep(.1,1.,clip.w)*(.42+.58*seed.y);
 fxTint=vec4(style.rgb,alpha);
}`;
const FS=`
uniform highp sampler2D uSceneD;
in vec2 fxUV;in vec4 fxTint;out vec4 o;
void main(){
 float d=dot(fxUV,fxUV);if(d>=1.)discard;
 float scene=texelFetch(uSceneD,ivec2(gl_FragCoord.xy),0).r;
 if(gl_FragCoord.z>scene+.000002)discard;
 float f=(exp(-d*4.5)+.48*exp(-d*24.))*fxTint.a;
 vec3 hdr=fxTint.rgb*1.9+vec3(.65)*exp(-d*16.);
 o=vec4(min(hdr,vec3(4.5))*f,0.);
}`;
let prog,atlas,ready=false,backend='WebGL2',reason='',drawn=0;
const active=[],origins=new Float32Array(LIMIT*4),styles=new Float32Array(LIMIT*4);
const DURS=[.76,1.35,.48,1.8,1.4,.65,1.6,2.2];
const colors={
  physical:[1,.9,.72], metal:[1,.85,.42], wood:[.32,1,.52], water:[.24,.72,1],
  fire:[1,.36,.08], earth:[1,.64,.26], ice:[.62,.92,1], lightning:[.72,.46,1],
  holy_zen:[1,.86,.38], poison_yin:[.58,.96,.38], lilac:[.9,.68,1], gold:[1,.82,.28], crimson:[.95,.22,.28]
};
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
  pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(KINDS*COUNT/64);pass.end();
  enc.copyBufferToBuffer(output,0,readback,0,SIZE);device.queue.submit([enc.finish()]);
  const err=await device.popErrorScope();if(err)throw Error(err.message);
  await readback.mapAsync(GPUMapMode.READ);
  const data=new Float32Array(readback.getMappedRange());
  if(data[3]!==1||!data.every(Number.isFinite)||gl.isContextLost())throw Error('Invalid particle atlas');
  atlas=XX.makeTex(COUNT,ROWS*KINDS,gl.RGBA32F,gl.RGBA,gl.FLOAT,data,gl.NEAREST);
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
function emit(p,y,kind,color,durScale){
 if(!prog||!p||XX.state!=='play')return;
 const k=Math.max(0,Math.min(KINDS-1,kind|0));
 const col=Array.isArray(color)?color:(colors[color]||[.36,.92,1]);
 if(active.length>=LIMIT)active.shift();
 active.push({x:p.x,y:(p.y||0)+(y||0),z:p.z,start:XX.time,kind:k,color:col,dur:DURS[k]*(durScale||1)});
}
XX.on('skillCast',(sk,slot)=>emit(S.player,slot==='buff'?.16:1,slot==='buff'?1:(sk.element==='fire'?4:sk.element==='metal'?5:0),colors[sk.element]||[.32,.93,1]));
XX.on('enemyHit',(e,amount,crit)=>{if(amount>0)emit(e,(e.h||1.6)*.55,crit?5:2,crit?[1,.72,.2]:[.44,.84,1]);});
XX.on('state',s=>{if(s==='title')active.length=0;});
XX.reg('drawFxLate',()=>{
 drawn=0;
 if(prog&&!attempted&&qName!=='low')prepare();
 if(!prog||!active.length)return;
 const q=XX.atmo.quality(),batch=[16,48,128,256][q];
 const maxE=[3,6,12,LIMIT][q];
 let n=0;
 for(let j=active.length-1;j>=0;j--){
  const e=active[j],age=(XX.time-e.start)/(e.dur||DURS[e.kind]||1);
  if(age>=1||age<0){active.splice(j,1);continue;}
  if(n>=maxE)continue;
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
XX.gpuFx={emit,colors,kinds:KINDS,status:()=>({backend,reason,drawn,active:active.length,kinds:KINDS})};
