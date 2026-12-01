# Design brief: Creative Companion, alive and quiet

Status: **draft for the founder's sign-off** (1 December 2026). The founder
answered the open questions on 1 December 2026; see section 11. Once signed
off, every screen and animation is checked against this brief before it ships.

## 1. What we're making

A calm, dark workspace where a photographer turns a shoot into posts in their
own voice. It should feel like it's **moving forward with you**. When people
see it, the reaction we want is: "That's different. That's unique, and it's
professional."

## 2. Who it's for, and when

- **On the Mac, after a shoot.** The photographer has Lightroom Classic or
  Resolve open beside it. They may be tired, it may be late, and they want to
  be finished. They spend most of their time here, often for an hour at a
  time.
- **On the phone, at the end.** They scan the QR code, copy the caption and
  post. That takes a few minutes.

So the Mac is the main experience, and the phone has to fold down cleanly from
it.

## 3. The feeling, in the founder's words

- **Alive:** "It needs to have motion. It needs to be moving… because the user
  is going somewhere. We are making progress." A little fluid.
- **Quiet energy:** "Not vibrant. It doesn't need to stick out. It can have
  dark colors. It doesn't need to announce that it's here." People will know
  it's there from how well it works and how calm it looks.
- **Not flat:** not "like you're just looking at paper". It should look like
  something of quality, that took a lot of thought and design.

## 4. Principles

Each one can be checked on a screen: yes or no.

1. **Motion means progress.** Every animation either shows something happening
   or shows that something is done. Movement runs forward: left to right,
   clockwise, or upward. Nothing moves just to decorate the page.
2. **Fluid, not switched.** Things change shape rather than vanishing and
   appearing. For example, "Write my posts" becomes the working state, which
   becomes the post. A shoot's photo on the home screen becomes the header of
   that shoot.
3. **Energy from light, not colour.** Depth and life come from soft light:
   - a dim glow behind whatever is active
   - a faint living light behind each shoot, taken from its own photos, like
     YouTube's ambient mode (see section 7)
   - the thin lines of the voice bar and progress

   They never come from saturated colour. Backgrounds stay dark and low in
   contrast.
4. **Depth, not paper and not boxes.** There are three layers:
   - the dark ground, lit faintly
   - the work: posts and photos
   - things that float above: the voice bar, menus and sheets

   They're told apart by tone and soft light, never by a border on every
   card. A screen has at most one thin divider style.
5. **The photos are the hero.** The interface steps back around them. The
   photography is the best-looking thing in the app today (the Instagram
   preview proves it), so everything else should frame it.
6. **Type with character.** Large, light, confident titles in a lighter
   weight of Albert Sans: the shoot name reads like a magazine headline. Small spaced-out labels underneath carry the
   details. There are four sizes of text at most, and every one is easy to
   read.
7. **One shape language.**
   - Corners: one small corner size (6px) for everything rectangular.
   - Viewfinder corners: used only for the companion's moments, such as its
     question, listening, or a step finishing. That way they still mean
     something.
8. **Wide first, folds to phone.** On the Mac, screens use the window: a rail
   for your shoots, and room for the post. On a phone, the same screen becomes
   one column, nothing important is cut off, and the voice bar's text fits.
9. **Quiet means fewer things.** There's one main action per moment. Counts
   and explanations stay out of view until they're needed, in Help.

## 5. What never changes

- The logo's shape: two viewfinder corners, yours and the companion's. Its
  colours are open (see decision 4 in section 11).
- Periwinkle as the brand's colour: the companion's corner in the logo, and
  the companion's moments. It isn't sacred, though. Where it clashes with a
  shoot's living light, we tune it or let the photo's tone lead, judged by eye.
  What looks good wins over sticking to one colour.
- The viewfinder corners meaning "the companion".
- The voice bar: the soft field and the listening lines, as designed.
- The voice of the words: plain and warm, with no hype, emoji or exclamation
  marks.

## 6. What's wrong today

Seen in the founder's screenshots of the live app on a Mac and a phone.

- **Everything is a box.** The page is a stack of bordered cards: the header,
  "Connected to Lightroom", "From your notes" (with more bordered rows inside),
  the tabs, "The story behind these posts", and the download bar. It reads like
  a settings page.
- **A phone column on a Mac.** The work sits in a narrow strip with large empty
  sides. There are also two bars at the top: the app window's own, and ours.
- **Too many buttons competing.** One screen has an outlined Add, a text-only
  "Not right", a tinted tab, a filled "Write the reel script", a filled
  Download and an outlined Copy.
- **The title doesn't lead.** The shoot name ("test") is small and looks like a
  label.
- **The viewfinder corners are everywhere** (all three steps, and the
  suggestions), so they no longer feel special.
