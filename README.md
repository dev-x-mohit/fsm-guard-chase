# FSM Guard Chase

A standalone, zero-dependency 2D tactical heist game powered by an explicit 5-state **Finite State Machine (FSM)** AI with a live interactive state diagram, raycasted line-of-sight vision cones, and synthesized Web Audio sound effects.

## Core Algorithm & Complexity

Each autonomous guard runs a deterministic **5-state Finite State Machine**:

`PATROL` → `SUSPICIOUS` → `CHASE` → `SEARCH` → `RETURN` → `PATROL`

- **PATROL**: Follows a closed waypoint loop. Transitions to `SUSPICIOUS` on sprint noise or distant glimpse, or `CHASE` on direct Line-of-Sight (LOS).
- **SUSPICIOUS**: Investigates last heard noise or disturbance (`?`). Escalates to `CHASE` if LOS is confirmed, or `RETURN` if clear.
- **CHASE**: Pursues the player using grid BFS pathfinding (`!`). Transitions to `SEARCH` if LOS is lost for > 1.7s.
- **SEARCH**: Moves to the last known position and sweeps 360°. Transitions to `CHASE` on re-acquired LOS, or `RETURN` on timeout.
- **RETURN**: Navigates back to its patrol post. Resumes `PATROL` upon arrival (or interrupts to `CHASE` / `SUSPICIOUS` if triggered).

### Time & Space Complexity
- **FSM Update per Guard:** $O(1)$ state transition evaluation per frame.
- **Vision Cone Raycasting:** $O(R \cdot D)$ per guard per frame, where $R = 27$ rays and $D$ is max vision steps (`visionDist / 5`).
- **Grid BFS Pathfinding:** $O(V + E) = O(\text{COLS} \times \text{ROWS})$ on a $20 \times 14$ grid ($280$ cells), refreshed every `0.35s` or on target change.
- **Space Complexity:** $O(\text{COLS} \times \text{ROWS})$ for the arena grid and BFS visited/parent arrays.

## Features
- **Live FSM State Diagram**: Real-time SVG state graph in the sidebar highlighting the active state and last transition edge for any selected guard.
- **Tactical Stealth Mechanics**: Wall-occluded raycasted vision cones, sprint noise rings (`Shift`), stamina management, and Data Core collection + Extraction Pad.
- **Difficulty Modes**: `ROOKIE`, `OPERATIVE`, and `PHANTOM`.
- **Simulation Controls**: `Pause`, `Step` (single-tick inspection), `Reset`, `Auto-Pilot` (AI runner), and `SFX Mute`.
- **Comic Noir Visuals**: Bootstrap 5.3.3 + deep ink (`#0a0a0c`), hazard yellow (`#facc15`), alarm crimson (`#ef4444`), `Syne` + `Space Mono` typography, and halftone accents.

## Controls
- **Move:** `W` `A` `S` `D` or `Arrow Keys`
- **Sprint (emits noise):** `Shift`
- **Pause / Resume:** `Space`
- **Mute / Unmute SFX:** `M`
- **Inspect Guard FSM:** Click any guard on the canvas or use the `G#` selector buttons

## How to Run Locally
No build step or server is required—open `index.html` directly in any modern browser, or serve the folder locally:

```bash
npx serve .
```
