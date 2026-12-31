# Theme pictures

The pictures in `src/renderer/assets/scenes` were made for this app on 2026-12-31 with the image tool of
Codex CLI. These are the prompts. `lib/scene.ts` draws what moves.

Finished by hand after that:

- Orbit: brighter, with more stars.
- Lagoon: more stars, steps in the sky and a far shore.
- Winter: more stars, the village moved up, more snow in front.
- Grotesque: made smaller on the wall, with three of our own monsters.

The first rows of every picture have to be plain. They fill the top when the window is high and narrow.
Positions in `lib/scene.ts` (eyes, chimney, shore line) belong to these files, so check them after a change.

## Alps

Subject: a quiet alpine mountain range at last light. One distinct snowy main peak in the centre of the picture, its whole silhouette visible, summit at about 35 percent from the top, softer ranges fading into haze on both sides, thin mist in the valleys, a dark simple forest line low in the frame.
Style: a cinematic landscape photograph, full-frame camera, long lens, natural light, real rock and snow texture, subtle film-like grading.
Palette: muted slate blue, dusty rose, warm pale apricot near the horizon, deep blue-black at the bottom. Fairly dark, low contrast. No sun disc, lens flare or HDR look.

## Rain

Subject: a city at night seen through a window pane with rain drops. Behind the wet glass, softly out of focus, a street running away in the centre. The cluster of warm amber lights, with a few teal and red ones, as round bokeh lies at 35 to 45 percent from the top, exactly in the centre. Dark tower silhouettes with a few lit windows rise on both sides of it. The whole lower half is the wet dark street with long soft reflections of the lights. Real water drops and a few thin runs on the glass in focus.
Style: a cinematic photograph, shallow depth of field, natural, calm and cosy, subtle film-like grading.
Palette: deep blue-black, slate teal, warm amber lights. Dark, low contrast, a strip of nearly empty night sky at the top. No neon signs, no purple cyberpunk look.

## Orbit

Subject: one dark ringed planet, whole, in the centre of the picture, seen from space. A thin bright crescent of teal and pale blue light on its upper left edge, the body nearly black, slim elegant tilted rings that catch the light. A few fine stars, mostly empty space around it.
Style: cinematic space photograph, realistic, restrained, subtle film grain.
Palette: near black, deep navy, teal and pale blue light. Very dark and calm. No nebula clouds, no purple, no lens flare.

## Grotesque

Subject: an aged Renaissance wall painting in the grotesque style of the Vatican loggias. On a plain cream plaster wall one symmetrical, airy ornament in the centre: a slender candelabra stem with thin curling acanthus branches, small leaves, berries, ribbons and two small birds. In the middle of the stem one empty round medallion, and on the left and right one empty horizontal scroll that could carry a small figure. Nothing stands in or on them.
Style: real fresco secco photographed straight on, fine brush lines, slightly faded pigment, faint hairline cracks, even soft light.
Palette: light warm cream wall, muted wine red, lapis blue, olive green, a little ochre gold. Bright and pale overall, low contrast. The outer parts of the wall are plain plaster. No faces, no human figures.

## Lagoon

Subject: a Renaissance canal city at night. In the centre a domed church and a slim bell tower with a cluster of palaces with arched, warmly lit windows, all whole, on the far side of a wide canal. A small stone bridge at one side of the cluster. The lower 38 percent is open dark water with reflections of the windows and a moon path. A small full moon above the city, a few stars. No boats.
Style: masterful 16-bit era pixel art made on a 480x320 pixel canvas and enlarged with hard square pixels. Limited palette of about 48 colors, clean clusters, hand-placed highlights, no blur, no anti-aliasing, no smooth gradients.
Palette: deep indigo and navy, teal water, warm amber windows, pale moonlight.

## Meadow

Subject: a bright summer day. In the centre on a gentle hill a small village with red roofs, a church tower and one windmill, whole and clear, a winding path leads to it through a flower meadow. Low blue hills behind. The upper 45 percent is a clear pale blue sky with only a few thin clouds near the horizon.
Style: masterful 16-bit era pixel art made on a 480x320 pixel canvas and enlarged with hard square pixels. Limited palette of about 48 colors, clean clusters, hand-placed highlights, no blur, no anti-aliasing, no smooth gradients.
Palette: pale sky blue, soft greens, cream, terracotta red, small yellow and white flowers. Light, fresh, not garish.

## Winter

Subject: a snowy night. In the centre a small cosy mountain village of five wooden houses with thick snow on the roofs, warmly lit windows and one big decorated fir tree with small lights, all whole. The house left of the tree has a clear stone chimney without smoke. Dark fir woods and soft mountains behind, smooth snow in front. The upper half is a calm dark blue sky with few stars. No falling snow.
Style: masterful 16-bit era pixel art made on a 480x320 pixel canvas and enlarged with hard square pixels. Limited palette of about 48 colors, clean clusters, hand-placed highlights, no blur, no anti-aliasing, no smooth gradients.
Palette: midnight blue, cool blue-grey snow, warm amber windows, a little red and green.

## Added to every prompt

Format: 3:2 landscape, 1536x1024 pixels. It is the background of a desktop app, with chat text on top.
Composition: the scene must be understood at a glance. Keep the main subject whole and inside the middle 55 percent of the width and the middle 60 percent of the height and away from every edge, because the left and right edges can be cropped. Let the outer edges be simple continuation of the scene. Keep large calm areas.
Avoid: people, text, letters, logos, signature, watermark, frame, border.
