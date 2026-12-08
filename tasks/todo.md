# Todo

The milestones are on the plan page (`docs/plan.html`): M0 spike (gate),
M1 one tab, M2 a browser, M3 the OS, M4 the flagship, M5 shipping.

## Before M0

- [ ] Owner answers decisions 1–4 (`docs/decisions.md`)
- [ ] Create the remote (`Netko-Labs/dashi-browser`, private) and push `main`
- [x] Pick the Chromium stable to pin, and the ungoogled-chromium tag that matches it (`chromium/VERSION`: 158.0.8127.107, ungoogled 158.0.8127.107-1)
- [ ] Builder: free disk on the laptop (about 100 GB per checkout plus output), or set up a build box

## M0 spike (gate: pass or fail decides decision 1)

- [ ] `scripts/`: fetch depot_tools, sync the pinned Chromium, apply ungoogled-chromium's patches, build `content_shell` and `ozone_unittests` with the dev args in `docs/research.md` ("Faster development builds")
  - [x] `scripts/fetch-chromium`, `scripts/build-chromium [config] [targets]`, `chromium/args/dev.gn`; the tree is synced (29 GB)
  - [ ] First `content_shell` build (running; log in `chromium/build-dev.log`); record its time in `docs/research.md`
  - [ ] ungoogled-chromium's patches
- [ ] `ozone/platform/dashi`, minimal: one PlatformWindow; GBM buffers from the SurfaceFactory; frames handed to the Metal host over a unix socket (dmabuf fds by SCM_RIGHTS, 2 frames in flight, each one acknowledged)
- [x] A stand-in producer (`tools/embed-producer`: three linear GBM buffers drawn by the CPU, with pointer, clicks and scroll echoed back)
  - Found: a buffer from `gbm_bo_create` reports `DRM_FORMAT_MOD_INVALID`, and importing that made radv fault on the GPU (ring reset, session survived). Fixed both sides: the producer allocates with a modifier list, and the host refuses buffers whose layout it can't verify (mirin 705f0be)
  - Found: radv imports linear images only with 256-byte row pitch; the producer pads rows to 64 px
- [x] mirin: dmabuf import in sumi (`Window::paint_dmabuf`, `sumi-wgpu/src/wgpu_atlas/dmabuf.rs`: Vulkan import via wgpu-hal, cached per buffer, drawn as a polychrome sprite with corner radii). Branch `feat/metal-dmabuf-surface` in `../mirin-browser` (b625d19, 705f0be); spec in mirin's `docs/metal.md`, "Embedded surfaces (Linux)"
- [ ] mirin: an `embed` node in `@mirinjs/metal`, with pointer, wheel and keys routed straight to the producer (not through the Worker)
  - [x] The host side (`crates/mirin-metal/src/embed/`): pointer, wheel and focus go to the producer from the host; keys not yet
  - [ ] The React element in `packages/mirin-metal`
- [ ] See the stand-in in a Metal window. Not yet seen: the VM can't import gbm's buffers (see `docs/research.md`, "The VM and embeds"), so this needs real hardware (the laptop's own session, the Deck, or the Mac mini)
- [ ] A bare Metal app showing one real page full-window
- [ ] Measure: present-to-present latency, CPU and GPU per frame, memory against Helium on the same page. Check smooth scroll at 60 and 120 Hz, sharpness at 1.5× and 2.0×, and resize without tearing
- [ ] Run on the laptop (AMD), in the VM (Venus), on the Deck, and on the Mac mini (Asahi); NVIDIA modifiers when a machine is available
- [ ] Record results in `docs/research.md`, and the verdict in `docs/decisions.md`
