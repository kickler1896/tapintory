---
name: instructional-line-animation
description: Create and review short line-art animations that teach physical actions in a product tutorial, such as positioning hardware, attaching a part, or tapping an NFC tag. Use for SVG motion and reduced-motion illustrations of the same action.
---

# Instructional line animation

1. Identify what the viewer should move, the starting orientation, the point of contact, and the cue that ends the action. Use product references for device-specific placement. For generic hardware, avoid implying that every model shares an exact contact point.
2. Sketch the start, contact, and result as stills at the tutorial's actual display size. Distinguish faces with geometry such as a screen and a camera cluster. Keep shared outlines registered so a flip reads as one object turning. If using horizontal squash to simulate a turn, swap faces at the edge-on midpoint.
3. Animate the action in order. Hold the initial pose long enough to identify it. Reveal the destination before moving the part toward it. Start confirmation cues at contact and leave the final position visible. Prefer one short playback and a replay affordance when the host supports it.
4. Reuse the product's vector art and palette where available. Keep the contact point readable with overlap, layering, or a small highlight. Keep secondary effects subordinate to the motion the viewer needs to copy. Use the resting contact pose for reduced motion and provide an equivalent text description for assistive technology.
5. Preview the sequence in a browser at the smallest intended display size and check reduced motion. Inspect the three stills for clipping, legibility, and continuity. For user approval, deliver a playable sample with a clear way to replay. Record approval before adopting a sample as the style reference.

Open [the approved Tapintory NFC tap reference](assets/tapintory-nfc-tap.svg) for an example of face changes, contact timing, and reduced motion. Reload the SVG to replay.
