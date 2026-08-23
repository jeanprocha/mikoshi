/**
 * O shader da direção F · Nebulosa (docs/G1-HUD.md §2, §6) — vórtice de fumaça
 * com rotação diferencial (o centro gira mais rápido, o que abre braços
 * espirais logarítmicos sozinhos), domain warp no fbm para a textura de
 * tinta, um olho no centro, e estrias radiais que saem com a voz.
 *
 * Portado literalmente de docs/hud/direcoes.html (WebGL2 puro, sem
 * dependência de three.js/R3F) — essa é a versão que o Jean aprovou depois de
 * quatro iterações. Reescrever em R3F arriscava perder a qualidade que já
 * estava certa por causa de uma biblioteca nova mal ajustada sob prazo; ver
 * a ressalva de arquitetura em docs/G1-HUD.md.
 *
 * u_x1..u_x4 são os "sinais extra" que os estados usam (ver estados.ts):
 * x1 ondas radiais (ouvindo o PC) · x2 aperto do vórtice (escutando) ·
 * x3 rasgo (pânico) · x4 camada contra-rotante (pensando).
 */

export const GLSL_COMUM = `
uniform vec2 u_res; uniform float u_t,u_energia,u_escala,u_quente,u_sat,u_fluxo,u_nivel,u_grave,u_agudo,u_impulso,u_respira,u_dispersao;
uniform float u_x1,u_x2,u_x3,u_x4;
float hash(vec3 p){ p=fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i+vec3(0,0,0)),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=0., w=.5; for(int i=0;i<5;i++){ a+=w*noise(p); p=p*2.03+vec3(1.7,9.2,3.1); w*=.5;} return a; }
vec3 paleta(float k){
  k=clamp(k,0.,1.);
  vec3 frio = mix(vec3(0.03,0.17,0.46), vec3(0.49,0.94,1.0), k); frio = mix(frio, vec3(0.92,0.98,1.0), smoothstep(0.72,1.0,k));
  vec3 quente = mix(vec3(0.42,0.16,0.02), vec3(1.0,0.78,0.34), k); quente = mix(quente, vec3(1.0,0.95,0.82), smoothstep(0.78,1.0,k));
  vec3 c = mix(frio, quente, clamp(u_quente,0.,1.));
  c = mix(c, mix(vec3(0.35,0.02,0.02), vec3(1.0,0.32,0.26), k), clamp(u_quente-1.,0.,1.));
  float l = dot(c, vec3(0.299,0.587,0.114));
  return mix(vec3(l), c, u_sat);
}`

export const VS_QUAD = `#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`

export const FS_NEBULOSA = `#version 300 es
precision highp float; out vec4 o; ${GLSL_COMUM}
void main(){
  vec2 uv=(gl_FragCoord.xy-.5*u_res)/u_res.y;
  float R=0.46*u_escala*(1.+0.02*u_respira);
  vec2 p=uv/R; float r=length(p); float th=atan(p.y,p.x);
  float giro=u_t*0.22*u_fluxo*(0.35+1.2/(0.3+r*(1.+u_x2*1.5)));
  float thr=th+giro;
  vec3 s=vec3(cos(thr),sin(thr),r*1.6)*2.2+vec3(0.,0.,u_t*0.15);
  s+=0.55*vec3(fbm(s+1.7),fbm(s+9.2),0.);
  float fumaca=fbm(s);
  float bracos=0.55+0.45*pow(0.5+0.5*sin(2.0*thr+5.5*log(r+0.08)-u_t*0.3),1.5);
  float aperto=mix(1.0,0.55,u_x2);
  float queda=smoothstep(1.15*aperto,0.12,r);
  float dens=fumaca*bracos*queda;
  if(u_x4>0.01){ float thr2=th-giro*0.8; vec3 s2=vec3(cos(thr2),sin(thr2),r*1.6)*2.6+vec3(3.1,0.,-u_t*0.2); dens=mix(dens, max(dens, fbm(s2)*queda*0.9), u_x4*0.7); }
  dens*=mix(1.0, 0.55+0.45*sin(r*16.0-u_t*6.0), u_x1);
  dens*=mix(1.0, smoothstep(0.2,0.9,r)*(0.5+0.5*sin(7.0*th+u_t*9.)), u_x3);
  float olho=smoothstep(0.30,0.0,r)*(0.35+0.9*u_energia);
  float nucleo=smoothstep(0.10,0.0,r);
  float estria=pow(0.5+0.5*sin(26.0*th+u_t*18.0),10.0)*(u_nivel*0.9+u_impulso*0.5)*smoothstep(0.12,0.5,r)*smoothstep(1.05,0.45,r);
  float k=0.12+dens*(0.55+0.5*u_energia)+olho*0.7+nucleo*0.6+estria+u_impulso*0.35+u_nivel*0.2;
  vec3 col=paleta(k)*(dens*(0.65+0.9*u_energia)+olho*(0.6+0.7*u_energia)+nucleo*(0.8+u_nivel)+estria*1.2);
  float a=clamp(dens*(0.55+0.6*u_energia)+olho*0.9+nucleo+estria*0.9,0.,1.);
  o=vec4(col,a);
}`

/** Nomes dos uniforms, na ordem em que Orb.tsx os lê a cada quadro. */
export const UNIFORMES = [
  'u_res',
  'u_t',
  'u_energia',
  'u_escala',
  'u_quente',
  'u_sat',
  'u_fluxo',
  'u_nivel',
  'u_grave',
  'u_agudo',
  'u_impulso',
  'u_respira',
  'u_dispersao',
  'u_x1',
  'u_x2',
  'u_x3',
  'u_x4'
] as const
