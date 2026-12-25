# Dee — the app's 3D character

Dee is the student's companion in the mobile app: a small chibi kid who stands
on Home, Messages and the intro, reacts to touches, and can be dressed up in
the **Character studio** (Profile → Dee's studio).

Dee is an original Delta character. Other apps' mascots and avatar art are
references for the *kind* of thing we want (a dress-up 3D avatar with scenes
and moves), never something to trace.

## What the student can change

| Layer | Choices | Notes |
|-------|---------|-------|
| Hat | None, Headset, Graduation cap, Explorer hat, Fox hood, Crown | Drawn over the head; turns with it |
| Outfit | Delta hoodie, Explorer, Sport, Royal | Body and both arms change together |
| Scene | Campus, Sunset, Night forest, Space | The backdrop of the studio stage |

The choice is saved on the phone (`lms.buddy.look`) and every Dee in the app
wears it.

Not built yet: unlocking items by level or XP, and syncing the look to the
student's account so it follows them to another phone. Both need a decision
(which item at which level) and, for syncing, a backend field.

## Moves

| Move | When |
|------|------|
| Idle: breathe, sway, blink, glance around | Always, while on screen |
| Look | Head turns toward where the student touches |
| Wave | On first appearing; from the studio |
| Jump | When tapped; from the studio |
| Cheer | Both arms up with a hop: intro pages, good news |
| Dance | Body rocks side to side, arms alternate |
| Look around | Head sweeps left and right |
| Nod | Two small nods |

All moves stop while the page is not in front, and when the phone's Reduce
Motion setting is on Dee stands still (the look still changes).

## How it is made

There is no 3D engine in the app. `mobile/scripts/render-buddy.mjs` is a small
ray marcher (no dependencies) that renders Dee as transparent PNG layers, all
from one camera, into `mobile/assets/buddy/`:

| Layers | Count | What |
|--------|-------|------|
| `body-<outfit>`, `arm-<outfit>`, `arm2-<outfit>` | 3 per outfit | Torso and legs; each arm on its own so it can swing from the shoulder |
| `head0…6`, `blink0…6` | 14 | The head at seven turns (-30° to +30°), eyes open and shut |
| `happy` | 1 | The delighted face, facing front |
| `<hat>0…6` | 7 per hat | The hat alone at each head turn, cut where the head hides it |

`mobile/src/components/buddy.tsx` stacks the layers and animates each with
React Native's built-in `Animated`: the head group tilts about the neck, the
arms rotate about the shoulders, the whole figure hops and rocks. The head
turn is a frame swap between the seven pictures.

`mobile/src/lib/buddy.ts` holds where Dee looks, what Dee wears and which move
was asked for. `mobile/src/lib/buddyAssets.ts` is the generated list of
pictures.

### Adding a hat or an outfit

1. Add its shape and colours in `render-buddy.mjs` (`HATS` or `OUTFITS`).
2. `node scripts/render-buddy.mjs all 432` (a few minutes; it also rewrites
   `buddyAssets.ts`).
3. Add its name and icon to the lists in `src/lib/buddy.ts` and its label in
   `src/i18n/en.ts` (`studio.*`).

### Limits of this approach, and the step up

The renderer gives clean, soft 3D shapes. It does not give sculpted detail,
cloth, hair strands or free camera moves, and Dee's legs do not walk.

For film-quality characters like the best avatar apps, the route is a real 3D
pipeline: a character artist models and rigs Dee (Blender or similar), exports
either pre-rendered sprite sheets (drop-in for this layer system) or a rigged
model played by a 3D runtime. A runtime means a native library, so the app
would no longer run in Expo Go and would need a development build.
