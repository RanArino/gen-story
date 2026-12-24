---
name: woodblock-night-lights
description: "一版ずつ灯る夜. 灯った夜の静かな高揚. 浮世絵(四色の木版). 金・朱・緑・藍を一版ずつ刷り、灯りが下から順にともり、波紋の中から写真が現れる"
---

# 一版ずつ灯る夜

- **Feeling:** 灯った夜の静かな高揚
- **Style:** 浮世絵(四色の木版)
- **Motion:** 金・朱・緑・藍を一版ずつ刷り、灯りが下から順にともり、波紋の中から写真が現れる
- **Sound:** 版を置く音、ばれん、灯りの音、水滴
- **Photos needed:** 1

## How to place it on new photos

Fits a night or dusk with artificial light, best with a building and still water.

1. One photo is enough. It must have clear lit and dark parts.
2. Trace the bank for `water` and set `waterline` where the building meets its reflection.
3. List `storeys` from the first light to the last; the plucked notes rise with them. `tower` is only for a narrow upright building seen from the front. For a street, a facade or anything slanted leave it empty and put its lamps, spread over the picture, in `lanterns`. There is always at least one lantern.
4. Put `dropTwo` inside the reflection. The photo opens from that ring.
5. Without water, leave `water` empty, set `waterline` to the picture height and `moonSize` to 0. The leaves then land on the ground.

## What never changes

The shaders, the arrival maps and the sound design. Reuse changes parameter values and what the drawings show, nothing else.

## Measured on each new drawing

- `waterline` (number, on `night`): Height (y) where things meet their reflection. Without water, 1440.
- `water` (areas, on `night`): The water surface, along the bank. Empty when there is none.
- `tower` (areas, on `night`): A narrow upright building, seen from the front, that lights up storey by storey in level steps. Only the real one, not its reflection. Empty for a wide or slanted building: the steps would show as hard edges.
- `storeys` (points, on `night`): Middle of each storey or lit row, in lighting order.
- `lanterns` (points, on `night`): The real light sources. Light spreads from them.
- `branch` (areas, on `night`): Near branches or banners that sway.
- `leaves` (points, on `night`): Where leaves (or petals) let go. The first two land on dropOne and dropTwo. Third value: seconds after the lights.
- `dropOne` (point, on `night`): A calm place on the water.
- `dropTwo` (point, on `night`): A place on the water inside the main reflection. The photo opens from here.
- `moon` (point, on `night`): Empty dark water for the moon reflection.
- `moonSize` (number, on `night`): Moon radius; 0 for no moon.
- `lookAt` (point, on `night`): Where the view leans: the most beautiful part of the reflection.

## Timeline

- 0.7 s `gold`: The gold block is pressed.
- 1.75 s `goldEnd`: Gold is printed.
- 2 s `red`: The red block.
- 2.85 s `redEnd`: Red is printed.
- 3.08 s `green`: The dark green block.
- 3.75 s `greenEnd`: Green is printed.
- 4 s `night`: Night itself is printed last.
- 5.35 s `nightEnd`: The print is finished and we dive into it.
- 6.3 s `lights`: The first light comes on; one storey every 0.27 s.
- 7.9 s `look`: The view leans down to the water.
- 9.15 s `landOne`: The first leaf touches the water.
- 9.6 s `moonRise`: The moon appears in the water.
- 11.35 s `landTwo`: The second leaf touches the water.
- 11.45 s `real`: The ring opens into the photo.
- 13.3 s `realEnd`: The photo is complete and stays still.
