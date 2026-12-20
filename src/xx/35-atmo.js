// 35-atmo.js — 雲夢仙途 atmosphere: light/sky palette, layered mist, cloud sea, ambient life, post-processing.
// Public API: XX.atmo (see docs/modules/atmo.md). Engine-side shader edits are marked [XX atmo] in src/engine.html.
const XX = window.XX;
if (!XX) return;
const A = XX.atmo = XX.atmo || {};
const W = XX.world || {};
const CS = W.cloudSea || { y: -12, thickness: 14 };
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ------------------------------------------------------------------ configuration
const DEF = {
  enabled: true,        // master switch for the light/fog grade (false = engine's analytic sky)
  sky: 1,               // 0..1 painted-sky amount
  fog: 1.08,            // aerial-perspective density multiplier
  mist: 1.45,           // height-mist density multiplier  [visual] default morning moved toward the 'mist' preset
  mistFalloff: 20,      // metres for the height mist to thin by 1/e above the cloud top
  cloudSea: 1,          // 0 = off, 1 = on (opacity multiplier)
  seaTex: false,        // [perf] cloud-sea value noise from the baked lattice texture instead of ALU hash12 (see SEA_FS).
                        // Off by default: 17 % SLOWER on SwiftShader (the only GL measured); expected faster on real
                        // GPUs (1 texelFetch vs 4 hash12) — flip with XX.atmo.set({seaTex:true}) to A/B on hardware.
  wisps: 1.0,           // mid-height drifting mist banks, 0..1.5
  wispY: 22,            // metres above the cloud top
  post: true,           // whole post chain
  bloom: .5,            // bloom strength (0 = off)
  bloomThresh: .80,     // bright-pass threshold (display space)
  contact: .82,         // screen-space ambient occlusion, high / ultra (0 disables)
  grade: 1,             // colour-grade amount 0..1
  sat: 1.06,            // extra saturation multiplier
  exposure: 1.04,
  film: true,           // ACES approximation, with float scene targets when supported
  dof: 1,               // 0 off / 1 subtle / 2 portrait
  vignette: .32,
  shafts: .68,           // sun glow / light shafts strength (high+ quality only)
  shockwave: true,       // screen-space shockwave refraction & chromatic aberration
  petals: 1, motes: 1, birds: 1, leaves: 1, fallMist: 1,   // ambient life densities 0..2
  cloud: .44,           // sky cloud cover (S.cloud)
  cycle: false,         // slow day cycle
  cycleSpeed: .25       // game hours per real minute while cycle is on
};
const cfg = A.cfg = Object.assign({}, DEF, A.cfg || null);

// ------------------------------------------------------------------ palettes (display-referred RGB)
// t = hour. zen/hor/horSun: sky + fog colours. sun: direct light (moon at night). amb: ambient. mist: height mist / cloud sea.
// fogK, mistK: density multipliers. lamp: 0..1 "lanterns should be lit". sat/warm: grade modifiers.
const K = (t, name, zen, hor, horSun, sun, amb, mist, fogK, mistK, lamp, sat) => ({ t, name, zen, hor, horSun, sun, amb, mist, fogK, mistK, lamp, sat });
const NIGHT = ['night', [.030, .055, .125], [.110, .165, .280], [.155, .210, .340], [.36, .46, .72], [.150, .205, .330], [.200, .255, .390], .9, 1.15, 1, .9];
const KEYS = [
  K(0, ...NIGHT),
  K(4.7, ...NIGHT),
  K(6.3, 'dawn', [.34, .44, .64], [.86, .70, .68], [.97, .73, .54], [.98, .64, .45], [.43, .42, .53], [.82, .72, .75], 1.15, 1.35, .55, .96),
  K(8.5, 'morning', [.37, .64, .75], [.82, .87, .82], [.99, .88, .68], [1.04, .89, .66], [.44, .54, .59], [.92, .925, .89], 1, 1, 0, 1),
  K(12.5, 'day', [.32, .58, .79], [.77, .86, .88], [.90, .90, .82], [1.0, .95, .84], [.46, .56, .63], [.87, .91, .93], .85, .8, 0, 1),
  K(15.8, 'afternoon', [.34, .57, .75], [.81, .85, .80], [.97, .87, .68], [1.04, .88, .66], [.45, .53, .60], [.88, .89, .86], .95, .9, 0, 1),
  K(17.7, 'dusk', [.31, .36, .60], [.88, .66, .56], [.98, .62, .38], [.97, .66, .47], [.40, .40, .54], [.84, .70, .68], 1.1, 1.2, .7, .94),
  K(19.3, ...NIGHT),
  K(24, ...NIGHT)
];
A.keys = KEYS;
const PRESETS = A.presets = {
  dawn: { tod: 6.35 }, morning: { tod: 8.5 }, day: { tod: 11.5 }, dusk: { tod: 17.65 }, night: { tod: 22.5 },
  mist: { tod: 7.6, fog: 1.7, mist: 2.6, wisps: 1.3, cloud: .72, bloom: .6 }
};
const PAL = A.palette = { zen: [0, 0, 0], hor: [0, 0, 0], horSun: [0, 0, 0], sun: [0, 0, 0], amb: [0, 0, 0], mist: [0, 0, 0], disk: [0, 0, 0], fogK: 1, mistK: 1, lamp: 0, sat: 1, night: 0 };
const XA4 = [CS.y, 0, .05, 0];
const l3 = (o, a, b, t) => { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; };
function palAt(tod) {
  tod = ((tod % 24) + 24) % 24;
  let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1].t <= tod) i++;
  const a = KEYS[i], b = KEYS[i + 1]; let t = clamp((tod - a.t) / Math.max(b.t - a.t, 1e-4), 0, 1); t = t * t * (3 - 2 * t);
  l3(PAL.zen, a.zen, b.zen, t); l3(PAL.hor, a.hor, b.hor, t); l3(PAL.horSun, a.horSun, b.horSun, t);
  l3(PAL.sun, a.sun, b.sun, t); l3(PAL.amb, a.amb, b.amb, t); l3(PAL.mist, a.mist, b.mist, t);
  PAL.fogK = a.fogK + (b.fogK - a.fogK) * t; PAL.mistK = a.mistK + (b.mistK - a.mistK) * t;
  PAL.lamp = a.lamp + (b.lamp - a.lamp) * t; PAL.sat = a.sat + (b.sat - a.sat) * t;
  return PAL;
}
// A 6-minute front independent of the day/night clock. Preserve the time preset
// as the baseline so "mist" and forest lighting still stack with the weather.
const fronts = { clear: [-.31,-.32], cloudy: [.32,.18], fog: [.12,1.3] };
const wx = { mode:'auto', clock:0, cover:0, haze:0 };
function weatherTick(dt, snap) {
  const dynamic = wx.mode === 'auto';
  if (dynamic) wx.clock = (wx.clock + dt) % 360;
  const phase = wx.clock * Math.PI / 180;
  const front = fronts[wx.mode];
  const c = dynamic ? .29*Math.sin(phase) : front[0];
  const h = dynamic ? .85*Math.pow(Math.max(0,-Math.sin(phase*2)),2)+.22*Math.sin(phase) : front[1];
  const t = snap ? 1 : 1-Math.exp(-dt*.52);
  wx.cover += (c-wx.cover)*t;
  wx.haze += (h-wx.haze)*t;
  S.cloud = clamp(cfg.cloud + wx.cover, 0, 1);
}
A.weather = function(mode, snap=false) {
  if (mode !== 'auto' && !Object.prototype.hasOwnProperty.call(fronts,mode)) return false;
  wx.mode = mode;
  weatherTick(0,snap);
  return true;
};
const SUNV = [0, 0, 0];
function gradeLight(L) {
  const p = palAt(S.tod), sy = L.sunDir[1], night = L.night || 0;
  // direct light keeps the engine's sun/moon hand-over envelope
  const k = sy > -.035 ? sst(-.05, .07, sy) : sst(-.02, -.16, sy);
  SUNV[0] = p.sun[0] * k; SUNV[1] = p.sun[1] * k; SUNV[2] = p.sun[2] * k;
  const sk = sst(-.05, .07, sy);
  PAL.disk[0] = Math.min(1, p.sun[0]) * sk; PAL.disk[1] = Math.min(1, p.sun[1] * .96) * sk; PAL.disk[2] = Math.min(1, p.sun[2] * .9) * sk;
  PAL.night = night;
  L.sun = SUNV; L.amb = p.amb; L.hor = p.hor; L.horSun = p.horSun; L.zen = p.zen; L.disk = PAL.disk; L.mist = p.mist;
  L.fogK = (L.fogK == null ? 1 : L.fogK) * cfg.fog * p.fogK;
  XA4[0] = CS.y + 3; XA4[1] = .011 * cfg.mist * p.mistK; XA4[2] = 1 / Math.max(4, cfg.mistFalloff); XA4[3] = clamp(cfg.sky, 0, 1);
  L.xa = XA4;
  const shelter = clamp(wx.cover*1.4 + wx.haze*.16,0,.68);
  for(let i=0;i<3;i++){ SUNV[i]*=1-shelter; PAL.disk[i]*=1-shelter; }
  L.fogK *= 1 + .68*wx.haze;
  XA4[1] *= 1 + wx.haze;
  // [XX route] 青冥林 mood (docs/modules/route.md §6.3): under the canopy the air thickens, the sun dims, the shade turns blue-green
  const fm = FOREST.k;
  if (fm > .002) {
    L.fogK *= 1 + .8 * fm; XA4[1] *= 1 + .6 * fm;
    SUNV[0] *= 1 - .22 * fm; SUNV[1] *= 1 - .18 * fm; SUNV[2] *= 1 - .2 * fm;
    AMBV[0] = p.amb[0] * (1 - .16 * fm); AMBV[1] = p.amb[1] * (1 + .04 * fm); AMBV[2] = p.amb[2] * (1 - .04 * fm); L.amb = AMBV;
  }
  A.lamp = p.lamp; A.night = night; A.forest = fm;
}
const AMBV = [0, 0, 0];
const FOREST = { k: 0, t: 0, acc: 1 };
function forestTick(dt) {
  const RWd = XX.route && XX.route.world; if (!RWd || !RWd.forestMask || typeof S === 'undefined' || !S.cam) return;
  FOREST.acc += dt;
  if (FOREST.acc >= .2) { FOREST.acc = 0; const c = S.cam.pos; let m = 0; try { m = RWd.forestMask(c[0], c[2]) * .6 + RWd.forestMask(c[0] + 6, c[2]) * .1 + RWd.forestMask(c[0] - 6, c[2]) * .1 + RWd.forestMask(c[0], c[2] + 6) * .1 + RWd.forestMask(c[0], c[2] - 6) * .1; } catch (e) { m = 0; } FOREST.t = m > 0 ? Math.min(1, m * 1.25) : 0; }
  FOREST.k += (FOREST.t - FOREST.k) * (1 - Math.exp(-dt * .9));
}
{
  const prev = window.XX_light;
  window.XX_light = function atmoLight(L) {
    if (typeof prev === 'function') prev(L);
    if (!cfg.enabled) { if (L.xa) L.xa[3] = 0, L.xa[1] = 0; return; }
    gradeLight(L);
  };
}
A.lamp = 0; A.night = 0;

