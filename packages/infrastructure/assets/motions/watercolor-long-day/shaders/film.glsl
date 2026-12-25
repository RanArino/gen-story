void main(){
  vec2 px=uv*RES; if(t<cue_dusk){ o=vec4(before(pass_noonSheet,px),1.0); return; } if(t<cue_night){ o=vec4(before(pass_duskSheet,px),1.0); return; }
  vec2 q=px; float along=dot(px-pt_breezeFrom,pt_breezeTo-pt_breezeFrom)/dot(pt_breezeTo-pt_breezeFrom,pt_breezeTo-pt_breezeFrom), G=max(0.0,t-cue_arrive+0.45)-along*0.55, go=ss(0.0,0.25,G)*(0.35+0.65*exp(-max(0.0,G-0.4)*0.7)), size=mix(0.30,1.0,sat1(along));
  q.x-=inArea(area_hanging,px)*sin(t*7.4+h1(vec2(floor(px.x/(58.0*size+6.0)),2.0))*6.28)*14.0*size*go; q+=inArea(area_nightLeaves,px)*vec2(6.0*sin(t*2.0+px.y*0.03),4.0*sin(t*2.7+px.x*0.04));
  float x=waterEdge(map_nightWater,px,seg(cue_night,cue_nightEnd),14.0); vec2 u=clamp(q+swirl(px,x),vec2(2.0),RES-2.0); vec3 A=pic(pic_evening,u), cold=vec3(0.42,0.47,0.74);
  vec3 off=A*vec3(0.25,0.31,0.57)+vec3(0.015,0.025,0.075); off=mix(off,A*vec3(0.50,0.56,0.78),inArea(area_ground,px)); off=mix(off,A*vec3(0.66,0.72,0.90),inArea(area_nightSky,px));
  float L=0.0, H=0.0, rag=(fbm(px*0.085)-0.5)*0.5; for(int i=0;i<n_lamps;i++){ vec4 l=pts_lamps[i]; float on=easeOut(seg(cue_lightUp+2.0*pow(l.w,0.9),cue_lightUp+2.0*pow(l.w,0.9)+0.34)); if(on<=0.0) continue; float r=length(px-l.xy)/l.z+rag; L+=on*exp(-r*r*0.55)*1.5; H+=sin(3.1416*on)*exp(-r*r*0.30); }
  L=max(sat1(L),ease(seg(cue_arrive+0.05,cue_arrive+0.85))); A=mix(off,A*(1.0+0.05*(vn(vec2(t*3.0,floor(px.x/70.0)))-0.5)*L),L)+vec3(0.23,0.13,0.044)*H;
  vec3 c=flood(before(pass_duskSheet,runoff(px,x)),A,picSoft(pic_evening,u,5.0)*cold,picSoft(pic_evening,u,2.8)*cold,px,x); if(t>=cue_night+0.4) slip(c,px,vec3(0.90,0.84,0.86));
  float R0=seg(cue_real,cue_realEnd); if(R0>0.0){ float d=9.0; for(int i=0;i<n_lamps;i++) d=min(d,length(px-pts_lamps[i].xy)/900.0); float k=R0*1.75-d-(fbm(px*0.012)-0.5)*0.26-0.05; float other=ss(0.0,0.02,length(picSoft(pic_real,px,6.0)-picSoft(pic_evening,px,6.0))); c*=1.0-0.20*other*bump(k,0.0,0.03)*(1.0-ss(0.8,1.0,R0)); c=mix(c,pic(pic_real,px),ss(0.0,0.20,k)); }
  o=vec4(clamp(c,0.0,1.0),1.0);
}
