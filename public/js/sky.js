// Procedural sky with lit clouds, plus the matching aerial haze used by every material.
import * as THREE from 'three';

const NOISE = `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}`;

// o.photo: {map, u, gain} uses a photographed sky, turned so its sun lines up with the game's.
export function makeSky(o) {
  const sun = new THREE.Vector3(...o.sun).normalize();
  const col = c => { const k = new THREE.Color(c); return new THREE.Vector3(k.r, k.g, k.b); };
  const uniforms = {
    sun: { value: sun }, zen: { value: col(o.zenith) }, hor: { value: col(o.horizon) }, sc: { value: col(o.sunColor) }, gnd: { value: col(o.ground || '#5a564c') },
    cl: { value: o.clouds ?? .4 }, gain: { value: o.gain ?? 1 }, disk: { value: 1 }, glow: { value: o.glow ?? 1 }, time: { value: 0 }, stars: { value: o.stars || 0 }, soft: { value: o.overcast || 0 }, ph: { value: o.photo?.map }, pr: { value: o.photo ? (o.photo.u - .5) - (.25 - Math.atan2(o.sun[0], o.sun[2]) / (Math.PI * 2)) : 0 }, pg: { value: o.photo?.gain || 1 }, warm: { value: o.warm || 0 },
  };
  const mk = disk => new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: disk, fog: false, uniforms: { ...uniforms, disk: { value: disk ? 1 : 0 } },
    vertexShader: `varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.);gl_Position=${disk ? 'p.xyww' : 'p'};}`,
    fragmentShader: `uniform sampler2D ph;uniform float pr,pg;vec3 pic(vec3 v){return texture2D(ph,vec2(atan(v.z,v.x)/6.2831853+pr+.5,asin(clamp(v.y,-1.,1.))/3.14159265+.5)).rgb;}varying vec3 d;uniform vec3 sun,zen,hor,sc,gnd;uniform float warm,cl,gain,disk,glow,time,stars,soft;${NOISE}
    void main(){vec3 v=normalize(d);float y=max(v.y,0.),m=max(dot(v,sun),0.);
      vec3 c=mix(hor,zen,1.-exp(-y*4.2));
      c+=sc*glow*(pow(m,6.)*.22+pow(m,40.)*.35+pow(m,300.)*.7)*exp(-y*1.2);
      c=mix(c,hor+sc*glow*pow(m,8.)*.45,exp(-y*16.)*.75);
      if(stars>0.&&${o.photo ? 'false' : 'true'}){vec2 s=v.xz/(v.y+.35)*190.;float r=h21(floor(s));c+=stars*step(.9955,r)*smoothstep(.24,.0,length(fract(s)-.5))*y*(.4+2.2*fract(r*911.));}
      if(v.y>.012&&cl>0.){vec2 p=v.xz/(v.y+.09)*1.15+time*.004;float n=fbm(p),n2=fbm(p*.45+9.);float e=n*.62+n2*.52;
        float a=smoothstep(1.02-cl*.72,1.30-cl*.62,e+.18);
        float lit=clamp((e-fbm(p+sun.xz*.22)*.62-n2*.52)*2.6+.55,0.,1.);
        vec3 cc=mix(mix(zen,hor,.62)*.80,hor*.55+sc*.85,lit)+sc*pow(m,10.)*.9*(1.-a*.6);
        cc=mix(cc,hor*(.72+.5*n),soft);
        c=mix(c,cc,a*smoothstep(.012,.16,v.y)*.93);}
      c+=disk*sc*(smoothstep(.99982,.99990,dot(v,sun))*60.+pow(m,2200.)*6.)*(1.-soft);
      ${o.photo && !o.stars ? 'c=min(pic(vec3(v.x,max(v.y,.004),v.z))*pg,vec3(disk>.5?9.:6.));if(warm>0.){float w=pow(m,2.5),lo=exp(-y*3.2);c=mix(c*vec3(.80,.90,1.10),c*vec3(1.,.75,.56)*.80,clamp(w*.85+lo*.42,0.,1.));float g=dot(c,vec3(.3,.5,.2));c=mix(vec3(g),c,1.25);c=max(c,0.);}c=mix(mix(hor,vec3(1.,.64,.42)*1.1,warm*clamp(pow(m,2.)+.25,0.,1.)),c,smoothstep(-.005,.06,v.y));vec3 ov=max(c-.8,0.);c=min(c,.8)+ov/(1.+ov*.9)*(disk>.5?.55:1.);c+=disk*sc*(smoothstep(.99965,.99985,dot(v,sun))*9.+pow(m,900.)*.8);' : ''}
      ${o.photo && o.stars ? 'vec3 q=pic(v),b=vec3(0.);for(int i=0;i<10;i++){float a=float(i)*.6283;b+=pic(normalize(v+vec3(cos(a),sin(a*2.),sin(a))*.012));}b/=10.;c+=max(q-b*1.06,0.)*min(1.,1.5/(dot(b,vec3(.33))+.2))*.30*smoothstep(.10,.45,v.y)*(1.-smoothstep(.3,1.,cl));' : ''}
      if(v.y<0.)c=mix(hor,gnd,smoothstep(0.,-.12,v.y));
      gl_FragColor=vec4(c*gain,1.);${disk ? '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>' : ''}}`,
  }));
  const dome = mk(true), env = mk(false); dome.frustumCulled = false; dome.renderOrder = -10; dome.onBeforeRender = (r, s, cam) => {};
  return { dome, env, sun, uniforms, time: t => dome.material.uniforms.time.value = t };
}

// Replaces three's flat fog with haze that thins with height and glows towards the sun.
// Must run before the world's materials compile.
export function installHaze(sun, sunHaze, falloff) {
  const v3 = v => `vec3(${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)})`, c = new THREE.Color(sunHaze), k = falloff.toFixed(5);
  THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vHaze;\n#endif';
  THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\nvHaze=mvPosition.xyz;\n#endif';
  THREE.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\nuniform vec3 fogColor;varying vec3 vHaze;uniform float fogDensity;\n#endif';
  THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
    vec3 hzW=vHaze*mat3(viewMatrix);float hzL=length(hzW),hzY=hzW.y*${k};
    float hzA=fogDensity*exp(-max(cameraPosition.y,0.)*${k})*hzL*(abs(hzY)>.001?(1.-exp(-hzY))/hzY:1.);
    float hzS=max(dot(hzW/hzL,${v3(sun)}),0.);
    gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor+vec3(${c.r.toFixed(3)},${c.g.toFixed(3)},${c.b.toFixed(3)})*(pow(hzS,8.)*.45+pow(hzS,40.)*.3),1.-exp(-hzA));
  #endif`;
}
