# Todo

The milestones are on the plan page (`docs/plan.html`): M0 spike (gate),
M1 one tab, M2 a browser, M3 the OS, M4 the flagship, M5 shipping.

## Before M0

- [ ] Owner answers decisions 1–4 (`docs/decisions.md`)
- [ ] Create the remote (`Netko-Labs/dashi-browser`, private) and push `main`
- [ ] Pick the Chromium stable to pin, and the ungoogled-chromium tag that matches it
- [ ] Builder: free disk on the laptop (about 100 GB per checkout plus output), or set up a build box

## M0 spike (gate: pass or fail decides decision 1)

- [ ] `scripts/`: fetch depot_tools, sync the pinned Chromium, apply ungoogled-chromium's patches, build `content_shell` and `ozone_unittests` with the dev args in `docs/research.md` (\"Faster development builds\")
- [ ] `ozone/platform/dashi`, minimal: one PlatformWindow; GBM buffers from the SurfaceFactory; frames handed to the Metal host over a unix socket (dmabuf fds by SCM_RIGHTS, 2 frames in flight, each one acknowledged)
- [ ] A stand-in producer (a small GBM/Vulkan program that sends frames over the same socket), so the Metal side starts while Chromium's first build runs
- [ ] mirin: `SurfaceSource::DmaBuf` in sumi-linux and sumi-wgpu (Vulkan import via wgpu-hal, cached per buffer, drawn with the element's corner radii)
- [ ] mirin: a `<Surface>` element in `@mirinjs/metal`, with pointer, wheel and keys routed straight to the producer (not through the Worker)
- [ ] A bare Metal app showing one real page full-window
- [ ] Measure: present-to-present latency, CPU and GPU per frame, memory against Helium on the same page. Check smooth scroll at 60 and 120 Hz, sharpness at 1.5× and 2.0×, and resize without tearing
- [ ] Run on the laptop (AMD), in the VM (Venus), on the Deck, and on the Mac mini (Asahi); NVIDIA modifiers when a machine is available
- [ ] Record results in `docs/research.md`, and the verdict in `docs/decisions.md`
