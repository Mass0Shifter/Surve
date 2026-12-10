---
title: Why your GPS coordinates don't land on the old plan (Minna datum vs WGS84)
description: Nigerian cadastral plans are on the Minna datum; phones and GNSS receivers give WGS84. Here is how far apart they are, why, and how to convert between them.
answer: Nigerian survey plans use the Minna datum, based on the Clarke 1880 ellipsoid. GPS receivers and phones report WGS84. The same point on the ground has different coordinates on the two datums, roughly 80 to 105 metres apart across Nigeria with the standard shift. Convert with the 3-parameter transformation (ΔX −92 m, ΔY −93 m, ΔZ +122 m from Minna to WGS84) before comparing the two.
problem: GPS and cadastral coordinates that disagree by about 100 metres
date: 2026-12-10
order: 3
tags: Minna datum, WGS84, Clarke 1880, datum transformation, GPS, Nigeria
---

A client sends a pin from their phone. You plot it on the layout and it sits in the next street. Nobody made a mistake: the plan and the phone are using different datums.

## Two datums, one piece of ground

- **Minna** is the datum Nigerian cadastral plans, control beacons and most older surveys are on. It uses the **Clarke 1880** ellipsoid and takes its name from the origin station at Minna.
- **WGS84** is the datum of GPS. Phones, handheld GPS units, Google Maps and most GNSS receivers report WGS84 unless you set them otherwise.

The ellipsoids have different sizes and the datums have different centres, so the same beacon has two different sets of coordinates. The difference isn't small.

## How big is the difference?

Using the standard 3-parameter shift from Minna to WGS84 (ΔX = −92 m, ΔY = −93 m, ΔZ = +122 m), a point keeps its place on the ground but its latitude and longitude move by roughly:

| Near | North shift | East shift | Total |
| --- | --- | --- | --- |
| Lagos | +55 m | −87 m | ≈ 103 m |
| Abuja | +29 m | −80 m | ≈ 85 m |
| Kano | −1 m | −78 m | ≈ 78 m |

(Our own figures, computed for points at sea level. Treat them as an order of magnitude, not a correction to apply by hand.)

That's why a WGS84 point plotted straight onto a Minna plan lands roughly 80 to 100 metres from where it belongs, usually off to the east or north-east.

## The conversion, step by step

1. Convert Minna latitude, longitude and height to Earth-centred X, Y, Z using the Clarke 1880 ellipsoid.
2. Add the shift: X − 92, Y − 93, Z + 122.
3. Convert back to latitude and longitude on the WGS84 ellipsoid.
4. If you need grid coordinates, project into the right zone (a Nigerian belt for Minna work, or UTM for WGS84).

Going the other way, reverse the signs. Projected Minna grid coordinates first have to be turned back into latitude and longitude with the right belt or zone parameters, which is where many hand conversions go wrong: the projection is right but the belt is not.

## How accurate is a 3-parameter shift?

It's a single average shift for the whole country. It's good for bringing a phone pin, a handheld GPS reading or a satellite image into roughly the right place, and for most mapping work. It isn't a substitute for tying a GNSS survey into the local control network. For cadastral work, observe on known control beacons and use the transformation and coordinates your state Surveyor-General's office publishes for that area.

## Practical habits

- **Write the datum next to every coordinate** you receive or send. "E 294312, N 992100" means nothing without it.
- **Check the receiver's setting** before the day starts. Many GNSS controllers can output Minna directly if configured.
- **Never average a WGS84 point with a Minna point.** Convert first.
- **Sanity-check the size of the difference.** If a converted point moves by 5 m or 500 m instead of roughly 100 m, the belt, zone or direction of conversion is wrong.

## In SealedPlan

Projects are drawn on Minna grid coordinates, and the status bar shows which belt you are in. On the Pro plan the **Datum Transform** studio converts between Minna and WGS84 in both directions using the shift above. **Earth View** lays your Minna layout over satellite imagery and OpenStreetMap after converting it to WGS84 on the fly, so you can see at a glance whether a layout sits where the client thinks it does.