- **The phone wastes room.** The top bar takes a large share of the screen, and
  the voice bar's prompt is cut off ("…button's na").
- **Nothing moves, except while waiting.** Finishing a step, approving a post,
  or a photo arriving from Lightroom all happen without any sense of progress.

## 7. The motion vocabulary

A short list, so motion stays consistent. Anything not on this list doesn't
move.

| Name | What it shows | How it moves |
| --- | --- | --- |
| **Arrive** | A page or panel opening | Content rises in, top to bottom, staggered, 400–600ms in total |
| **Progress** | Where the shoot is | A thin line draws forward to the current step when the shoot opens |
| **Complete** | A step or post is done | The two corners close into a full frame around it, once ("finishing frames it") |
| **Handoff** | Moving between places | The shared photo or title moves to its new spot instead of reloading |
| **Working** | The companion is writing | The logo's corners spin in bursts (already built) |
| **Listening** | The microphone is on | Thin lines circle the field (already built) |
| **Arriving photo** | A pick lands from Lightroom | It slides into the strip with a faint light that fades |
| **Living light** | The shoot is open | Like YouTube's ambient mode: a heavily blurred, enlarged copy of the photo on screen glows dimly behind the page, drifting on a 20–30s cycle and cross-fading when the photo changes; the only motion that never stops |

Rules for every motion:
- It eases out, never bounces.
- Anything a person waits on takes under a second.
- Only the living light loops.
- With reduced motion, everything holds still and shows its end state.
- It pauses when the window is hidden.
- It never lowers how easy text is to read.

**How the living light works.** It uses the shoot's small photo copies, which
already exist. Behind the page sits the cover photo, or the photo currently
shown in a post. It's blurred heavily and enlarged, kept dim enough that text
on top still reads easily, and drifts slowly. When you move to another photo or
post, it cross-fades to the new one over about a second. A very bright or
saturated photo is held to the same dimness as a dark one, so the work always
stays in front. A shoot with no photos gets a faint glow in our own dark and
periwinkle tones.

## 8. What we take from each reference

- **The recording app** (dark navy, glowing waveform). Take: the glow showing
  progress through something; huge, light titles; highlighted phrases. Leave:
  the motion-blurred title, which is beautiful in a still image but hard to
  read in use.
- **The inventory app** (soft gradient cards, dotted circles). Take: soft,
  layered depth; dotted paths showing something moving from A to B, such as a
  photo travelling from Lightroom to the shoot. Leave: the large, bright colour
  blocks, which are too vibrant for us.
- **The restaurant app** (photo cards, one clear action). Take: photos as the
  cards, with the next one peeking in from the side; one dark action button
  that says exactly what happens; a big, confident heading. Leave: the
  light-sage theme and the serif fonts. Our identity is dark, with our own
  typeface.
- **The radar profile, the health dashboard and the form builder** (earlier
  round). Take: thin lines, small labels, a sidebar for the wide window, and
  one bright accent. Leave: tiny, low-contrast text.

## 9. How we'll judge a screen

- [ ] Can you tell in one second what the screen is for, and what to do next?
- [ ] Is there one main action, and only one filled button?
- [ ] Are there no boxes inside boxes?
- [ ] Does every moving thing show progress, a state, or completion?
- [ ] Does it look right in a wide Mac window and on a phone?
- [ ] Is it readable at arm's length, late at night, in dark mode?
- [ ] Does it still work with reduced motion?
- [ ] Is it obviously Creative Companion, even with the logo covered?

## 10. How we'll get there

1. **This brief:** signed off by the founder.
2. **One direction, built for real:** the shoot page, in the actual app on a
   preview link, with real photos, at Mac and phone size, including the motion
   vocabulary. The founder clicks through it before anything goes live.
3. **Refine it together,** then carry the same rules to the home screen, Photos
   and notes, Brand voice, What it has learned, and the phone kit, one screen at
   a time.

## 11. Decisions (founder, 1 December 2026)

1. **Light mode is secondary.** We design dark first. Light mode keeps working
   and stays readable, but it gets less attention, and it doesn't hold back
   dark-mode decisions.
2. **Titles use a lighter weight of Albert Sans.** No second typeface. We'll
   judge the weight on screen.
3. **The living light uses each shoot's own photo colours,** like YouTube's
   ambient mode, so every shoot looks different. Periwinkle doesn't have to win
   where it doesn't suit a shoot's colours (see section 5).
4. **The logo's colour is open too.** The founder isn't attached to
   periwinkle in the icon. The shape stays. The colour is reviewed once the
   new shoot page exists, against the real design and a range of shoots'
   living light, rather than decided on its own now.
