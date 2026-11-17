# Proposed Lightroom Classic read-only probe

Status: **proposal only.** No plug-in has been written, and access to a
machine with Lightroom Classic has not been confirmed.

## Purpose

Find out which creative signals can really be read from Lightroom Classic
15.6 with a small plug-in, before designing anything around them. Earlier
research was from documentation; this replaces it with observation.

## What the probe would do

A plug-in with one menu item, "Write probe report". When clicked, it reads
the currently selected photos and writes one text file. It runs only when
clicked.

It would not: change the catalog, edit or export a photo, write metadata,
run in the background, or use the network.

## What it would test

| Question | How | Expected from documentation |
| --- | --- | --- |
| Can it read which photos are selected? | Ask the catalog for the selection | Yes |
| Pick and reject flags | Read each photo's flag | Yes |
| Star ratings and colour labels | Read each photo's rating and label | Yes |
| Has a photo been edited, and how much? | Read the edit count and develop settings | Edit count: yes. How informative it is: unknown |
| Collections a photo belongs to | Read the photo's collections | Yes |
| Capture time, lens, camera | Read the photo's metadata | Yes |
| Title, caption, keywords | Read the photo's metadata | Yes |
| Can it get a small preview image without exporting? | Request a thumbnail | Documented. Speed and size on a real catalog: unknown |
| Can it tell which photo is on screen right now? | Look for a change notification | Not documented. Likely polling only |
| Can it notice develop adjustments as they happen? | Register an adjustment observer | Documented for the Develop module only |
| How long does reading 500 photos take? | Time it | Unknown |
| Does anything prompt the photographer or slow the app? | Observe | Unknown |

Each line in the report is marked worked, failed with the error, or not
available. The unknowns are the point of the exercise.

## What the report contains

Counts and yes/no results, plus values for at most five photos so the
format can be checked. File names are included for those five; no image
data, no faces, no client names unless they are in a file name or keyword.
It can be reviewed before it is shared with anyone.

## Machine access required

- A Mac with **Lightroom Classic 15.6** installed and licensed.
- Permission to add a plug-in: File > Plug-in Manager > Add. No
  administrator password is needed.
- A catalog to run against. A copy of a real catalog or a small test
  catalog is preferred to the working catalog, although the probe does not
  write to it.
- About 15 minutes: add the plug-in, select some photos in Library, click
  the menu item, switch to Develop and click it again, then remove it.
- Someone at the machine. It cannot be run remotely.

## Not yet confirmed

- Whether anyone can give that access, and on which machine.
- Whether the housemates' catalog may be used, or a copy.
- Whether file names in their catalog identify clients.

## After the probe

The report decides what a first integration could honestly offer: for
example "prepare a draft from the photos you flagged" needs only flags and
a selection, which are the safest bets above. Nothing is designed until the
report exists.