// ------------------------------------------------------------------ API
A.set = function (o) {
  if (!o) return cfg;
  try { if ('film' in o || 'post' in o || 'enabled' in o) SF.failedHDR = false; } catch (e) { /* [fix] a transient HDR failure is retried when the player touches film/post */ }
  for (const k in o) {
    if (k === 'tod') { const h = +o.tod; if (isFinite(h)) setTod(h); continue; }
    if (!(k in DEF)) continue;
    const d = DEF[k], v = o[k];
    if (typeof d === 'boolean') cfg[k] = !!v; else if (isFinite(+v)) cfg[k] = +v;
  }
  applyCfg();
  return cfg;
};
A.get = () => Object.assign({ tod: S.tod, preset: A.current }, cfg);
A.preset = function (name) {
  const p = PRESETS[name]; if (!p) return false;
  // a preset resets the weather knobs it may touch, then applies its own
  cfg.fog = DEF.fog; cfg.mist = DEF.mist; cfg.wisps = DEF.wisps; cfg.cloud = DEF.cloud; cfg.bloom = DEF.bloom;
  A.current = name; A.set(p);
  XX.emit('atmoPreset', name);
  return true;
};
A.current = 'morning';
// [integration] the engine auto-quality (AQ.lvl 0..4, frame-time driven) lowers the effective tier too:
// lvl >= 2 drops one tier (no shafts), lvl >= 4 drops to the 'low' tier (single cloud step, one bloom level, 50 % sprites).
A.quality = () => { const q = typeof qName === 'string' ? qName : 'med'; let t = q === 'low' ? 0 : q === 'med' ? 1 : q === 'high' ? 2 : 3; try { const l = AQ.on ? AQ.lvl : 0; if (l >= 4) t = 0; else if (l >= 2) t = Math.max(0, Math.min(t, 2) - 1); } catch (e) { /* no AQ */ } return t; };
function setTod(h) {
  h = ((h % 24) + 24) % 24;
  try { if (XX.debug && XX.debug.setTod) XX.debug.setTod(h); else S.tod = h; } catch (e) { S.tod = h; }
}
function applyCfg() {
  S.cloud = clamp(cfg.cloud + wx.cover, 0, 1);
  S.todFlow = !!cfg.cycle; if (cfg.cycle) S.todSp = clamp(cfg.cycleSpeed, 0, 30);
}

// ------------------------------------------------------------------ GL resources
const G = { ok: false, sea: null, spr: null, post: null };
const FSVS = `layout(location=0) in vec2 aP;out vec2 vNdc;void main(){vNdc=aP;gl_Position=vec4(aP,1.,1.);}`;
const LIN = `float xaLin(float d){return 2.*.08*5000./(5000.08-(d*2.-1.)*4999.92);}`;

// ---- cloud sea + mid-height mist banks: one fullscreen ray/plane pass on the canvas, soft depth fade against the scene
// [perf] optional (cfg.seaTex): value noise from a baked 256x256 lattice texture (each texel holds its 4 cell corners;
// one texelFetch + the usual smoothstep mix in full precision) instead of 4 hash12 per vnoise (~60-80 vnoise per sea
// pixel). Same octaves, rotations, weights and thresholds; only the lattice values differ from hash12.
const XAVN_TEX = `uniform highp sampler2D xaNz;
float xaVN(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);vec4 h=texelFetch(xaNz,ivec2(i)&255,0);
 return mix(mix(h.x,h.y,u.x),mix(h.z,h.w,u.x),u.y);}`;
