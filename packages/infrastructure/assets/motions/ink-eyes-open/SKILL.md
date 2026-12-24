---
name: ink-eyes-open
description: "墨の点睛. 目が合って、息が止まる瞬間. 墨の御朱印帳. 筆が道と森を描き、朱がにじみ、最後に目が入って現実の色が広がる"
---

# 墨の点睛

- **Feeling:** 目が合って、息が止まる瞬間
- **Style:** 墨の御朱印帳
- **Motion:** 筆が道と森を描き、朱がにじみ、最後に目が入って現実の色が広がる
- **Sound:** 筆、足音、風、そして目が入る前の無音
- **Photos needed:** 2

## How to place it on new photos

Fits a place you climb or walk through, followed by someone or something that looks straight at you: an animal, a statue, a doll, a friend.

1. Photo 1 is the way there. Photo 2 is the one who looks back; both eyes, or at least one, must be visible.
2. Find the eyes on the drawing first. Everything else follows from them.
3. Outline the subject closely. Strokes around it stop at that line, and it is painted last.
4. Keep about half a second of silence before the first eye. Nothing else may sound there.
5. If the subject has no ears that could move, set earReach to 1.

## What never changes

The shaders, the arrival maps and the sound design. Reuse changes parameter values and what the drawings show, nothing else.

## Measured on each new drawing

- `climbTo` (point, on `first`): Where the path leads; the view moves toward it.
- `path` (areas, on `first`): The path or stairs, painted from the near end upward.
- `leavesOne` (areas, on `first`): Foliage or anything else the wind can move.
- `leavesFrom` (point, on `first`): Upper left corner of the area leaves fall from.
- `trunksOne` (paths, on `first`): Four to six boldest lines of the drawing (trunks, pillars, edges of the path), in the order a painter would lay them.
- `colourFrom` (points, on `first`): Where the accent colour is, strongest place first; third value delays a drop (0..1).
- `subject` (areas, on `second`): Exact outline of the animal, person or figure that looks at us.
- `leavesTwo` (areas, on `second`): Foliage above and around the subject, not the subject itself.
- `trunksTwo` (paths, on `second`): Four to six boldest lines around the subject. They must not cross it.
- `eyeOne` (point, on `second`): Centre of the first eye. Be exact to a few pixels.
- `eyeTwo` (point, on `second`): Centre of the second eye. For a profile, repeat the visible eye.
- `eyeRadius` (number, on `second`): Radius of one eye in pixels.
- `colourFromEyes` (points, on `second`): Real colour starts here: the eyes.
- `earOneRoot` (point, on `second`): Base of the first ear.
- `earOneTip` (point, on `second`): Tip of the first ear.
- `earTwoRoot` (point, on `second`): Base of the second ear.
- `earTwoTip` (point, on `second`): Tip of the second ear.
- `earReach` (number, on `second`): Width of an ear in pixels; 1 when nothing should twitch.
- `chest` (point, on `second`): Centre of the body that breathes.
- `chestSize` (point, on `second`): Half width and half height of that body.
- `closeTo` (point, on `second`): Centre of the close view: face and shoulders.
- `closeZoom` (number, on `second`): How close the view goes: the face should fill about a quarter of the width.

## Timeline

- 0.45 s `firstStroke`: The first brush stroke touches the paper.
- 0.75 s `firstWash`: Pale wash begins under the strokes.
- 1.35 s `firstFill`: Small strokes begin to fill the drawing.
- 1.9 s `leaves`: Leaves begin to fall.
- 2.15 s `colour`: The accent colour starts to seep in.
- 2.3 s `firstWashEnd`: Pale wash has covered the sheet.
- 3 s `firstFillEnd`: The first drawing is complete.
- 3.35 s `steps`: First of three footsteps; the others follow after 0.485 s each.
- 3.7 s `colourEnd`: The accent colour has spread.
- 4.25 s `white`: White light starts to swallow the first picture.
- 5 s `second`: Only light is left; the second sheet begins.
- 5.25 s `secondWash`: Pale wash of the second drawing begins.
- 5.5 s `secondStroke`: First strokes of the second drawing.
- 6.2 s `secondFill`: Small strokes begin around the subject.
- 6.7 s `secondWashEnd`: Second wash is done.
- 8.3 s `paintSubject`: The subject itself begins to be painted.
- 8.3 s `closeIn`: The view starts moving closer.
- 9.7 s `paintSubjectEnd`: The subject is painted, except its eyes.
- 9.8 s `still`: The wind dies down.
- 10.2 s `closeInEnd`: The view has arrived.
- 10.42 s `openOne`: The first eye is dotted in after a silence.
- 10.82 s `openTwo`: The second eye.
- 11.05 s `breath`: It breathes in and its ears move.
- 11.55 s `reality`: Real colour starts to spread from the eyes.
- 12.1 s `openOut`: The view opens again.
- 13.9 s `realityEnd`: The photo is complete.
- 14.1 s `openOutEnd`: The whole photo is in view and stays still.
