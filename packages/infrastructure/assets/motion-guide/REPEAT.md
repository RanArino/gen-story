# A motion that is repeated for every photo

The film plays this motion once per photo and joins the turns without a cut. The shaders, cues, colours and sounds are the same each time. Only params with a `picture`, and tracks, get new values.

`pictures` are always these three, in this order: `earlier` (source before), `drawing` (source drawing), `photo` (source photo), all with photo 0.

- `pic_earlier` is the whole previous photo, or blank warm paper for the first. **At t = 0 the screen is exactly `pic(pic_earlier, px)`**, and it must still be true if nothing has started yet. The technique then carries it away: it is covered, washed out, unpicked, peeled off. It must work on any picture and on blank paper.
- `pic_drawing` arrives, lives, and turns into `pic_photo`, which has the same composition.
- `pic_photo` is what the turn comes to rest on. The creator chooses per film what that is: the real photo, or the same drawing again when the film stays drawn. The motion must be complete in both cases, so the main event happens in the drawing, never in the change to the photo, and the change itself is a gentle settling. Any rim, flash or shadow it leaves is multiplied by how much the two pictures differ, `ss(0.0,0.02,length(picSoft(pic_photo,px,6.0)-picSoft(pic_drawing,px,6.0)))`, so that nothing is left when they are the same.
- **From 1.0 s before the end the screen is exactly `pic(pic_photo, px)`**, because the next turn starts from it.
- 7 to 10 seconds. The picture has arrived by about 40%, the main event is at about 65%.

Two params are required, because the creator can change them after you:

- `focus` (point, on the drawing): the one place this photo is about. The arrival starts there or the main event happens there, and the photo comes up from there. Moving this point must visibly move the event, so derive it from `pt_focus` and never from a second param. A map may use it as its `drops`.
- `strength` (number, picture null, value 1): multiplies every living movement (wind, water, swinging, flicker). The film must be correct from 0 to 2.

Things that only some photos have are params of kind areas or points with a `part`: a short Japanese name the creator reads on a switch, such as 草や葉, 水の流れ, 灯り. Offer 3 to 6 that suit the photos of the plan. Any of them may be empty, so loops and masks must work with nothing in them, and a map may not start from one. All other params have `part` null.

A sound that belongs to such a thing names it in `each`: for points it plays once per entry, for areas it plays as usual, and in both cases it is silent when the photo has none. Beds end within the turn or fade under the next one.

One small thing that travels through every photo and ends on the focus ties the film together.
