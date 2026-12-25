void main(){
  float zin=ease(seg(cue_closeIn,cue_closeInEnd)), zout=ease(seg(cue_openOut,cue_openOutEnd)), m=zin*(1.0-zout), z=1.0+(num_closeZoom-1.0)*m;
  vec2 half_=0.5*RES/z, at=clamp(mix(0.5*RES,pt_closeTo,min(1.0,m*1.6)),half_,RES-half_); vec2 px=(uv*RES-0.5*RES)/z+at;
  vec2 q=px+breeze(px,inArea(area_leavesTwo,px)*0.75*(1.0-ease(seg(cue_still,cue_openOne+0.03))));
  q=joint(q,pt_earOneRoot,pt_earOneTip,num_earReach,0.22*flick(cue_breath+0.07)); q=joint(q,pt_earTwoRoot,pt_earTwoTip,num_earReach,-0.18*flick(cue_breath+0.25));
  float breath=3.2*pulse(cue_breath,0.95)+1.2*sin(t*2.2)*seg(cue_still-0.3,cue_still+0.2)*(1.0-seg(cue_openOne-0.12,cue_openOne+0.08));
  vec2 b=(q-pt_chest)/pt_chestSize; q-=normalize(q-pt_chest+0.01)*exp(-dot(b,b))*breath;
  vec2 face=0.5*(pt_eyeOne+pt_eyeTwo); float shock=seg(cue_openTwo+0.04,cue_openTwo+0.93); q+=normalize(px-face+0.01)*bump(length(px-face),shock*1500.0,70.0)*14.0*(1.0-shock)*step(0.001,shock);
  vec3 paper=col_paperTwo; vec3 A=pic(pic_second,q), soft=picSoft(pic_second,q,4.6), pool=picSoft(pic_second,q,2.6);
  // The eyes stay unpainted inside their own outline until they are dotted in.
  for(int i=0;i<2;i++){ vec2 e=i==0?pt_eyeOne:pt_eyeTwo; float k=i==0?seg(cue_openOne,cue_openOne+0.38):seg(cue_openTwo,cue_openTwo+0.38), R=num_eyeRadius/11.0;
    float d=length((q-e)*vec2(1.0,1.12))/R+(vn(q*0.5)-0.5)*1.2; if(d>14.0) continue; float dark=0.0; for(int j=0;j<8;j++){ float an=float(j)*0.7854; dark=max(dark,lum(pic(pic_second,q+vec2(cos(an),sin(an))*1.7*R))); }
    float hole=ss(13.0,10.5,d)*max(ss(0.36,0.24,dark),ss(5.6,4.4,d)); vec3 blank=mix(paper,soft,0.35)*(0.93+0.05*vn(q*0.4)); A=mix(A,mix(blank,mix(vec3(0.05,0.045,0.05),A,ss(0.45,1.0,k)),ss(d-1.0,d+1.5,k*20.0-1.0)),hole); }
  vec3 c=inkSheet(px,A,soft,pool,map_washTwo,map_brushTwo,paper);
  float R0=1.5*seg(cue_reality,cue_realityEnd);
  if(R0>0.0){ float pt=R0-(spread(map_colourTwo,px)+(fbm(px*0.017+3.0)-0.5)*0.22); vec3 Q=pic(pic_real,px), Pc=picSoft(pic_real,px,4.0); vec3 stain=mix(c,clamp(min(Pc/max(lum(Pc),0.10),vec3(1.9))*lum(c),0.0,1.0),0.95); c=mix(c,stain*(1.0-0.22*bump(pt,0.03,0.04)),ss(0.0,0.10,pt)); c=mix(c,Q,ss(0.10,0.34,pt)); }
  c*=mix(0.965+0.07*grain(uv*RES),1.0,ss(0.1,0.4,R0)); o=vec4(c,1.0);
}