const XAVN_ALU = `float xaVN(vec2 p){return vnoise(p);}`;
const SEA_FS = `in vec2 vNdc;out vec4 o;uniform mat4 uInvVP;uniform highp sampler2D uSceneD;
uniform vec4 xaC;uniform vec4 xaD;uniform vec3 xaFwd;   // xaC: top y, thickness, opacity, quality  xaD: wisp y, wisp amount, time, -
${LIN}
@XAVN@
float xaF(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*xaVN(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.1;a*=.5;}return s/.9375;}
float xaH(vec2 p){vec2 w=uWind.xy*xaD.z;float big=xaF(p*.0042+w*.008+1.3);float n=big*.50+xaF(p*.0125-w*.016+3.7)*.32+xaF(p*.043+w*.03+9.1)*.18;
 float h=smoothstep(.24,.74,n);return h*h*(1.6-.6*h)+.10*smoothstep(.55,.8,big);}   // [visual] puffier tops: broad banks with rounded cauliflower heads
vec3 xaHz(vec3 rd){float sw=pow(clamp(dot(normalize(rd.xz+1e-5),normalize(uSunDir.xz+1e-5))*.5+.5,0.,1.),2.5);return mix(uHor,uHorSun,sw);}
// World-space slabs. Clip against the opaque scene before marching and integrate
// front to back with Beer-Lambert transmittance. rgb is premultiplied throughout.
uniform vec2 xaWeather; // cloud cover, valley haze multiplier
float xaNoise3(vec3 p){
 float k=floor(p.y),f=fract(p.y);vec2 q=p.xz+k*vec2(37.,17.);
 return mix(xaVN(q),xaVN(q+vec2(37.,17.)),f*f*(3.-2.*f));
}
float xaDensity(vec3 p,float cover){
 float profile=smoothstep(0.,.24,p.y)*(1.-smoothstep(.58,1.,p.y));
 vec3 q=p*vec3(1.,2.1,1.);
 float n=xaNoise3(q)*.71+xaNoise3(q*2.73+7.2)*.29;
 return profile*smoothstep(.58-.34*cover,.88-.32*cover,n);
}
vec4 xaBank(vec3 rd,float ts,float base,float height,bool high,vec3 hz){
 float reach=high?1900.:390.;
 float slope=abs(rd.y)<.00001?.00001:rd.y;
 vec2 cut=(vec2(base,base+height)-uCam.y)/slope;
 float lo=max(min(cut.x,cut.y),high?1.:10.);
 float hi=min(max(cut.x,cut.y),min(ts,reach));
 if(hi<=lo)return vec4(0.);
 int count=xaC.w>2.5?12:7;
 float stride=(hi-lo)/float(count);
 float jitter=.15+.7*hash12(gl_FragCoord.xy);
 vec3 scale=vec3(high?.005:.014,1./height,high?.005:.014);
 vec3 drift=vec3(uWind.x,0.,uWind.y)*xaD.z*(high?.009:.016);
 float cover=high?xaWeather.x:clamp(.32+.22*xaWeather.y,0.,1.);
 float k=high?.021*xaWeather.x:.008*xaD.y*xaWeather.y;
 float forward=pow(max(dot(rd,uL),0.),8.);
 vec4 sum=vec4(0.);
 for(int i=0;i<12;i++){
  if(i>=count||sum.a>.975)break;
  float t=lo+(float(i)+jitter)*stride;
  vec3 p=(uCam+rd*t-vec3(0.,base,0.))*scale+drift;
  float rho=xaDensity(p,cover)*(1.-smoothstep(.65*reach,reach,t));
  if(rho<.002)continue;
  float shadow=xaDensity(p+uL*scale*(height*.32),cover);
  float light=exp(-shadow*1.9);
  vec3 col=uAmb*(.7+.42*p.y)+uSunC*light*(.44+.45*forward);
  col=mix(col,high?hz:uXAMist,high?.22:.52);
  float a=(1.-exp(-k*rho*stride))*(1.-sum.a);
  sum+=vec4(col,1.)*a;
 }
 return sum*xaC.z;
}
void main(){vec4 pf=uInvVP*vec4(vNdc,1.,1.);vec3 rd=normalize(pf.xyz/pf.w-uCam);
 float dep=texelFetch(uSceneD,ivec2(gl_FragCoord.xy),0).r;
 float ts=dep>=.99999?1e6:xaLin(dep)/max(dot(rd,xaFwd),.05);
 float top=xaC.x,th=xaC.y;vec4 acc=vec4(0.);vec3 hz=xaHz(rd);
 if(uCam.y>top){
  if(rd.y<-1e-4){float t0=(top-uCam.y)/rd.y;
   if(t0<ts){float inv=1./max(-rd.y,.10);vec3 p=uCam+rd*t0;float h=xaH(p.xz);float t1=t0+(1.-h)*th*.9*inv;
    if(xaC.w>.5){p=uCam+rd*t1;h=xaH(p.xz);t1=t0+(1.-h)*th*.9*inv;p=uCam+rd*t1;h=mix(h,xaH(p.xz),.5);t1=t0+(1.-h)*th*.9*inv;}
    p=uCam+rd*t1;
    float a=1.-exp(-max(ts-t1,0.)*.11);
    float diff=.5;
    if(xaC.w>.5){float e=5.;float hx=xaH(p.xz+vec2(e,0.)),hz2=xaH(p.xz+vec2(0.,e));
     vec3 N=normalize(vec3((h-hx)*th*7.,e,(h-hz2)*th*7.));diff=clamp(dot(N,uL)*.5+.5,0.,1.);diff=mix(diff,diff*diff*(3.-2.*diff),.6);}
    float ao=mix(.40,1.,smoothstep(.0,.85,h));
    vec3 alb=mix(uXAMist,vec3(1.),.45);
    vec3 col=alb*(uAmb*mix(vec3(.84,.92,1.06),vec3(1.06),ao)*(.62+.44*ao)+uSunC*(.06+.74*diff)*ao);
    float mu=max(dot(rd,uSunDir),0.);col+=uSunC*(pow(mu,6.)*.16*h+pow(mu,2.)*.10*smoothstep(.55,1.,h))*(1.-uNight);
    col=min(col,vec3(1.04));
    float f=1.-exp(-t1*.0011);col=mix(col,mix(hz,uXAMist,.35),f);
    acc=vec4(col*a,a)*xaC.z;}}
 }else{ // camera inside / under the layer: everything dissolves
  float a=1.-exp(-min(ts,4000.)*mix(.02,.09,clamp((top-uCam.y)/th,0.,1.)));acc=vec4(uXAMist*a,a)*xaC.z;}
 if(xaC.w>=2.){
  // Keep the sea behind the valley layer when looking down from the summit.
  float limit=ts;
  if(rd.y<-.0001&&uCam.y>top)limit=min(limit,(top-uCam.y)/rd.y);
  vec4 valley=xaBank(rd,limit,xaD.x-18.,104.,false,hz);
  vec4 sky=xaBank(rd,limit,top+288.,118.,true,hz);
  vec4 banks=rd.y>=0.?valley+sky*(1.-valley.a):sky+valley*(1.-sky.a);
  acc=banks+acc*(1.-banks.a);
 }else{
 // drifting mist banks on sparse planes: one low among the terraces / spire feet, one (med+) higher at hall level
 for(int k=0;k<2;k++){if(k==1&&xaC.w<.5)break;
 float y2=xaD.x+float(k)*xaD.w;float dy=y2-uCam.y;
 if(xaD.y>.01&&abs(rd.y)>1e-4&&uCam.y>top){float t2=dy/rd.y;
  if(t2>0.&&t2<ts){vec3 p=uCam+rd*t2;vec2 w=uWind.xy*xaD.z*(1.+.5*float(k));float sd2=11.+float(k)*23.;
   float n=xaF(p.xz*vec2(.0052,.0075)+w*.02+sd2)*.75+xaF(p.xz*.021-w*.01+sd2*.3)*.25;
   float cov=smoothstep(.46-.0*float(k),.76,n)*smoothstep(.0,.25,xaVN(p.xz*.0016+5.+sd2)+.10-.07*float(k));
   float a=cov*(.66-.22*float(k))*xaD.y*(1.-exp(-(ts-t2)*.035))*smoothstep(16.,64.,t2)*smoothstep(3.,20.,abs(dy))*(1.-smoothstep(700.,2600.,t2));
   a=clamp(a,0.,.85);
   vec3 col=mix(uXAMist,vec3(1.),.35)*(uAmb*1.0+uSunC*.46);col=min(col,vec3(1.03));col=mix(col,hz,1.-exp(-t2*.0012));
   if(dy<0.)acc=acc*(1.-a)+vec4(col*a,a);else acc=vec4(col*a+acc.rgb*(1.-a),a+acc.a*(1.-a));}}}
 }
 if(acc.a<.004)discard;
 o=acc;}`;

// ---- ambient sprites (stateless, animated in the vertex shader; wrap around the camera)
const SPR_VS = `layout(location=0) in vec4 iS;
uniform int xaKind;uniform vec4 xaP;uniform vec4 xaFl[4];   // xaP: time, density-fade, size mul, -
out vec2 vQ;out vec4 vC;out vec3 vW;out float vT;
uniform vec3 xaColA;uniform vec3 xaColB;
void main(){vec2 q[6]=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),vec2(-1,-1),vec2(1,1),vec2(-1,1));vQ=q[gl_VertexID];
 float t=xaP.x;vec3 wp;vec3 lp;float al=1.;vT=iS.w;
 vec3 toC;vec3 rt;vec3 up;
 if(xaKind==0){ // petals / leaves
  vec3 box=vec3(46.,26.,46.);vec3 qq=iS.xyz*box;float sp=.55+iS.w*.7;
  qq.y-=t*sp*.62;qq.xz+=uWind.xy*t*(1.1+2.4*uWind.z)*(.55+.45*iS.w)+vec2(sin(t*.7+iS.w*40.),cos(t*.53+iS.x*30.))*.7;
  vec3 rel=mod(qq-uCam+box*.5,box)-box*.5;wp=uCam+rel;
  vec3 ed=smoothstep(vec3(0.),vec3(6.,4.,6.),box*.5-abs(rel));al=ed.x*ed.y*ed.z*smoothstep(2.,5.,length(rel));
  float a=t*(1.6+iS.w*2.2)+iS.x*50.,b=t*(1.1+iS.z*1.3)+iS.y*40.;
  vec3 ax=normalize(vec3(cos(a),sin(b)*.7,sin(a)));vec3 ay=normalize(cross(ax,vec3(sin(b),cos(b),.35)));
  float sz=(.055+.045*iS.z)*xaP.z;lp=ax*vQ.x*sz+ay*vQ.y*sz*.72;
  vec3 n=normalize(cross(ax,ay));float li=.62+.38*abs(dot(n,uL));
  vec3 c=mix(xaColA,xaColB,smoothstep(.35,.65,fract(iS.w*7.3)));vC=vec4(c*(uAmb*.95+uSunC*.62*li),al);wp+=lp;
 }else if(xaKind==1){ // spirit motes
  vec3 box=vec3(34.,13.,34.);vec3 qq=iS.xyz*box;
  qq.y+=t*(.10+.16*iS.w);qq.xz+=vec2(sin(t*.31+iS.w*30.),cos(t*.27+iS.x*20.))*1.4+uWind.xy*t*.15;
  vec3 rel=mod(qq-uCam+box*.5,box)-box*.5;wp=uCam+rel;wp.y+=2.5;
  vec3 ed=smoothstep(vec3(0.),vec3(5.,3.,5.),box*.5-abs(rel));al=ed.x*ed.y*ed.z*smoothstep(2.5,6.,length(rel));
  float tw=.5+.5*sin(t*(.8+2.2*iS.w)+iS.z*60.);al*=.25+.75*tw*tw;
  toC=normalize(uCam-wp);rt=normalize(cross(vec3(0,1,0),toC));up=cross(toC,rt);
  float sz=(.07+.08*iS.z)*xaP.z;wp+=(rt*vQ.x+up*vQ.y)*sz;
  vC=vec4(mix(xaColA,xaColB,iS.w)*(1.+.25*uNight),al);
 }else if(xaKind==2){ // distant birds
  int fi=int(iS.w*2.999);vec4 f=xaFl[fi];float R=f.w*(.75+.5*iS.y);
  float a=t*(8.5/R)*(fi==1?-1.:1.)+iS.x*.55+float(fi)*2.1+sin(t*.05+iS.z*9.)*.3;
  wp=f.xyz+vec3(cos(a)*R,(iS.z-.5)*16.+sin(t*.4+iS.x*20.)*2.,sin(a)*R*.8);
  toC=normalize(uCam-wp);rt=normalize(cross(vec3(0,1,0),toC));up=cross(toC,rt);
  float d=distance(uCam,wp);float sz=1.7*max(1.,d/260.);wp+=(rt*vQ.x+up*vQ.y)*sz;
  al=smoothstep(40.,90.,d)*.9;vC=vec4(.16,.18,.23,al);vT=sin(t*(5.5+2.*iS.y)+iS.x*40.);
 }else{ // waterfall mist puffs
  int fi=int(iS.w*3.999);vec4 f=xaFl[fi];float ph=fract(t*(.045+.03*iS.z)+iS.x);
  float s=f.w*(.75+1.15*ph)*(.7+.6*iS.y);
  wp=f.xyz+vec3((iS.y-.5)*f.w*1.5+uWind.x*ph*5.,ph*f.w*1.15+s*.25,(iS.z-.5)*f.w*1.5+uWind.y*ph*5.);
  toC=normalize(uCam-wp);rt=normalize(cross(vec3(0,1,0),toC));up=cross(toC,rt);wp+=(rt*vQ.x+up*vQ.y)*s;
  al=smoothstep(0.,.18,ph)*(1.-ph)*(f.w>0.?1.:0.);vC=vec4(mix(uXAMist,vec3(1.),.4)*(uAmb*1.0+uSunC*.45),al);
 }
 vC.a*=xaP.y;vW=wp;gl_Position=uVP*vec4(wp,1.);}`;
