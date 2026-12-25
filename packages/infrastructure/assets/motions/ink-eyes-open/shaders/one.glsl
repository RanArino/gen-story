void main(){
  vec2 px=uv*RES; float climb=0.0, bob=0.0;
  for(int i=0;i<3;i++){ float f=cue_steps+float(i)*0.485; climb+=easeOut(seg(f,f+0.55)); bob+=pulse(f,0.42)*9.0; }
  float z=1.02+0.02*ease(seg(0.0,cue_steps-0.05))+climb*0.30+0.12*ease(seg(cue_white+0.05,cue_second+0.2));
  vec2 at=mix(0.5*RES,pt_climbTo,(1.0-1.0/z)*0.6); at.y-=bob/z;
  px=rot(0.006*sin(climb*3.14159))*((px-0.5*RES)/z)+at;
  vec2 q=px+breeze(px,inArea(area_leavesOne,px)*(0.35+0.65*seg(2.0,3.0)));
  vec3 paper=sheetNow(); vec3 A=pic(pic_first,q), soft=picSoft(pic_first,q,4.6), pool=picSoft(pic_first,q,2.6);
  float tt=spread(map_colourOne,px)+(fbm(px*0.02)-0.5)*0.16, T=1.25*seg(cue_colour,cue_colourEnd); float ta=ss(-0.02,0.10,T-tt), front=bump(T-tt,0.02,0.05)*step(0.01,T);
  vec3 ink=mix(vec3(0.10,0.095,0.10),paper,pow(lum(A),1.05));
  soft=mix(mix(vec3(0.1),paper,lum(soft)),soft,ta); pool=mix(mix(vec3(0.1),paper,lum(pool)),pool,ta); A=mix(ink,mix(A,A*A*1.05,front*0.8),ta);
  vec3 c=inkSheet(px,A,soft,pool,map_washOne,map_brushOne,paper);
  o=vec4(c*(0.965+0.07*grain(uv*RES)),1.0);
}
