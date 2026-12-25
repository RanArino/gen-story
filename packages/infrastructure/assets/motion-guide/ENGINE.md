# How a motion is written

A motion is data plus WebGL2 fragment shaders. Nothing else runs. Every frame depends only on `t` (seconds), so there is no memory between frames.

**The one rule:** everything that depends on this particular photo goes into `params`. Shaders, maps and sounds must work unchanged on another photo. Never write a coordinate of a thing in the picture into a shader.

Coordinates are pixels of the film, origin top left, y downward: 1080 x 1440 (portrait) or 1440 x 1080 (landscape). Every picture fills the film exactly, so the same pixel means the same place in a drawing and in its photo.

## pictures

`drawing` needs a `prompt`. `photo` is what the film ends on (prompt null): the real photo, or its drawing when the creator wants the film to stay drawn. In shaders a picture is `sampler2D pic_<name>`.

## params (names in camelCase, each name once across all kinds)

| kind   | values                                                               | in shaders                                                                                       |
| ------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| cue    | `[[seconds]]`                                                        | `const float cue_<name>`                                                                         |
| number | `[[v]]`                                                              | `const float num_<name>`                                                                         |
| color  | `[[r,g,b]]` 0..1                                                     | `const vec3 col_<name>`                                                                          |
| point  | `[[x,y]]`                                                            | `const vec2 pt_<name>`                                                                           |
| points | `[[x,y,z?,w?],...]`, at most 64, in acting order                     | `uniform vec4 pts_<name>[64]`, `const int n_<name>`; missing z is 0, missing w is the order 0..1 |
| track  | `[[seconds,x,y,size],...]`                                           | `vec3 track_<name>(time)` gives smooth x, y, size; raw `trk_<name>[64]`, `n_<name>`              |
| paths  | `[[radius,delay,duration,x,y,x,y,...],...]` one brush stroke per row | used by maps and sounds only                                                                     |
| areas  | `[[x,y,x,y,x,y,...],...]` polygons, may be empty                     | `sampler2D area_<name>`, read with `inArea(area_<name>, px)` 0..1                                |

`part` is null unless the param is something a photo may lack (see the repeat rules when they are given). `meaning` tells a later reader what to look for in a different photo. `picture` names the drawing the values are measured on (null for times and colours).

## maps: when does each point of the sheet appear?

- `strokes`: a brush. `brush` lays the named `paths` starting at a cue. `groups` cover an `area` (or everything outside it, or the sheet when null) with small strokes between two cues; `order` is up, down, left, right, center or point; `angle` in degrees or null to follow the marks of the drawing. Read with `painted(map_x, px, 0.05)` (0..1 now) and `strokeAt(map_x, px)` (x: seconds since painted, y: bristle 0..1). Also good for stitches, chalk, gold leaf, woven threads. Typical: radius 15-30, spacing a little more than radius, length 95-300, seconds 0.1-0.2, jitter 0.03-0.6, dry 0.2-0.5; for wide washes radius 70, spacing 85, length 600, seconds 0.45.
- `wash`: water, ink, light or frost spreading from `drops` (a points param, or one point; z delays a drop 0..1), held back by edges of `picture`. hold 0-5, rough 0.6-0.9. Read with `spread(map_x, px)`, 0..1.1. Compare it with your own progress 0..1.3.
- `rub`: a round pad rubbing in rows (rows 4-7, radius 80-100, loops 20-30). Also read with `spread`.

Fields that do not belong to the kind are null.

## passes

Each pass is GLSL with `void main()` that reads `uv` (0..1) and writes `o` (vec4). `px = uv*RES`. Earlier passes are `sampler2D pass_<name>`, read with `before(pass_x, px)`; a pass outside its from/to cues is black. The last pass is the screen and has from and to null. `common` is put before every pass; put shared functions there. Only the last pass may use names of earlier passes, so do not mention `pass_` in common. Do not redefine helper names.

Helpers: `t`, `RES`, `h1(vec2)` hash, `vn(vec2)` value noise, `fbm(vec2)`, `grain(px)`, `lum(vec3)`, `sat1`, `ss(a,b,x)` smoothstep, `bump(x,centre,width)`, `seg(a,b)` progress of t from a to b, `ease(x)`, `easeOut(x)`, `rot(angle)` mat2, `pic(sampler,px)`, `picSoft(sampler,px,level)` blurred (levels 1-6), `inArea`, `spread`, `painted(map,px,seconds)`, `strokeAt(map,px)`, `before(pass,px)`, `flow(sampler,px,direction,amount,rate)` endless drift, `joint(p,pivot,tip,radius,angle)` turns a small part such as an ear, `maple(p)` leaf distance.

Limits: loops need constant bounds (`for(int i=0;i<n_x;i++)`), at most about 150 texture reads per pixel, 16 textures used per pass, no `#version`, `#extension` or `#pragma`. Write floats with a decimal point. Do not call `texture` inside a condition that varies per pixel when it needs mipmaps; compute it first.

## sounds

Every sound starts at a cue plus `offset`. `repeat` events are spread over `over` seconds (`scatter` 0 regular to 1 loose) and pan from `pan` to `panTo` (-1..1). `each` makes one event per entry of a points or paths param instead, panned to its place; for paths the time and length follow the strokes. With an areas param the sound plays as usual, but only when there is such an area. `notes` are midi numbers taken in turn (rising list = rising melody); otherwise `pitch` in Hz, 0 for the voice's own.

Voices: noise (band at pitch, gliding to pitchTo, `rough`/`rate` flutter), tone (soft sine; `attack` 0.5+ makes a pad), pluck, glass, bell, brush, rub (pad strokes for `seconds`), press (thud), step, drop, wind, water, bird, cicada. shape: hit, swell, fade, steady (for noise, wind, water). Typical gain: events 0.1-0.4, beds 0.05-0.15, pads 0.03-0.05. echo 0.1 close, 0.8 large space. Unused numbers are 0, unused `each` is null, `notes` may be empty, attack 0.004.

## Craft

- Look at the drawing with the grid and measure. An eye or lamp must be right within a few pixels, an outline within ten.
- The leading edge is what makes a technique believable: wet ink settles, pigment gathers at a rim, a thread catches light, paper throws a small shadow.
- Move the view little, and with a reason. Never let the sheet's border show by accident.
- Large areas always need slow life; nothing may freeze by accident. Before the main event, let everything stop.
- End: `c = mix(c, pic(pic_<photo>, px), ...)` reaches exactly the photo with zoom 1, no grain and no tint, and stays still until the end.