const SPR_FS = `in vec2 vQ;in vec4 vC;in vec3 vW;in float vT;out vec4 o;uniform int xaKind;uniform highp sampler2D uSceneD;
${LIN}
void main(){float sd=texelFetch(uSceneD,ivec2(gl_FragCoord.xy),0).r;if(gl_FragCoord.z>sd)discard;
 float r2=dot(vQ,vQ);
 if(xaKind==0){ // petal: pointed ellipse with a soft notch
  float sh=r2+.35*vQ.x*vQ.x*step(0.,vQ.x)-.22*smoothstep(.25,.0,abs(vQ.y))*smoothstep(.5,1.,vQ.x);
  if(sh>1.)discard;float a=vC.a*(1.-smoothstep(.75,1.,sh));
  vec3 c=vC.rgb*(.86+.14*vQ.x);o=vec4(fog(c,vW)*a,a);
 }else if(xaKind==1){ // mote: additive glow with a bright core
  float g=exp(-r2*5.)*.75+exp(-r2*40.)*1.2;g*=1.-smoothstep(.7,1.,r2);float a=g*vC.a;
  if(a<.004)discard;o=vec4(vC.rgb*a,a*.12);
 }else if(xaKind==2){ // bird: flapping V silhouette
  float x=abs(vQ.x);float wy=x*(.55*vT)-.12*x*x*vT+.05;float d=abs(vQ.y-wy);
  float w=mix(.16,.05,x)*(1.-smoothstep(.85,1.,x));float a=(1.-smoothstep(w*.5,w,d))*vC.a;
  a=max(a,(1.-smoothstep(.0,.03,r2*vec2(1.,.5).x+vQ.y*vQ.y*3.-.0))*vC.a*.0);
  if(a<.02)discard;o=vec4(fog(vC.rgb*(uAmb+uSunC*.3),vW)*a,a);
 }else{ // mist puff, soft where it meets geometry
  if(r2>1.)discard;float a=exp(-r2*2.6)*(1.-r2)*(.6+.4*vnoise(vQ*1.6+vW.xz*.11+uTime*.1));
  a*=clamp((xaLin(sd)-xaLin(gl_FragCoord.z))/2.5,0.,1.)*.46*vC.a;
  if(a<.004)discard;o=vec4(fog(min(vC.rgb,vec3(1.02)),vW)*a,a);}
}`;

// ---- post chain
const P_BRIGHT = `in vec2 vNdc;out vec4 o;uniform sampler2D xaTex;uniform vec4 xaP;   // texel xy, threshold, quality
// RGBA16F keeps NaN/Inf from a bad fragment; bloom would smear it into a black block.
vec3 xaSan(vec3 c){if(any(isnan(c))||any(isinf(c)))return vec3(0.);return clamp(c,vec3(0.),vec3(32.));}
vec3 xaBright(vec3 c){
 c=xaSan(c);float l=max(c.r,max(c.g,c.b));
 return c*smoothstep(xaP.z-.12,xaP.z+.22,l);
}
vec3 xaTap(vec2 uv){return xaBright(texture(xaTex,uv).rgb);}
void main(){vec2 uv=vNdc*.5+.5;vec2 d=xaP.xy;
 // Extract before downsampling to retain small emissive details. Normalised
 // 13-tap tent overlaps neighbouring 4x4 footprints during camera motion.
 if(xaP.w>=2.){
  vec2 x=vec2(d.x*2.,0.),y=vec2(0.,d.y*2.);
  vec3 c=xaTap(uv)*.125;
  c+=(xaTap(uv+x)+xaTap(uv-x)+xaTap(uv+y)+xaTap(uv-y))*.0625;
  c+=(xaTap(uv+x+y)+xaTap(uv-x+y)+xaTap(uv+x-y)+xaTap(uv-x-y))*.03125;
  c+=(xaTap(uv+d)+xaTap(uv-d)+xaTap(uv+vec2(d.x,-d.y))+xaTap(uv+vec2(-d.x,d.y)))*.125;
  o=vec4(c,1.);return;
 }
 vec3 c=(texture(xaTex,uv+d*vec2(-1,-1)).rgb+texture(xaTex,uv+d*vec2(1,-1)).rgb+texture(xaTex,uv+d*vec2(-1,1)).rgb+texture(xaTex,uv+d*vec2(1,1)).rgb)*.25;
 o=vec4(xaBright(c),1.);}`;
const P_BLUR = `in vec2 vNdc;out vec4 o;uniform sampler2D xaTex;uniform vec4 xaP;   // step xy
void main(){vec2 uv=vNdc*.5+.5;vec2 d=xaP.xy;
 vec3 c=texture(xaTex,uv).rgb*.227027+(texture(xaTex,uv+d*1.384615).rgb+texture(xaTex,uv-d*1.384615).rgb)*.316216
  +(texture(xaTex,uv+d*3.230769).rgb+texture(xaTex,uv-d*3.230769).rgb)*.070270;o=vec4(c,1.);}`;
const P_SHAFT = `in vec2 vNdc;out vec4 o;uniform highp sampler2D uSceneD;uniform vec4 xaP;uniform vec3 xaCol;   // sun uv xy, aspect, strength
void main(){vec2 uv=vNdc*.5+.5;vec2 dv=xaP.xy-uv;float j=hash12(gl_FragCoord.xy);
 float acc=0.,wsum=0.;for(int i=0;i<14;i++){float f=(float(i)+j)/14.;vec2 q=uv+dv*f*.92;float w=1.-f*.55;
  float inb=step(0.,q.x)*step(q.x,1.)*step(0.,q.y)*step(q.y,1.);
  acc+=step(.99999,texture(uSceneD,clamp(q,vec2(.001),vec2(.999))).r)*w*mix(.6,1.,inb);wsum+=w;}
 acc/=wsum;vec2 dd=dv*vec2(xaP.z,1.);float r=length(dd);
 float fall=exp(-r*2.1)*.85+exp(-r*9.)*.6;
 o=vec4(xaCol*acc*fall*xaP.w,1.);}`;
