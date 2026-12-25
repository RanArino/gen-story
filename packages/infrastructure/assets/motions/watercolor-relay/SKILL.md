---
name: watercolor-relay
description: "水がつなぐ。見てきた景色が、次の景色へにじんでいく。透明水彩。前の写真が水でほどけ、次の景色が水彩でにじみ出る。風に乗った短冊が、どの写真も旅をする"
---

# 水がつなぐ

- **Feeling:** 見てきた景色が、次の景色へにじんでいく
- **Style:** 透明水彩
- **Motion:** 前の写真が水でほどけ、次の景色が水彩でにじみ出る。風に乗った短冊が、どの写真も旅をする
- **Sound:** 水、草の風、川、灯り、風鈴
- **Photos needed:** any number; the motion is repeated for each

## How to place it on new photos

Fits any run of photos from one day or one journey. Use as many as you like; the water carries each one into the next.

1. Find the focus: the one place this photo is about, such as a peak, the sun, a face of a building or the nearest lantern. Prefer a place away from the exact centre.
2. Trace only what would really move here. Most photos have one or two of the parts; leave the others empty. That difference is what makes each photo its own.
3. Trace leaves and grass generously, but keep out poles, houses, people and roads.
4. For water, put flowFrom and flowTo along the current, at least 200 pixels apart.
5. List lamps in the order they should light, far to near. The radius is the glow you see around it.
6. Let the slip enter from the side with the most free space and end at the focus.

## What never changes

The shaders, the arrival maps, the times, the colours and the sound design, for every photo of a film. Reuse changes parameter values and what the drawings show, nothing else.

## Measured on each new drawing

- `focus` (point, on `drawing`): The one place this photo is about. The water starts here, the slip lands here and the photo comes up from here.
- `sway` (areas, on `drawing`): Grass, crops, leaves or cloth that show gusts.
- `sky` (areas, on `drawing`): Open sky with clouds, without buildings, wires or branches in it.
- `river` (areas, on `drawing`): Moving water. Only the water itself.
- `flowFrom` (point, on `drawing`): Where the water comes from. Any point when there is no water.
- `flowTo` (point, on `drawing`): Where it goes. Any other point when there is no water.
- `swing` (areas, on `drawing`): What hangs and can swing: chimes, noren, flags, paper lanterns.
- `lamps` (points, on `drawing`): Every lamp and lit window: x, y, glow radius, in lighting order. Only where glowing lamps are what the photo is about; leave it empty for street lamps by day or at sunset.
- `slip` (track, on `drawing`): Flight of the paper slip: seconds, x, y, size. It enters from outside the sheet at 0.6 s, crosses the free space of this photo and is at the focus at 5.4 s.

## Timeline

- 0.35 s `water`: Clear water touches the focus and loosens the earlier picture.
- 2.2 s `wind`: Wind starts.
- 3.4 s `waterEnd`: The colours have run in and dried.
- 3.5 s `lights`: The first lamp; all are lit when the slip arrives.
- 5.4 s `arrive`: The slip arrives at the focus and what hangs starts to swing.
- 5.8 s `real`: The photo comes up from the focus.
- 7.2 s `realEnd`: The photo is complete and stays still.
