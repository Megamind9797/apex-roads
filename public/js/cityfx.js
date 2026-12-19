// City realism: rooms with real depth behind every window, and mirror reflections on wet streets.
import * as THREE from 'three';
const rep = (s, st, a, b) => { s[st] = s[st].replace(a, () => b); };

// Traces the view ray into an imaginary box room behind each window, so interiors shift as you drive by.
export function roomMaterial(m, kind, night) {
  const shop = kind === 'shop';
  m.onBeforeCompile = s => {
    rep(s, 'vertexShader', '#include <common>', '#include <common>\nvarying vec3 rW_,rN_;varying vec2 rU_;');
    rep(s, 'vertexShader', '#include <fog_vertex>', '#include <fog_vertex>\nrW_=(modelMatrix*vec4(transformed,1.)).xyz;rN_=normalize(mat3(modelMatrix)*objectNormal);rU_=uv;');
    rep(s, 'fragmentShader', '#include <common>', `#include <common>
      varying vec3 rW_,rN_;varying vec2 rU_;
      float rh(vec3 p){p=fract(p*vec3(.1031,.1130,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
      vec3 room(out float lit){
        vec3 n=normalize(rN_),t=normalize(cross(vec3(0.,1.,0.),n)),d=normalize(rW_-cameraPosition);
        vec2 g=vec2(rU_.x*8.,${shop ? 'rU_.y/.72' : 'rU_.y*8.'});vec2 id=floor(g),f=fract(g);
        vec3 key=vec3(id.x,${shop ? '7.' : 'floor(rW_.y/3.5)'},floor(dot(rW_,t)/28.8)+floor(dot(rW_,abs(n))/9.)*17.);
        float h=rh(key),h2=rh(key+31.7),h3=rh(key+71.3);lit=${shop ? '1.' : night ? 'step(.56,h)' : 'step(.86,h)'};
        vec3 sz=vec3(${shop ? '4.75,3.3,7.5' : '3.6,3.5,4.4'}),p=vec3((f.x-.5)*sz.x,(f.y-.5)*sz.y,0.),r=vec3(dot(d,t),d.y,max(-dot(d,n),.04));
        vec3 a=(sign(r)*vec3(sz.xy*.5,sz.z)-p)/r;a.z=sz.z/r.z;float k=min(a.x,min(a.y,a.z));vec3 q=p+r*k;float dep=q.z/sz.z;
        vec3 wall=mix(vec3(.62,.52,.40),mix(vec3(.42,.50,.56),vec3(.66,.60,.52),h2),step(.35,h3)),c;
        if(k==a.y){if(r.y>0.){vec2 l=abs(vec2(q.x,q.z-sz.z*.45));c=vec3(.62)+6.*step(l.x,sz.x*.28)*step(l.y,.34);}else c=vec3(.20,.14,.10)*(.8+.3*step(.5,fract(q.x*2.)));}
        else if(k==a.z){c=wall;${shop ? 'float row=fract(q.y*2.1),col=floor(q.x*5.5);vec3 pr=.5+.5*cos(6.28*(rh(vec3(col,floor(q.y*2.1),h*40.))+vec3(0.,.33,.67)));c=mix(vec3(.10,.07,.05),pr*.9,step(.14,row)*step(row,.80)*step(.12,fract(q.x*5.5)));' : 'vec2 pc=abs(q.xy-vec2((h3-.5)*1.4,.25))/vec2(.55,.38);if(max(pc.x,pc.y)<1.)c=mix(vec3(.08),.5+.4*cos(6.28*(h2+vec3(0.,.3,.6))),step(max(pc.x,pc.y),.88));if(q.y<-.75&&abs(q.x+(h2-.5))<1.05)c=vec3(.16,.12,.11)+.1*h3;'}}
        else{c=wall*.78;if(q.y<-.5&&q.z>1.2&&q.z<3.)c=vec3(.15,.10,.07);}
        float fall=1.25/(1.+dep*dep*1.4)*(.55+.45*smoothstep(-1.75,1.5,q.y));
        ${shop ? '' : 'float cu=.12+.30*h2;if(h3>.45&&(f.x<cu||f.x>1.-cu)){c=vec3(.70,.62,.50)*(.72+.28*sin(f.x*95.));fall=.8;}if(h3<.16)' + '{c=vec3(.66,.60,.50)*(.85+.15*step(.5,fract(f.y*22.)));fall=.65;}'}
        vec3 lamp=mix(vec3(1.,.70,.40),mix(vec3(1.,.86,.68),vec3(.72,.84,1.),step(.72,h2)),step(.45,h3));
        return c*fall*lamp*(.55+.75*rh(key+5.));
      }`);
    rep(s, 'fragmentShader', '#include <emissivemap_fragment>', `float rl;vec3 rc=room(rl);
      ${shop ? 'float gm=step(.05,rU_.y)*step(rU_.y,.69)*smoothstep(.035,.045,abs(fract(rU_.x*8.)-.5)*0.+min(fract(rU_.x*8.),1.-fract(rU_.x*8.)))*step(.012,abs(fract(rU_.x*8.)-.40))*step(.012,abs(fract(rU_.x*8.)-.60));vec3 sg=texture2D(emissiveMap,vEmissiveMapUv).rgb*step(.70,rU_.y);'
        : 'float gm=1.-smoothstep(.16,.30,roughnessFactor);'}
      diffuseColor.rgb*=mix(1.,.25,gm);
      totalEmissiveRadiance=gm*rc*mix(${night ? '.010' : '.035'},${shop ? (night ? '1.15' : '.42') : (night ? '.95' : '.34')},rl)${shop ? `+sg*${night ? '2.2' : '.6'}` : ''};`);
  };
  m.customProgramCacheKey = () => 'room' + kind + night; return m;
}

