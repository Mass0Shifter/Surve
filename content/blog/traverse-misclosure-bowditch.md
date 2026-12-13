---
title: How to check traverse misclosure before you leave site
description: A worked example of linear misclosure, accuracy ratio and Bowditch adjustment for a four-leg closed traverse, and the checks that save a second trip to site.
answer: Add up the departures (ΔE) and latitudes (ΔN) of every leg. On a closed loop both sums should be zero; whatever is left is the misclosure. Divide the perimeter by the linear misclosure to get the accuracy ratio (for example 1 in 18,000), compare it with the standard your job is held to, and only then distribute the error with the Bowditch rule.
problem: A traverse that doesn't close, found out back at the office
date: 2026-12-10
order: 1
tags: traverse, misclosure, Bowditch, compass rule, field computation
---

The worst time to find a bad traverse is three days later, at your desk, with the client asking for the plan. A blunder in one bearing, a distance booked as 120.394 instead of 102.394, or a missed station is quick to fix while the tripod is still standing. It costs a second trip once you've left.

The check itself takes a few minutes. Here it is with real numbers.

## The field data

A four-sided closed traverse starting and ending at the same beacon. The start beacon is on the Minna datum at E 294,312.450 m, N 992,100.125 m. Bearings are whole-circle bearings, distances are horizontal.

| Leg | Bearing | Distance (m) |
| --- | --- | --- |
| 1 | 45° 10′ 20″ | 120.465 |
| 2 | 135° 05′ 40″ | 99.140 |
| 3 | 224° 58′ 10″ | 120.394 |
| 4 | 315° 02′ 30″ | 99.554 |

## Step 1: departures and latitudes

For each leg, departure ΔE = distance × sin(bearing) and latitude ΔN = distance × cos(bearing).

| Leg | ΔE (m) | ΔN (m) |
| --- | --- | --- |
| 1 | +85.437 | +84.925 |
| 2 | +69.987 | −70.218 |
| 3 | −85.086 | −85.177 |
| 4 | −70.344 | +70.446 |
| **Sum** | **−0.006** | **−0.023** |

On a loop that closes perfectly both sums would be zero. They never are.

## Step 2: linear misclosure and accuracy

Linear misclosure = √(ΣΔE² + ΣΔN²) = √(0.006² + 0.023²) ≈ **0.024 m**.

Perimeter = 120.465 + 99.140 + 120.394 + 99.554 = **439.553 m**.

Accuracy ratio = perimeter ÷ misclosure ≈ 439.553 ÷ 0.0238 ≈ **1 in 18,400**.

That is what you compare with the standard for the job. Many cadastral jobs are held to somewhere between 1 in 5,000 and 1 in 10,000 or better. Use whatever your state Surveyor-General's office or the client's specification requires, not a number from a blog.

If the ratio is poor, don't adjust. Adjustment spreads an error around; it doesn't find a blunder. Look for:

- **One leg carrying the whole error.** If the misclosure's direction (here roughly due south, since ΔN dominates) matches the bearing of one leg, suspect that leg's distance.
- **A misclosure close to a round number** like 10 m or 1 m: usually a booking or tape error.
- **A large angular misclosure** on an angle traverse: check the angle sum against (n − 2) × 180° for interior angles before anything else.

## Step 3: Bowditch (compass rule) adjustment

Bowditch distributes the misclosure in proportion to leg length. For each leg:

- correction to ΔE = −ΣΔE × (leg length ÷ perimeter)
- correction to ΔN = −ΣΔN × (leg length ÷ perimeter)

| Leg | Corr ΔE | Corr ΔN | Adjusted E | Adjusted N |
| --- | --- | --- | --- | --- |
| 1 | +0.002 | +0.006 | 294,397.889 | 992,185.057 |
| 2 | +0.001 | +0.005 | 294,467.877 | 992,114.844 |
| 3 | +0.002 | +0.006 | 294,382.793 | 992,029.673 |
| 4 | +0.001 | +0.005 | 294,312.450 | 992,100.125 |

The last line lands back on the start beacon, which is the point. (The corrections are rounded to the millimetre; carry full precision in the working and the sums come out exactly.)

The Transit rule distributes in proportion to the size of each ΔE and ΔN instead of leg length. It suits work where angles were measured more precisely than distances. Bowditch is the usual default for cadastral traverses.

## Step 4: area, while you're at it

The adjusted figure encloses about **11,964 m²**: 1.196 hectares, 2.96 acres, or about 17.9 plots of 60 × 120 ft. Clients ask for the last two, so it helps to have them before you leave.

## Doing this on site

You can do all of the above on a scientific calculator, and every surveyor should be able to. But on site, in the sun, with a crew waiting, it is easy to slip a sign.

The free **Field Calculator** in SealedPlan takes bearings (as `45 10 20` or decimal) and distances as you booked them, and shows the linear misclosure, the accuracy ratio, the Bowditch-adjusted coordinates and the area in m², hectares, acres and plots as you type. Tick *field-book columns* to see Σ|ΔN|, Σ|ΔE| and Σ distance laid out the way you would check them by hand. It works offline, so the check happens before you pack up, not after.

On the Pro plan the **Traverse studio** goes further: an electronic field book for observed angles, angular misclosure against a tolerance you choose, Bowditch or Transit adjustment, and the adjusted stations plotted straight onto the drawing.
