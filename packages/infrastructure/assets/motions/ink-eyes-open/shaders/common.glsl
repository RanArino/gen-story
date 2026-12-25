// Ink on paper: a pale wash settles first, then brush strokes arrive wet and dry to their final tone.
vec3 inkSheet(vec2 px, vec3 A, vec3 soft, vec3 pool, sampler2D washMap, sampler2D mark, vec3 paper){
  vec2 wob=vec2(fbm(px*0.018),fbm(px*0.018+7.0))-0.5; float a1=painted(washMap,px+wob*90.0,0.55);
  vec2 fib=vec2(vn(px*0.16),vn(px*0.16+5.0))-0.5; float a2=painted(mark,px+fib*3.5,0.05); vec2 m=strokeAt(mark,px);
  vec3 c=mix(paper, mix(paper,soft,0.55)*(0.97+0.06*vn(px*0.03)), a1);
  float w=exp(-m.x*3.6); vec3 fresh=pool*(0.50+0.22*m.y);
  return mix(c, mix(A, min(fresh,mix(A,fresh,0.85)), w*ss(0.95,0.55,lum(pool))), a2);
}
vec2 breeze(vec2 px, float amount){
  vec2 gust=vec2(vn(px*0.011-vec2(t*1.7,0.0)), vn(px*0.013+vec2(40.0-t*1.2,t*0.5)))-0.5;
  vec2 flut=vec2(vn(px*0.05-vec2(t*3.2,0.0)),vn(px*0.05+vec2(9.0,-t*2.7)))-0.5;
  return (gust*20.0+flut*6.0)*amount;
}
vec3 sheetNow(){ return mix(col_paperOne,col_paperTwo,ease(seg(cue_white+0.15,cue_second+0.2))); }
float pulse(float a,float len){ return sin(3.14159*seg(a,a+len)); }
float flick(float a){ float x=seg(a,a+0.34); return sin(x*6.28318)*(1.0-x); }