const P_GRADE = `in vec2 vNdc;out vec4 o;uniform sampler2D xaTex;uniform sampler2D xaBA;uniform sampler2D xaBC;uniform sampler2D xaBD;uniform vec4 xaBl;uniform vec4 xaP;uniform vec4 xaQ;   // xaP: grade, sat, exposure, vignette  xaQ: night, warm, aspect, -
// Opaque resolve precedes water and translucent FX. Compare against the finished
// colour to suppress seabed shadows on reflections and preserve spell highlights.
uniform highp sampler2D xaDepth;
uniform sampler2D xaOpaque;
uniform vec2 xaContact;
float xaZ(vec2 uv){
 float d=textureLod(xaDepth,uv,0.).r;
 return .08/(1.-d*(1.-.08/5000.)); // engine perspective near/far
}
// Opposing horizons cancel on slopes. Reject large depth jumps at silhouettes.
float xaSlope(vec2 uv,float z,float span){
 if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return 0.;
 float dz=z-xaZ(uv);
 return dz*inversesqrt(span*span+dz*dz)*(1.-smoothstep(.22,.72,abs(dz)));
}
float xaCavity(vec2 uv,vec3 src){
 float z=xaZ(uv);
 if(z>46.)return 0.;
 vec2 size=vec2(textureSize(xaDepth,0));
 float metre=1.10862*z/size.y; // 2 tan(58 degrees / 2)
 float radius=clamp(.32/metre,2.,32.);
 float occ=0.;
 vec2 axis=vec2(.92388,.38268);
 for(int i=0;i<4;i++){
  vec2 px=round(axis*radius*(.72+.28*hash12(gl_FragCoord.xy)));
  float span=length(px)*metre;
  vec2 du=px/size;
  float h=xaSlope(uv+du,z,span)+xaSlope(uv-du,z,span);
  if(xaContact.y>.5){
   vec2 nearPx=round(axis*max(radius*.32,1.));
   float r=length(nearPx)*metre;
   vec2 dv=nearPx/size;
   h=mix(h,xaSlope(uv+dv,z,r)+xaSlope(uv-dv,z,r),.55);
  }
  occ+=max(h-.055,0.);
  axis=mat2(.707107,.707107,-.707107,.707107)*axis;
 }
 float changed=length(src-textureLod(xaOpaque,uv,0.).rgb);
 return min(.32,occ*.125)*xaContact.x*(1.-smoothstep(20.,46.,z))*
        (1.-smoothstep(.06,.32,changed))*(1.-smoothstep(.67,1.,max(src.r,max(src.g,src.b))));
}
// The palette is display-referred. Approximate linear light before the
// Narkowicz ACES fit, then re-encode for the SDR canvas and FSR.
// NaN/Inf guard (RGBA16F keeps them; bloom would smear a single bad fragment into a black block)
vec3 xaSan(vec3 c){if(any(isnan(c))||any(isinf(c)))return vec3(0.);return clamp(c,vec3(0.),vec3(32.));}
uniform vec4 xaLens; // focus distance, radius in pixels, film, quality
uniform vec4 xaWave[4]; // xy screen UV, z radius, w strength
uniform vec4 xaFxFlash; // rgb colour, a strength
uniform vec4 xaMood;    // rgb tint multiplier, a blend 0..0.75
vec3 xaFilm(vec3 rgb){
 vec3 x=clamp(rgb,0.,16.);x=x*x*.74;
 vec3 c=sqrt(clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.));
 // [fix] ACES crushes display-referred shade/night and bleaches blues: lift the toe a little and restore saturation
 c=pow(c,vec3(.93));
 return mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,1.12);
}
vec3 xaFocus(vec2 uv,vec3 src){
 float z=xaZ(uv),focus=xaLens.x;
 // A generous sharp zone around the avatar. Fade nearer than the focus
 // plane only for distant foreground objects along the sides of the view.
 float coc=smoothstep(.23,.97,abs(z-focus)/max(z,focus));
 if(z<focus)coc*=.48*smoothstep(.12,.38,length(uv-.5));
 float r=xaLens.y*coc;
 if(r<.45)return src;
 vec2 px=r/vec2(textureSize(xaTex,0));
 vec3 sum=src;float total=1.;
 int n=xaLens.w>2.5?12:6;
 vec2 dir=vec2(.92388,.38268);
 for(int i=0;i<12;i++){
  if(i>=n)break;
  vec2 q=uv+px*dir*sqrt((float(i)+.5)/float(n));
  float sampleZ=xaZ(q);
  float w=1.-smoothstep(.08,.34,abs(sampleZ-z)/max(z,sampleZ));
  vec3 tap=xaSan(textureLod(xaTex,q,0.).rgb);
  w*=1.+.4*smoothstep(.75,1.35,max(max(tap.r,tap.g),tap.b));
  sum+=w*tap;total+=w;
  dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
 }
 return mix(src,sum/total,smoothstep(.45,1.25,r));
}
void main(){vec2 uv=vNdc*.5+.5;
 vec2 wOff=vec2(0.);float ca=0.;
 for(int i=0;i<4;i++){
  vec4 wv=xaWave[i];if(wv.w<=.001)continue;
  vec2 d=(uv-wv.xy)*vec2(xaQ.z,1.);float dist=length(d);
  float ring=exp(-pow((dist-wv.z)/max(.045,wv.z*.32),2.));
  vec2 dir=d/max(dist,1e-4);
  wOff-=dir*ring*wv.w*.035;
  ca+=ring*wv.w*.012;
 }
 vec2 duv=clamp(uv+wOff,vec2(.001),vec2(.999));
 vec3 src;
 if(ca>.0005){
  vec2 coff=wOff*.35;
  src=vec3(
   xaSan(texture(xaTex,clamp(duv+coff,vec2(.001),vec2(.999))).rgb).r,
   xaSan(texture(xaTex,duv).rgb).g,
   xaSan(texture(xaTex,clamp(duv-coff,vec2(.001),vec2(.999))).rgb).b
  );
 }else src=xaSan(texture(xaTex,duv).rgb);
 vec3 c=src;
 if(xaLens.y>0.)c=xaFocus(duv,src);
 c*=xaP.z;
 if(xaContact.x>0.)c*=1.-vec3(1.,.94,.84)*xaCavity(duv,src);
 if(xaLens.z>.5){
  if(xaBl.w>.5){
   vec3 glow=texture(xaBA,duv).rgb*xaBl.x;
   if(xaBl.y>0.)glow+=texture(xaBC,duv).rgb*xaBl.y;
   if(xaBl.z>0.)glow+=texture(xaBD,duv).rgb*xaBl.z;
   c+=glow*.72;
  }
  c=xaFilm(c);
 }
 float l=dot(c,vec3(.2126,.7152,.0722));
 // gentle filmic S-curve: soft toe, soft shoulder
 vec3 f=c*c*(3.-2.*c);vec3 g=mix(c,f,.22);
 // split tone: teal lifted shadows, warm highlights
 float sh=pow(1.-clamp(l,0.,1.),3.);
 g+=mix(vec3(.010,.040,.048),vec3(.012,.022,.050),xaQ.x)*sh;
 g*=mix(vec3(1.),mix(vec3(1.045,1.008,.94),vec3(.97,1.0,1.05),xaQ.x),smoothstep(.45,1.,l));
 float l2=dot(g,vec3(.2126,.7152,.0722));g=mix(vec3(l2),g,xaP.y);
 c=mix(c,g,xaP.x);
 if(xaMood.a>.001)c=mix(c,c*xaMood.rgb,xaMood.a);
 vec2 q=vNdc*vec2(mix(1.,xaQ.z,.35),1.);float v=dot(q,q);
 c*=1.-xaP.w*smoothstep(.35,1.9,v)*.85;
 c+=(hash12(gl_FragCoord.xy)-.5)*.006;
 // [perf] bloom screen-blend folded in (was 1-3 full-canvas ONE_MINUS_DST_COLOR,ONE passes): same math, c+b(1-c) on [0,1]
 c=clamp(c,0.,1.);
 if(xaLens.z<.5&&xaBl.w>.5){vec3 b=min(texture(xaBA,duv).rgb*xaBl.x,vec3(1.));c+=b*(1.-c);
  if(xaBl.y>0.){b=min(texture(xaBC,duv).rgb*xaBl.y,vec3(1.));c+=b*(1.-c);}
  if(xaBl.z>0.){b=min(texture(xaBD,duv).rgb*xaBl.z,vec3(1.));c+=b*(1.-c);}}
 if(xaFxFlash.a>.001)c=clamp(c+xaFxFlash.rgb*xaFxFlash.a,0.,1.);
 o=vec4(c,1.);}`;
const P_ADD = `in vec2 vNdc;out vec4 o;uniform sampler2D xaTex;uniform vec4 xaP;uniform vec3 xaCol;
void main(){vec3 c=texture(xaTex,vNdc*.5+.5).rgb*xaCol*xaP.x;o=vec4(c,1.);}`;

