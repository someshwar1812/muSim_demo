# muSim_demo

An interactive browser viewer for comparing a healthy right-arm reference and an affected left arm. The default flexion-synergy example and reference reach are synthetic. Both panels share a camera scale and playback clock.

## Run locally

Open `arm_web/index.html` in a WebGL-capable browser. Select **Play**, drag the timeline, or switch camera views. Each panel has its own **Load CSV** button. The browser processes recordings locally.

Use `arm_web/example.csv` as a template. Provide a strictly increasing `time_s` column in seconds and at least one joint-angle column in degrees. Omitted channels display a dash. Playback aligns both first samples and stops at the end of the shorter recording.

## Deploy on Render

Create a **New → Blueprint** in Render and connect this repository. The root `render.yaml` configures a static site with build command `python3 build_arm_web.py` and publish directory `arm_web`.

## Model assets

The bundled upper-limb XML and seven STL meshes are in `muSim/musculoskeletal_model/`. Run `python build_arm_web.py` to rebuild the browser model after updating them. The renderer displays a mirrored primate limb and its muscle routes. Preset angles illustrate movement patterns and do not provide a clinical assessment.

The model assets retain their original [Saxena Lab MIT license](muSim/LICENSE).
