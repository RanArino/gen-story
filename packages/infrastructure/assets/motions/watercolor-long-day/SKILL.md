---
name: watercolor-long-day
description: "水がはこぶ一日. 一日がほどけ、灯りへ帰っていく. 透明水彩. 昼の青、夕焼け、夜が水のように紙を満たし、風に乗った短冊が灯りまで旅をする"
---

# 水がはこぶ一日

- **Feeling:** 一日がほどけ、灯りへ帰っていく
- **Style:** 透明水彩
- **Motion:** 昼の青、夕焼け、夜が水のように紙を満たし、風に乗った短冊が灯りまで旅をする
- **Sound:** 鉛筆、水、草の風、川、虫、灯りと風鈴
- **Photos needed:** 3

## How to place it on new photos

Fits three moments of one day, or three stages of one journey, that end where lights are on.

1. Order the photos: open daylight, low sun, then a place with several lamps.
2. Trace what moves in each: field, water, near grass, and the things that hang at the last place.
3. List every lamp far to near with its glow radius. The sound rises with them and the photo appears from them.
4. Let the slip fly through free space, pass the sun at dusk, and end on what hangs.
5. If nothing hangs there, trace leaves or cloth. If there is no river, leave it empty.

## What never changes

The shaders, the arrival maps and the sound design. Reuse changes parameter values and what the drawings show, nothing else.

## Measured on each new drawing

- `noonDrops` (points, on `noon`): Where water touches the noon sheet: sky first, ground last (third value 0..1).
- `noonSky` (areas, on `noon`): Sky of the first picture.
- `field` (areas, on `noon`): Grass, crops, sea or leaves that show gusts.
- `horizon` (number, on `noon`): Height (y) of the far edge of that field.
- `duskDrops` (points, on `dusk`): Where dusk starts: the sun.
- `duskSky` (areas, on `dusk`): Sky of the second picture.
- `sun` (point, on `dusk`): The sun, or where the light comes from.
- `river` (areas, on `dusk`): Moving water, road light or rails. Empty when there is none.
- `riverFrom` (point, on `dusk`): Where the flow comes from.
- `riverTo` (point, on `dusk`): Where it goes.
- `duskGrass` (areas, on `dusk`): Near grass that sways.
- `nightDrops` (points, on `evening`): Where night starts: the darkest corners.
- `nightSky` (areas, on `evening`): Sky of the third picture.
- `ground` (areas, on `evening`): Road or floor.
- `nightLeaves` (areas, on `evening`): Leaves against the evening sky. May be empty.
- `hanging` (areas, on `evening`): What swings when the wind arrives: chimes, noren, flags, lanterns.
- `breezeFrom` (point, on `evening`): Far end of that row.
- `breezeTo` (point, on `evening`): Near end of that row.
- `lamps` (points, on `evening`): Every lamp and lit window: x, y, glow radius. In lighting order, far to near.

## Timeline

- 0.15 s `pencil`: Pencil lines start.
- 1 s `noon`: The first drop of blue.
- 1.35 s `pencilEnd`: Pencil lines are drawn.
- 2.5 s `wind`: Wind starts over the field.
- 4.1 s `noonEnd`: Noon has dried.
- 4.75 s `dusk`: Sunset floods the sheet.
- 7.3 s `duskEnd`: Sunset has dried.
- 8.2 s `night`: Night floods the sheet.
- 9.7 s `lightUp`: The first lamp; all are lit two seconds later.
- 10.4 s `nightEnd`: Night has dried.
- 11.45 s `arrive`: The slip arrives and what hangs there starts to swing.
- 12.7 s `real`: The photo appears from the lamps.
- 14.4 s `realEnd`: The photo is complete and stays still.