function mkProg(vs, fs, name) { try { return program(vs, fs, name); } catch (e) { XX.logErr('atmo ' + name, e); return null; } }
const RT = { w: 0, h: 0, a: null, b: null, c: null, d: null };
function mkRT(w, h) {
  const tex = XX.makeTex(w, h, SF.hdr?gl.RGBA16F:gl.RGBA8, gl.RGBA, SF.hdr?gl.HALF_FLOAT:gl.UNSIGNED_BYTE, null, gl.LINEAR);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const ok = !!tex && !!fb && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  return { tex, fb, w, h, ok };
}
function delRT(r) { if (r) { gl.deleteFramebuffer(r.fb); gl.deleteTexture(r.tex); } }
function ensureRT(w, h) {
  if (RT.w === w && RT.h === h && RT.hdr === SF.hdr && RT.a) return RT.ok;
  delRT(RT.a); delRT(RT.b); delRT(RT.c); delRT(RT.d);
  const w4 = Math.max(8, w >> 2), h4 = Math.max(8, h >> 2), w8 = Math.max(4, w >> 3), h8 = Math.max(4, h >> 3);
  RT.a = mkRT(w4, h4); RT.b = mkRT(w4, h4); RT.c = mkRT(w8, h8); RT.d = mkRT(w8, h8);
  RT.w = w; RT.h = h; RT.hdr = SF.hdr;
  RT.ok = RT.a.ok && RT.b.ok && RT.c.ok && RT.d.ok;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!RT.ok && SF.hdr) SF.failedHDR = true;
  return RT.ok;
}

// 256x256 RGBA8 lattice: texel (i,j) = values at corners (i,j), (i+1,j), (i,j+1), (i+1,j+1), wrapping at 256
function makeNoiseTex() {
  const N = 256, v = new Float32Array(N * N), d = new Uint8Array(N * N * 4);
  const fr = x => x - Math.floor(x);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {   // hash12, as in the engine's GLSL
    let x = fr(i * .1031), y = fr(j * .1031), z = fr(i * .1031);
    const k = x * (y + 33.33) + y * (z + 33.33) + z * (x + 33.33); x += k; y += k; z += k;
    v[j * N + i] = fr((x + y) * z);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const i1 = (i + 1) & 255, j1 = (j + 1) & 255, o = (j * N + i) * 4;
    d[o] = Math.round(v[j * N + i] * 255); d[o + 1] = Math.round(v[j * N + i1] * 255);
    d[o + 2] = Math.round(v[j1 * N + i] * 255); d[o + 3] = Math.round(v[j1 * N + i1] * 255);
  }
  return XX.makeTex(N, N, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, d, gl.NEAREST);
}

const SEEDS = { petal: 320, mote: 150, bird: 27, mist: 44 };
const SPR = { vao: {}, n: {} };
const FLOCK = new Float32Array(16), FALLS = new Float32Array(16);
// [fix] the governor (AQ.lvl 2 drops a tier) must not delete/recreate the MSAA RGBA16F targets on every crossing:
// a quality-name change applies at once, a governor-driven flip only after it has held for a few seconds.
const HQ = { v: true, t: 0, q: '' };
function hdrTierOk() {
  const raw = A.quality() >= 2, now = performance.now(), q = typeof qName === 'string' ? qName : '';
  if (q !== HQ.q) { HQ.q = q; HQ.v = raw; HQ.t = now; return raw; }
  if (raw === HQ.v) { HQ.t = now; return raw; }
  if (now - HQ.t > (raw ? 3000 : 4000)) { HQ.v = raw; HQ.t = now; }
  return HQ.v;
}
A.wantHDR = () => G.ok && !!G.post && cfg.enabled && cfg.post && cfg.film && hdrTierOk();
A.isHDR = () => !!SF.hdr;
function initGL() {
  G.seaA = G.sea = mkProg(FSVS, SEA_FS.replace('@XAVN@', XAVN_ALU), 'xaSea');
  try { G.nz = makeNoiseTex(); } catch (e) { G.nz = null; XX.logErr('atmo noise tex', e); }
  G.seaT = G.nz ? mkProg(FSVS, SEA_FS.replace('@XAVN@', XAVN_TEX), 'xaSeaT') : null;
  if (G.seaT) { gl.useProgram(G.seaT); gl.uniform1i(G.seaT.u('xaNz'), 7); }
  G.spr = mkProg(SPR_VS, SPR_FS, 'xaSpr');
  const pb = mkProg(FSVS, P_BRIGHT, 'xaBright'), pl = mkProg(FSVS, P_BLUR, 'xaBlur'), ps = mkProg(FSVS, P_SHAFT, 'xaShaft'),
    pg = mkProg(FSVS, P_GRADE, 'xaGrade'), pa = mkProg(FSVS, P_ADD, 'xaAdd');
  if (pb && pl && pg && pa) G.post = { bright: pb, blur: pl, shaft: ps, grade: pg, add: pa };
  for (const p of [pb, pl, pg, pa]) if (p) { gl.useProgram(p); gl.uniform1i(p.u('xaTex'), 7); }
  // bloom levels for the folded composite in the grade pass: units 8/9/10 are borrowed for that one draw and re-bound
  // to the engine's SF.ct / SF.dt / RFL.ct right after it (see atmoPost)
  if (pg) { gl.useProgram(pg); gl.uniform1i(pg.u('xaDepth'), 14); gl.uniform1i(pg.u('xaOpaque'), 15); gl.uniform1i(pg.u('xaBA'), 8); gl.uniform1i(pg.u('xaBC'), 9); gl.uniform1i(pg.u('xaBD'), 10); }
  if (G.spr) {
    const r = XX.rng(20260711);
    for (const k in SEEDS) {
      const n = SEEDS[k], d = new Float32Array(n * 4);
      for (let i = 0; i < n * 4; i++) d[i] = r();
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      attr(0, buf(d), 4, 16, 0, 1);
      gl.bindVertexArray(null);
      SPR.vao[k] = vao; SPR.n[k] = n;
    }
  }
  gl.useProgram(null);
  // bird flocks: slow circles over the lake / peak, the maple valley and the open cloud sea
  const fl = [[-150, 92, -30, 78], [150, 104, -150, 96], [-20, 58, -330, 130], [0, 0, 0, 1]];
  for (let i = 0; i < 4; i++) FLOCK.set(fl[i], i * 4);
  // waterfall bases
  let n = 0;
  for (const wf of (W.waterfalls || [])) {
    if (n >= 4) break;
    let ip = null; try { ip = W.fallImpact && W.fallImpact(wf.id); } catch (e) { ip = null; }
    const x = ip ? ip.x : (wf.ix != null ? wf.ix : wf.x), z = ip ? ip.z : (wf.iz != null ? wf.iz : wf.z);
    let y = ip ? ip.y : (wf.base != null ? wf.base : 0);
    if (!isFinite(x) || !isFinite(z) || !isFinite(y)) continue;
    y = Math.max(y, CS.y + 2);
    FALLS.set([x, y, z, clamp((wf.width || 8) * 1.1, 6, 16)], n * 4); n++;
  }
  G.ok = true;
}

// ------------------------------------------------------------------ zone tinting for ambient life
const TINT = {
  def: { a: [1.0, .70, .82], b: [1.0, .95, .97], ma: [1.0, .90, .58], mb: [.70, 1.0, .92], motes: .55, petals: .7 },
  safe: { a: [1.0, .70, .82], b: [1.0, .95, .97], ma: [1.0, .88, .55], mb: [1.0, .96, .80], motes: .6, petals: 1 },
  scenic: { a: [1.0, .76, .86], b: [.96, 1.0, .98], ma: [.60, 1.0, .92], mb: [.86, .96, 1.0], motes: 1, petals: .8 },
  wild: { a: [.80, .92, .56], b: [1.0, .96, .90], ma: [.66, 1.0, .72], mb: [1.0, .95, .62], motes: .8, petals: .6 },
  boss: { a: [.86, .84, .92], b: [.70, .66, .80], ma: [.80, .58, 1.0], mb: [1.0, .62, .62], motes: 1, petals: .5 },
  maple: { a: [1.0, .74, .26], b: [.92, .40, .20], ma: [1.0, .82, .45], mb: [1.0, .60, .36], motes: .8, petals: 1.1 },
  bamboo: { a: [.72, .90, .52], b: [.93, 1.0, .86], ma: [.62, 1.0, .70], mb: [.86, 1.0, .92], motes: .9, petals: .7 }
};
const CUR = { a: [1, .7, .82], b: [1, .95, .97], ma: [1, .9, .58], mb: [.7, 1, .92], motes: .55, petals: .7 };
function tintTick(dt) {
  const z = XX.zone; const t = (z && (TINT[z.id] || TINT[z.kind])) || TINT.def, k = Math.min(1, dt * .8);
  for (let i = 0; i < 3; i++) {
    CUR.a[i] += (t.a[i] - CUR.a[i]) * k; CUR.b[i] += (t.b[i] - CUR.b[i]) * k;
    CUR.ma[i] += (t.ma[i] - CUR.ma[i]) * k; CUR.mb[i] += (t.mb[i] - CUR.mb[i]) * k;
  }
  CUR.motes += (t.motes - CUR.motes) * k; CUR.petals += (t.petals - CUR.petals) * k;
}