export function mirrorStreet(renderer, scene, hide, scale) {
  const rt = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cam = new THREE.PerspectiveCamera(), mat = new THREE.Matrix4(), l = new THREE.Vector3(), sz = new THREE.Vector2();
  const bias = new THREE.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1), U = { tMir: { value: rt.texture }, mMir: { value: mat } };
  return { U,
    // strength is a GLSL expression; n is a small ripple vector
    glsl: (strength, n) => `{vec4 mp=mMir*vec4(vW,1.);vec2 mu=mp.xy/mp.w+${n};vec3 mr=vec3(0.);float mt=0.;for(int i=0;i<7;i++){float o=float(i)-2.;float w=exp(-o*o*.16);mr+=min(textureLod(tMir,mu+vec2(0.,o*.011),1.6).rgb,vec3(14.))*w;mt+=w;}mr/=mt;
      float mf=pow(1.-max(dot(normalize(cameraPosition-vW),vec3(0.,1.,0.)),0.),3.2);outgoingLight=outgoingLight*(1.-.5*${strength})+mr*(.05+.80*mf)*${strength};}`,
    render(camera) {
      renderer.getDrawingBufferSize(sz); const w = Math.max(64, sz.x * scale | 0), h = Math.max(64, sz.y * scale | 0); if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
      cam.fov = camera.fov; cam.aspect = camera.aspect; cam.near = camera.near; cam.far = 700; cam.updateProjectionMatrix();
      camera.getWorldDirection(l); cam.position.set(camera.position.x, -camera.position.y, camera.position.z); cam.up.set(0, 1, 0); cam.lookAt(cam.position.x + l.x, cam.position.y - l.y, cam.position.z + l.z); cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      mat.copy(bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
      const vis = hide.map(o => o.visible); hide.forEach(o => o.visible = false); const a = renderer.shadowMap.autoUpdate, tm = renderer.toneMapping; renderer.shadowMap.autoUpdate = false; renderer.toneMapping = THREE.NoToneMapping;
      renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(null); renderer.shadowMap.autoUpdate = a; renderer.toneMapping = tm; hide.forEach((o, i) => o.visible = vis[i]);
    } };
}
