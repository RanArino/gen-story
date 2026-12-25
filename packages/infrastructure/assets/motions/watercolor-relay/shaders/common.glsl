float wetEdge(vec2 px){ return seg(cue_water,cue_waterEnd)*2.08-min(spread(map_water,px)+(fbm(px*0.011+3.0)-0.5)*0.20+(vn(px*0.055)-0.5)*0.035,1.22)-0.33; }
vec2 swirl(vec2 px, float x){ return (vec2(fbm(px*0.009+vec2(t*0.25,0.0)),fbm(px*0.009+vec2(5.0,-t*0.2)))-0.5)*70.0*(1.0-ss(0.20,0.46,x)); }
// Clear water loosens the earlier picture down to paper and pencil, then the colour runs in.
vec3 flood(vec3 under, vec3 sheet, vec3 A, vec3 soft, vec3 mid, vec2 px, float x){
  float clear=ss(-0.14,-0.015,x), a1=ss(0.0,0.03,x), a2=ss(0.07,0.24,x), a3=ss(0.20,0.46,x), g=grain(px*0.8); vec3 wet=mix(col_paper,soft,0.62);
  vec3 bleed=mix(under,under*0.55+sheet*0.55,ss(-0.15,-0.07,x)); vec3 c=mix(bleed,sheet*mix(vec3(1.0),soft,0.38),clear); c*=1.0-bump(x,-0.135,0.010)*0.16; c=mix(c,c*mix(vec3(1.0),wet,0.5)*0.5+wet*0.5,a1); c=mix(c,mix(soft,mid,0.75),a2); c=mix(c,A,a3);
  c*=1.0-bump(x,0.016,0.013)*0.42*(1.0-soft*0.7); c+=bump(x,0.075,0.03)*0.05; c*=1.0-(g-0.5)*(1.0-a3)*a1*0.20; return c+(fbm(px*0.012+vec2(t*0.35,-t*0.2))-0.5)*0.16*a1*(1.0-a3);
}
// A paper slip rides the wind through every photo and always ends on the focus.
void slip(inout vec3 c, vec2 px){
  if(t<trk_slip[0].x||t>cue_arrive+0.3) return; vec3 k0=track_slip(min(t,cue_arrive)); float settle=ease(seg(cue_arrive-1.1,cue_arrive)); k0.xy=mix(k0.xy,pt_focus,settle);
  float turn=(sin(t*2.3)*1.3+t*1.1)*(1.0-settle)+settle*0.2, len=k0.z*1.45, on=1.0-seg(cue_arrive,cue_arrive+0.3);
  vec2 d=rot(turn)*(px-k0.xy); d.x+=sin(d.y/len*3.0+t*9.0)*len*0.10; d.x/=max(0.22,abs(cos(t*3.1+turn))); vec2 k=abs(d)-vec2(len*0.19,len*0.62); float s=max(k.x,k.y)+(vn(px*0.2)-0.5)*1.5, sh=ss(9.0,-6.0,max(abs(d.x-9.0)-len*0.19,abs(d.y-12.0)-len*0.62)); c*=1.0-0.20*sh*on;
  vec3 sc=mix(vec3(0.985,0.965,0.93),vec3(0.90,0.42,0.40),ss(2.0,0.0,abs(d.x+sin(d.y*0.12)*2.0)-len*0.018)*ss(len*0.45,len*0.40,abs(d.y))*0.6)*(0.93+0.1*grain(px*0.8)); c=mix(c,sc,ss(1.2,-1.2,s)*on); c=mix(c,vec3(0.35,0.33,0.38),ss(1.6,0.4,abs(s))*0.55*on);
}