// ---- leaves shed by the coloured trees near the player (engine particles, kind 1; well under the shared cap)
const LEAF = { list: [], scanT: 0, acc: 0, live: 0 };
const LEAFCOL = { 1: [.96, .74, .24], 2: [.88, .36, .18], 3: [1.0, .78, .86] };
function leafTick(dt) {
  if (cfg.leaves <= 0 || typeof trees === 'undefined' || typeof spawnPart !== 'function') return;
  const P = S.player;
  LEAF.scanT -= dt;
  if (LEAF.scanT <= 0) {
    LEAF.scanT = 1.5; LEAF.list.length = 0;
    for (let i = 0; i < trees.length && LEAF.list.length < 24; i++) {
      const t = trees[i], c = Math.floor(t.seed || 0);
      if (!LEAFCOL[c]) continue;
      const dx = t.x - P.x, dz = t.z - P.z;
      if (dx * dx + dz * dz < 46 * 46) LEAF.list.push(t);
    }
  }
  LEAF.live = Math.max(0, LEAF.live - dt * LEAF.live / 7);
  if (!LEAF.list.length || parts.length > 2300 || LEAF.live > 110) return;
  LEAF.acc += dt * Math.min(LEAF.list.length, 8) * .55 * cfg.leaves * (A.quality() ? 1 : .5);
  let guard = 0;
  while (LEAF.acc >= 1 && guard++ < 4) {
    LEAF.acc -= 1;
    const t = LEAF.list[(Math.random() * LEAF.list.length) | 0], s = t.s || 1, c = LEAFCOL[Math.floor(t.seed)];
    const a = Math.random() * 6.283, r = (1 + Math.random() * 2.2) * s, v = .85 + Math.random() * .3;
    spawnPart(t.x + Math.cos(a) * r, t.y + (3.2 + Math.random() * 3) * s, t.z + Math.sin(a) * r,
      (Math.random() - .5) * .8, -.3 - Math.random() * .4, (Math.random() - .5) * .8,
      [c[0] * v, c[1] * v, c[2] * v], .07 + Math.random() * .05, .8, 6 + Math.random() * 3, 1);
    LEAF.live++;
  }
}

XX.tick.push(function atmoTick(dt, rawDt) {
  if (cfg.enabled && XX.state === 'play') weatherTick(dt || 0, false);
  tintTick(rawDt || dt || 0);
  forestTick(rawDt || dt || 0);
  if (XX.state === 'play' || XX.state === 'title') leafTick(dt || 0);
});

// ------------------------------------------------------------------ draw: cloud sea + sprites (canvas, after water)
const FWD = [0, 0, 1];
function drawSprites(kind, key, n, dens, size, ca, cb, arr) {
  const p = G.spr; n = Math.min(SPR.n[key], Math.round(n)); if (n <= 0) return;
  gl.uniform1i(p.u('xaKind'), kind);
  gl.uniform4f(p.u('xaP'), time, dens, size, 0);
  if (ca) { gl.uniform3fv(p.u('xaColA'), ca); gl.uniform3fv(p.u('xaColB'), cb); }
  if (arr) gl.uniform4fv(p.u('xaFl'), arr);
  gl.bindVertexArray(SPR.vao[key]); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
  if (typeof stats === 'object' && stats) stats.draws++;
}
XX.drawFxLate.push(function atmoSky(dt) {
  if (!G.ok || !cfg.enabled) return;
  const q = A.quality();
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  const seaP = (cfg.seaTex && G.seaT) || G.seaA;
  if (seaP && cfg.cloudSea > 0) {
    const p = seaP; gl.useProgram(p); setCommon(p);
    { // camera forward = unprojected screen centre (no allocation; follows any camera override)
      const m = invVP, c = S.cam.pos, iw = 1 / (m[11] + m[15]);
      let fx = (m[8] + m[12]) * iw - c[0], fy = (m[9] + m[13]) * iw - c[1], fz = (m[10] + m[14]) * iw - c[2];
      const fl = Math.hypot(fx, fy, fz) || 1; FWD[0] = fx / fl; FWD[1] = fy / fl; FWD[2] = fz / fl;
    }
    gl.uniformMatrix4fv(p.u('uInvVP'), false, invVP);
    gl.uniform4f(p.u('xaC'), CS.y, (CS.thickness || 14) * 1.5, clamp(cfg.cloudSea, 0, 1), q);
    gl.uniform4f(p.u('xaD'), CS.y + cfg.wispY, cfg.wisps * (q ? 1 : .8) * (q < 2 ? 1 + .42*wx.haze : 1), time, 66);   // [XX route] wisp layers 66 m apart (the lower layer no longer cuts through the stairway)
    gl.uniform2f(p.u('xaWeather'), S.cloud, 1 + wx.haze);
    gl.uniform3fv(p.u('xaFwd'), FWD);
    if (p === G.seaT) XX.bindTex(G.nz);
    gl.bindVertexArray(fsVAO); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (typeof stats === 'object' && stats) stats.draws++;
  }
  if (G.spr) {
    const p = G.spr; gl.useProgram(p); setCommon(p);
    const qs = q === 0 ? .5 : q === 1 ? .8 : 1;
    if (cfg.fallMist > 0 && FALLS[3] > 0) drawSprites(3, 'mist', SEEDS.mist * (q ? 1 : .6), clamp(cfg.fallMist, 0, 2), 1, null, null, FALLS);
    if (cfg.birds > 0) drawSprites(2, 'bird', SEEDS.bird * Math.min(1, cfg.birds), (1 - .7 * (A.night || 0)), 1, null, null, FLOCK);
    if (cfg.petals > 0) drawSprites(0, 'petal', SEEDS.petal * qs * Math.min(1, cfg.petals * CUR.petals), 1, 1, CUR.a, CUR.b, null);
    if (cfg.motes > 0) drawSprites(1, 'mote', SEEDS.mote * qs * Math.min(1, cfg.motes * CUR.motes * (1 + .6 * (A.night || 0))), .5 + .25 * (A.lamp || 0), 1, CUR.ma, CUR.mb, null);
  }
});

// ------------------------------------------------------------------ post
const SUNUV = [0, 0, 0];
function sunScreen() {
  const c = S.cam.pos, d = L.sunDir, x = c[0] + d[0] * 1000, y = c[1] + d[1] * 1000, z = c[2] + d[2] * 1000;
  const w = VP[3] * x + VP[7] * y + VP[11] * z + VP[15];
  if (w <= 1e-3) { SUNUV[2] = 0; return SUNUV; }
  const nx = (VP[0] * x + VP[4] * y + VP[8] * z + VP[12]) / w, ny = (VP[1] * x + VP[5] * y + VP[9] * z + VP[13]) / w;
  SUNUV[0] = nx * .5 + .5; SUNUV[1] = ny * .5 + .5;
  SUNUV[2] = (1 - sst(1.0, 1.7, Math.abs(nx))) * (1 - sst(1.0, 1.6, Math.abs(ny)));
  return SUNUV;
}
function pass(rt, prog, tex, x, y, z, w) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, rt ? rt.fb : null);
  gl.useProgram(prog); XX.bindTex(tex);
  gl.uniform4f(prog.u('xaP'), x, y, z, w);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
const WAVES = [], WAVE_ARR = new Float32Array(16);
let FLASH = { r: 1, g: 1, b: 1, str: 0, t: 0, dur: 0 };
let MOOD = { r: 1, g: 1, b: 1, str: 0, t: 0, dur: 0 };
function projUV(pos) {
  if (!pos || typeof VP === 'undefined') return [.5, .5, 1];
  const x = +pos.x || 0, y = +pos.y || 0, z = +pos.z || 0;
  const w = VP[3] * x + VP[7] * y + VP[11] * z + VP[15];
  if (w <= 1e-3) return [.5, .5, 0];
  const nx = (VP[0] * x + VP[4] * y + VP[8] * z + VP[12]) / w;
  const ny = (VP[1] * x + VP[5] * y + VP[9] * z + VP[13]) / w;
  return [clamp(nx * .5 + .5, -.2, 1.2), clamp(ny * .5 + .5, -.2, 1.2), 1];
}
A.shockwave = function (pos, radius, strength, dur) {
  if (!cfg.shockwave) return false;
  const q = A.quality(); if (q <= 0) return false;
  const maxW = q === 1 ? 1 : q === 2 ? 2 : 4;
  while (WAVES.length >= maxW) WAVES.shift();
  const uv = projUV(pos);
  if (!uv[2]) return false;
  WAVES.push({ u: uv[0], v: uv[1], rMax: clamp(+radius || .25, .06, .95), str: clamp(+strength || .6, .05, 1.5), t0: XX.time || time || 0, dur: Math.max(.12, +dur || .45) });
  return true;
};
A.flash = function (rgb, strength, dur) {
  const c = rgb || [1, .95, .85];
  FLASH = { r: c[0], g: c[1], b: c[2], str: clamp(+strength || .25, 0, .9), t0: XX.time || time || 0, dur: Math.max(.08, +dur || .32) };
};
A.skyMood = function (rgb, strength, dur) {
  const c = rgb || [.42, .44, .68];
  MOOD = { r: c[0], g: c[1], b: c[2], str: clamp(+strength || .45, 0, .75), t0: XX.time || time || 0, dur: Math.max(.3, +dur || 4) };
};
A.fxPostState = () => ({ waves: WAVES.length, flash: FLASH.str, mood: MOOD.str });

