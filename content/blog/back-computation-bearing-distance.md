---
title: "Back-computation: bearing and distance from two coordinates, without the quadrant mistake"
description: How to compute the bearing and distance between two beacons from their coordinates, why atan(ΔE/ΔN) gives wrong answers in three quadrants, and a worked example.
answer: Take ΔE and ΔN between the two beacons. The distance is √(ΔE² + ΔN²). The whole-circle bearing is atan2(ΔE, ΔN), converted to 0–360°. If you use plain atan(ΔE/ΔN) you must correct for the quadrant yourself, and that is where most back-computation mistakes come from.
problem: Bearings off by 180° when you back-compute from coordinates
date: 2026-12-10
order: 2
tags: back computation, BARC, bearing, distance, coordinates, COGO
---

Back-computation (some call it BARC, bearing and range from coordinates) is the job you do whenever someone hands you coordinates instead of a field book: re-establishing a client's old beacons, checking a plan before you sign it, or setting out from a layout. The arithmetic is short. The trap is the quadrant.

## The formula

Given beacon A (E₁, N₁) and beacon B (E₂, N₂):

- ΔE = E₂ − E₁
- ΔN = N₂ − N₁
- Distance AB = √(ΔE² + ΔN²)
- Bearing AB = atan2(ΔE, ΔN), then add 360° if the result is negative

Note the order: **ΔE first, then ΔN**. Surveying bearings are measured clockwise from north, so it's the reverse of the maths-textbook atan2(y, x).

## Worked example

Two beacons from an adjusted traverse:

| Beacon | Easting (m) | Northing (m) |
| --- | --- | --- |
| A | 294,397.889 | 992,185.057 |
| B | 294,467.877 | 992,114.844 |
| C | 294,382.793 | 992,029.673 |

**A to B:** ΔE = +69.988, ΔN = −70.213.
Distance = √(69.988² + 70.213²) = **99.137 m**.
Bearing = atan2(69.988, −70.213) = **135° 05′ 31″**.

**B to C:** ΔE = −85.084, ΔN = −85.171.
Distance = **120.388 m**. Bearing = **224° 58′ 15″**.

## Where it goes wrong

On a calculator without atan2, people compute atan(ΔE/ΔN) and correct by hand:

| ΔE | ΔN | Quadrant | Bearing = |
| --- | --- | --- | --- |
| + | + | NE | atan(ΔE/ΔN) |
| + | − | SE | 180° + atan(ΔE/ΔN) |
| − | − | SW | 180° + atan(ΔE/ΔN) |
| − | + | NW | 360° + atan(ΔE/ΔN) |

Skip the correction for A to B and atan(69.988 ÷ −70.213) gives −44.908°. Add 360° out of habit and you get 315° 05′ 31″, exactly 180° out. Skip it for B to C and you get 44° 58′, again 180° out. Neither looks obviously wrong when you're tired, because both are "nice" bearings.

Two more special cases catch people:

- **ΔN = 0** (the line runs due east or west). atan(ΔE/0) is a division by zero. The bearing is 90° if ΔE is positive and **270°** if ΔE is negative. We've seen software return 90° for both.
- **ΔE = 0** (due north or south). The bearing is 0° if ΔN is positive and 180° if it is negative.

## Sanity checks that take five seconds

1. **Look at the signs.** Negative ΔE means the bearing is between 180° and 360°. Negative ΔN means it's between 90° and 270°. If your answer disagrees, it's wrong.
2. **Back bearing.** The bearing B to A must be the bearing A to B ± 180°.
3. **Compare with the plan.** Adjusted bearings differ from observed ones by seconds, not degrees. Above, the observed leg was 135° 05′ 40″ over 99.140 m and the back-computed one is 135° 05′ 31″ over 99.137 m: a few seconds and a few millimetres, which is exactly what the adjustment should do.

## In SealedPlan

The **Back-calc** tab of the free Field Calculator takes a list of coordinates and gives each leg's bearing (in degrees, minutes and seconds) and distance, closing back to the first beacon if you want the full boundary. It uses atan2, so the quadrant and the due-east/due-west cases are handled. You can save the result as a plot on the drawing, or share it as text.

In the workspace itself, every boundary line on the drawing already carries its bearing and distance, computed the same way from the beacon coordinates, and they update when you move a beacon.
