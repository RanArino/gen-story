void main(){
  vec2 px=uv*RES; if(t>=cue_second){ o=vec4(before(pass_two,px),1.0); return; }
  vec3 c=before(pass_one,px), paper=sheetNow();
  for(int i=0;i<11;i++){ float f=float(i), s=h1(vec2(f,3.0)), b0=cue_leaves+f*0.21, u=(t-b0)/(1.9+s*0.8); if(u<0.0||u>1.0) continue; float z=1.0+1.6*h1(vec2(f,8.0)); vec2 p0=pt_leavesFrom+vec2(700.0*h1(vec2(f,1.0)),420.0*h1(vec2(f,2.0)));
    vec2 p=p0+vec2(260.0*u+70.0*sin(u*7.0+f),1250.0*u*u*z*0.75+90.0*u); vec2 q=(px-p)/(19.0*z); q=rot(f+u*5.0+sin(u*6.0+f))*q; q.x/=0.35+0.65*abs(cos(u*8.0+f*2.0)); float d=maple(q)+(vn(q*6.0)-0.5)*0.05; c=mix(c,c*0.15+mix(vec3(0.80,0.15,0.07),vec3(0.62,0.08,0.05),vn(q*4.0+f))*0.86,ss(0.05,-0.03,d)*0.95); }
  float v=spread(map_light,px)+(fbm(px*0.012)-0.5)*0.25, w=1.45*ease(seg(cue_white,cue_second-0.02)); c=mix(c,paper*(0.965+0.07*grain(px)),ss(-0.05,0.22,w-v)); o=vec4(c,1.0);
}