const ONE3 = [1, 1, 1];
XX.post.push(function atmoPost(w, h) {
  const PP = G.post; if (!G.ok || !PP || !cfg.post || !cfg.enabled) return;
  const q = A.quality();
  const scr = SF.hdr ? SF.color : XX.grabScreen(); if (!scr) return;
  const buffersOK = ensureRT(w, h);
  gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.BLEND);
  gl.bindVertexArray(fsVAO);
  const bloom = buffersOK && cfg.bloom > .01;
  let shaft = 0;
  if (bloom) {
    const a = RT.a, b = RT.b, c = RT.c, d = RT.d;
    gl.viewport(0, 0, a.w, a.h);
    pass(a, PP.bright, scr, 1 / w, 1 / h, cfg.bloomThresh - .06 * (A.night || 0), q);
    pass(b, PP.blur, a.tex, 1 / a.w, 0, 0, 0);
    pass(a, PP.blur, b.tex, 0, 1 / a.h, 0, 0);
    if (q >= 1) {
      gl.viewport(0, 0, c.w, c.h);
      pass(d, PP.blur, a.tex, 1.2 / c.w, 0, 0, 0);
      pass(c, PP.blur, d.tex, 0, 1.2 / c.h, 0, 0);
      pass(d, PP.blur, c.tex, 2.2 / c.w, 0, 0, 0);
      pass(c, PP.blur, d.tex, 0, 2.2 / c.h, 0, 0);
    }
    // sun glow / light shafts from sky visibility toward the sun (scene depth on unit 9)
    if (q >= 2 && PP.shaft && cfg.shafts > .01 && (A.night || 0) < .5) {
      const s = sunScreen(), k = s[2] * (1 - clamp(wx.cover*1.5 + wx.haze*.32,0,.88)) * cfg.shafts * (1 - (A.night || 0) * 2) * sst(-.04, .1, L.sunDir[1]);
      if (k > .01) {
        gl.viewport(0, 0, b.w, b.h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); gl.useProgram(PP.shaft); setCommon(PP.shaft);
        gl.uniform4f(PP.shaft.u('xaP'), s[0], s[1], w / h, k);
        gl.uniform3fv(PP.shaft.u('xaCol'), PAL.horSun);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.viewport(0, 0, d.w, d.h);
        pass(d, PP.blur, b.tex, 1 / d.w, 1 / d.h, 0, 0);
        shaft = 1;
      }
    }
  }
  // grade onto the canvas
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h);
  gl.useProgram(PP.grade); XX.bindTex(scr);
  gl.uniform4f(PP.grade.u('xaP'), clamp(cfg.grade, 0, 1), cfg.sat * PAL.sat, cfg.exposure, cfg.vignette);
  gl.uniform4f(PP.grade.u('xaQ'), A.night || 0, 0, w / h, 0);
  // screen-space shockwave, flash, sky mood uniforms
  const nowFx = XX.time || time || 0;
  WAVE_ARR.fill(0);
  if (cfg.shockwave && q > 0) {
    let wi = 0;
    for (let i = WAVES.length - 1; i >= 0; i--) {
      const wv = WAVES[i], k = (nowFx - wv.t0) / wv.dur;
      if (k >= 1 || k < 0) { WAVES.splice(i, 1); continue; }
      if (wi < 4) {
        const e = 1 - Math.pow(1 - k, 2.2), fade = Math.pow(1 - k, 1.5);
        WAVE_ARR[wi * 4] = wv.u; WAVE_ARR[wi * 4 + 1] = wv.v; WAVE_ARR[wi * 4 + 2] = Math.max(.02, wv.rMax * e); WAVE_ARR[wi * 4 + 3] = wv.str * fade;
        wi++;
      }
    }
  } else WAVES.length = 0;
  const uw = PP.grade.u('xaWave[0]'); if (uw) gl.uniform4fv(uw, WAVE_ARR);
  let flA = 0; if (FLASH.str > 0 && FLASH.dur > 0) { const fk = (nowFx - FLASH.t0) / FLASH.dur; if (fk >= 1 || fk < 0) FLASH.str = 0; else flA = FLASH.str * Math.pow(1 - fk, 2); }
  const uf = PP.grade.u('xaFxFlash'); if (uf) gl.uniform4f(uf, FLASH.r, FLASH.g, FLASH.b, flA);
  let mdA = 0; if (MOOD.str > 0 && MOOD.dur > 0) { const mk = (nowFx - MOOD.t0) / MOOD.dur; if (mk >= 1 || mk < 0) MOOD.str = 0; else { const fin = Math.min(1, mk / .18), fout = mk > .75 ? (1 - mk) / .25 : 1; mdA = MOOD.str * fin * Math.max(0, fout); } }
  const um = PP.grade.u('xaMood'); if (um) gl.uniform4f(um, MOOD.r, MOOD.g, MOOD.b, mdA);
  // 14/15 are per-draw model units. Model draws explicitly bind both next frame.
  const dof = q>=2 ? clamp(cfg.dof,0,2) : 0;
  const player=S.player,cam=S.cam.pos;
  const focus=Math.hypot(cam[0]-player.x,cam[1]-player.y-eyeH(),cam[2]-player.z);
  gl.uniform4f(PP.grade.u('xaLens'),Math.max(.5,focus),Math.min(8,h/1080*(dof>1?5.6:2.2*dof)),cfg.film&&(q>=2||SF.hdr)?1:0,q);
  const depth = q>=2 && SF.dt && SF.ct;
  const contact = depth && cfg.contact > 0;
  gl.uniform2f(PP.grade.u('xaContact'), contact ? clamp(cfg.contact, 0, 1) : 0, q === 3 ? 1 : 0);
  if (depth) { XX.bindTex(SF.dt, 14); XX.bindTex(SF.ct, 15); }
  // [perf] fold the bloom screen-blend into this pass when the engine's unit 8-10 textures are known (restored below);
  // otherwise fall back to the separate blended add passes
  let fold = false;
  try { fold = bloom && typeof SF === 'object' && !!SF && !!SF.ct && !!SF.dt && typeof RFL === 'object' && !!RFL; } catch (e) { fold = false; }
  if (fold) {
    XX.bindTex(RT.a.tex, 8);
    if (q >= 1) XX.bindTex(RT.c.tex, 9);
    if (shaft) XX.bindTex(RT.d.tex, 10);
    gl.uniform4f(PP.grade.u('xaBl'), cfg.bloom * (q >= 1 ? .42 : .7), q >= 1 ? cfg.bloom * .5 : 0, shaft ? .55 : 0, 1);
  } else gl.uniform4f(PP.grade.u('xaBl'), 0, 0, 0, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  SF.presented=true;
  if (depth) { XX.bindTex(null, 14); XX.bindTex(null, 15); }
  if (fold) {
    XX.bindTex(SF.ct, 8);
    if (q >= 1) XX.bindTex(SF.dt, 9);
    if (shaft) XX.bindTex(RFL.ct || null, 10);
  }
  if (bloom && !fold) {
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE_MINUS_DST_COLOR, gl.ONE, gl.ZERO, gl.ONE);   // screen blend: glows never clip
    const add = PP.add; gl.useProgram(add);
    gl.uniform3fv(add.u('xaCol'), ONE3);
    XX.bindTex(RT.a.tex); gl.uniform4f(add.u('xaP'), cfg.bloom * (q >= 1 ? .42 : .7), 0, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (q >= 1) { XX.bindTex(RT.c.tex); gl.uniform4f(add.u('xaP'), cfg.bloom * .5, 0, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    if (shaft) { XX.bindTex(RT.d.tex); gl.uniform4f(add.u('xaP'), .55, 0, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.disable(gl.BLEND);
  }
  if (typeof stats === 'object' && stats) stats.draws += bloom ? (fold ? 8 : 10) : 1;
  gl.bindVertexArray(null);
});

// ------------------------------------------------------------------ boot
XX.onReady(function atmoInit() {
  try { initGL(); } catch (e) { XX.logErr('atmo init', e); }
  // softer, calmer world defaults for this art direction
  try {
    if (S.wind && S.wind.s > .45) S.wind.s = .38;
    S.aer = 1.2;
  } catch (e) { /* engine knobs missing: keep going */ }
  applyCfg();
  A.preset(PRESETS[A.current] ? A.current : 'morning');
}, 'atmoInit');
